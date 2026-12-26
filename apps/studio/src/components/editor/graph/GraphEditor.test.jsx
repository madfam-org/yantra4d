import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, createEvent } from '@testing-library/react'
import { useState } from 'react'

// React Flow needs a real layout engine; in jsdom it renders nothing useful.
// This stand-in renders the node cards through the editor's own nodeTypes and
// keeps the latest props, so a test can fire exactly what React Flow would:
// a connection, a deletion, a drag stop.
const rf = vi.hoisted(() => ({
  props: null,
  flow: {
    screenToFlowPosition: (p) => ({ x: p.x, y: p.y }),
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    setViewport: () => Promise.resolve(true),
    fitView: () => Promise.resolve(true),
    zoomIn: () => Promise.resolve(true),
    zoomOut: () => Promise.resolve(true),
  },
}))
vi.mock('@xyflow/react', () => ({
  ReactFlow: (props) => {
    rf.props = props
    const { nodes, edges, nodeTypes } = props
    return (
      <div data-testid="rf" data-edges={edges.map((e) => e.id).join('|')}>
        {nodes.map((n) => {
          const Card = nodeTypes[n.type]
          return (
            <div key={n.id} data-testid={`rf-node-${n.id}`} data-x={n.position.x} data-y={n.position.y}>
              <Card id={n.id} data={n.data} selected={!!n.selected} />
            </div>
          )
        })}
        {props.children}
      </div>
    )
  },
  ReactFlowProvider: ({ children }) => children,
  useReactFlow: () => rf.flow,
  applyNodeChanges: (_changes, nodes) => nodes,
  Handle: ({ type, id }) => <span data-testid={`handle-${type}-${id}`} />,
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  Background: () => null,
  Controls: () => null,
  MiniMap: () => null,
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))
// One object, as the provider gives: a `t` that changes on every render would redraw the canvas for ever.
const lang = vi.hoisted(() => ({
  t: (key, params) => (params ? `${key}(${Object.values(params).join(',')})` : key),
}))
vi.mock('../../../contexts/system/LanguageProvider', () => ({
  useLanguage: () => lang,
}))
vi.mock('../../../contexts/system/ThemeProvider', () => ({ useTheme: () => ({ theme: 'dark' }) }))

const viewport = vi.hoisted(() => ({ phone: false }))
vi.mock('../../../hooks/system/useMediaQuery', () => ({ useIsMobile: () => viewport.phone }))

const GraphEditor = (await import('./GraphEditor')).default

const FLANGE = {
  version: '1.0.0',
  units: 'mm',
  nodes: [
    { id: 'outline', type: 'profile_circle', params: { r: 45 } },
    { id: 'plate', type: 'extrude', inputs: { profile: 'outline' }, params: { height: 8 } },
    { id: 'bore', type: 'cylinder', params: { r: 12, h: 40 } },
    { id: 'drilled', type: 'cut', inputs: { a: 'plate', b: 'bore' } },
  ],
  outputs: { flange: 'drilled' },
}
const json = (d) => `${JSON.stringify(d, null, 2)}\n`
const MANIFEST_PARAMS = [
  { id: 'plate_radius', type: 'slider', default: 45 },
  { id: 'bore_radius', type: 'slider', default: 12 },
]

/** Holds the buffer the way ScadEditor does, so successive edits compose. */
function Harness({ initial = FLANGE, spy, onBindingsChange = vi.fn(), bindings = { plate_radius: ['outline.r'] }, ...rest }) {
  const [content, setContent] = useState(typeof initial === 'string' ? initial : json(initial))
  const [selectedId, setSelectedId] = useState(null)
  return (
    <GraphEditor
      content={content}
      fileName="flange.graph.json"
      onDocumentChange={(next, opts) => { spy?.(next, opts); setContent(next) }}
      manifestParameters={MANIFEST_PARAMS}
      partIds={['flange', 'blank']}
      bindings={bindings}
      bindable={MANIFEST_PARAMS}
      onBindingsChange={onBindingsChange}
      bindBlockedReason={null}
      saveBlockedReason={null}
      saveStatus="clean"
      onSave={vi.fn()}
      selectedId={selectedId}
      onSelect={setSelectedId}
      {...rest}
    />
  )
}

/** What React Flow reports when a node is clicked. */
const selectNode = (id) => act(() => rf.props.onNodesChange([{ type: 'select', id, selected: true }]))
const lastDoc = (spy) => JSON.parse(spy.mock.calls[spy.mock.calls.length - 1][0])
const lastOpts = (spy) => spy.mock.calls[spy.mock.calls.length - 1][1]

beforeEach(() => {
  rf.props = null
})

describe('GraphEditor canvas', () => {
  it('draws a card per node with a handle per input socket and one output', () => {
    render(<Harness />)
    expect(screen.getByTestId('graph-node-drilled')).toBeInTheDocument()
    expect(screen.getByTestId('handle-target-a')).toBeInTheDocument()
    expect(screen.getByTestId('handle-target-b')).toBeInTheDocument()
    expect(screen.getAllByTestId('handle-source-out')).toHaveLength(4)
    expect(screen.getByTestId('rf').dataset.edges.split('|').sort()).toEqual([
      'bore->drilled.b', 'outline->plate.profile', 'plate->drilled.a',
    ])
    // the part a node is, and that a setting drives it, are on the card
    expect(screen.getByTestId('graph-node-drilled')).toHaveTextContent('inside.produces(flange)')
    expect(screen.getByTestId('graph-adjustable-outline')).toBeInTheDocument()
    expect(screen.queryByTestId('graph-adjustable-bore')).not.toBeInTheDocument()
  })

  it('lays out from top to bottom when nothing is stored', () => {
    render(<Harness />)
    const at = (id) => screen.getByTestId(`rf-node-${id}`).dataset
    expect(Number(at('plate').x)).toBe(Number(at('drilled').x))
    expect(Number(at('outline').y)).toBeLessThan(Number(at('plate').y))
    expect(Number(at('plate').y)).toBeLessThan(Number(at('drilled').y))
    expect(Number(at('bore').x)).toBeGreaterThan(Number(at('drilled').x))
  })

  it('marks a node the validator found a problem on, and the socket', () => {
    const broken = structuredClone(FLANGE)
    delete broken.nodes[3].inputs.b
    render(<Harness initial={broken} />)
    expect(screen.getByTestId('graph-node-drilled').dataset.hasIssue).toBe('true')
    expect(screen.getByTestId('graph-node-plate').dataset.hasIssue).toBe('false')
    expect(screen.getByTestId('graph-socket-drilled-b').querySelector('.text-destructive-readable')).not.toBeNull()
  })

  it('marks a param that is both bound and an expression', () => {
    const doc = structuredClone(FLANGE)
    doc.version = '1.1.0'
    doc.parameters = { plate_radius: { default: 45 } }
    doc.nodes[0].params.r = { expr: 'plate_radius' }
    render(<Harness initial={doc} />)
    expect(screen.getByTestId('graph-node-outline').dataset.hasIssue).toBe('true')
  })

  it('explains itself when the buffer is not a graph', () => {
    render(<Harness initial="{nope" />)
    expect(screen.getByText('graph.unparseable')).toBeInTheDocument()
    expect(screen.queryByTestId('rf')).not.toBeInTheDocument()
  })

  it('refuses nodes without ids rather than drawing them', () => {
    render(<Harness initial={JSON.stringify({ nodes: [{ type: 'box' }] })} />)
    expect(screen.getByText('graph.unparseable')).toBeInTheDocument()
  })

  it('opens the palette on an empty graph and closes it otherwise', () => {
    const { unmount } = render(<Harness initial={{ version: '1.0.0', nodes: [], outputs: {} }} />)
    expect(screen.getByTestId('graph-palette')).toBeInTheDocument()
    expect(screen.getByText('graph.empty')).toBeInTheDocument()
    unmount()
    render(<Harness />)
    expect(screen.queryByTestId('graph-palette')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /graph.palette/ }))
    expect(screen.getByTestId('graph-palette')).toBeInTheDocument()
  })
})

describe('GraphEditor edits', () => {
  it('adds a node from the palette and selects it, leaving the layout to the wires', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    fireEvent.click(screen.getByRole('button', { name: /graph.palette/ }))
    fireEvent.click(screen.getByTestId('graph-palette-sphere'))
    const doc = lastDoc(spy)
    const added = doc.nodes.find((n) => n.id === 'sphere_1')
    expect(added).toMatchObject({ type: 'sphere', params: { r: expect.any(Number) } })
    expect(added.meta?.position).toBeUndefined()
    expect(lastOpts(spy)).toEqual({ layoutOnly: false })
    expect(screen.getByTestId('graph-inspector')).toHaveTextContent('sphere_1')
  })

  it('filters the palette', () => {
    render(<Harness initial={{ version: '1.0.0', nodes: [], outputs: {} }} />)
    fireEvent.change(screen.getByLabelText('graph.palette_filter'), { target: { value: 'profile' } })
    expect(screen.getByTestId('graph-palette-profile_rect')).toBeInTheDocument()
    expect(screen.queryByTestId('graph-palette-box')).not.toBeInTheDocument()
  })

  it('adds a node dropped from the palette where it was dropped', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    const dataTransfer = { getData: (t) => (t === 'application/x-yantra4d-graph-node' ? 'box' : ''), types: ['application/x-yantra4d-graph-node'] }
    fireEvent.dragOver(screen.getByTestId('graph-canvas'), { dataTransfer: { ...dataTransfer, dropEffect: '' } })
    const canvas = screen.getByTestId('graph-canvas')
    const drop = createEvent.drop(canvas, { dataTransfer })
    Object.defineProperties(drop, { clientX: { value: 300 }, clientY: { value: 120 } })
    fireEvent(canvas, drop)
    expect(lastDoc(spy).nodes.find((n) => n.id === 'box_1').meta.position).toEqual({ x: 300, y: 120 })
  })

  it('ignores a drop that is not a palette node', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    fireEvent.drop(screen.getByTestId('graph-canvas'), { dataTransfer: { getData: () => 'not-a-node', types: [] } })
    expect(spy).not.toHaveBeenCalled()
  })

  it('connects through the model, and refuses a socket type mismatch', () => {
    const spy = vi.fn()
    const loose = structuredClone(FLANGE)
    delete loose.nodes[3].inputs.b
    render(<Harness initial={loose} spy={spy} />)
    const valid = { source: 'bore', target: 'drilled', targetHandle: 'b', sourceHandle: 'out' }
    const wrongType = { source: 'outline', target: 'drilled', targetHandle: 'b', sourceHandle: 'out' }
    expect(rf.props.isValidConnection(valid)).toBe(true)
    expect(rf.props.isValidConnection(wrongType)).toBe(false)
    expect(rf.props.isValidConnection({ ...valid, targetHandle: null })).toBe(false)

    act(() => rf.props.onConnect(wrongType))
    expect(spy).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('graph.refused_kind(graph.socket.cut.b,graph.kind.solid,Outline,graph.kind.profile)')
    fireEvent.click(screen.getByRole('button', { name: 'graph.dismiss' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    act(() => rf.props.onConnect(valid))
    expect(lastDoc(spy).nodes[3].inputs).toEqual({ a: 'plate', b: 'bore' })
  })

  it('refuses a connection that would make a loop', () => {
    render(<Harness />)
    expect(rf.props.isValidConnection({ source: 'drilled', target: 'plate', targetHandle: 'profile' })).toBe(false)
  })

  it('removing an edge disconnects that socket', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    act(() => rf.props.onEdgesChange([{ type: 'select', id: 'bore->drilled.b' }]))
    expect(spy).not.toHaveBeenCalled()
    act(() => rf.props.onEdgesChange([{ type: 'remove', id: 'bore->drilled.b' }]))
    expect(lastDoc(spy).nodes[3].inputs).toEqual({ a: 'plate' })
  })

  it('deleting a bound node drops its bindings in the same edit', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    act(() => rf.props.onNodesDelete([{ id: 'outline' }]))
    expect(lastDoc(spy).nodes.map((n) => n.id)).not.toContain('outline')
    expect(lastOpts(spy)).toEqual({ layoutOnly: false, bindings: {} })
  })

  it('deleting an unbound node leaves the bindings alone', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    act(() => rf.props.onNodesDelete([{ id: 'bore' }]))
    expect(lastOpts(spy)).toEqual({ layoutOnly: false })
  })

  it('a drag stores positions as a layout-only change', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    act(() => rf.props.onNodeDragStop({}, { id: 'bore' }, [{ id: 'bore', position: { x: 512.4, y: 77.7 } }]))
    expect(lastDoc(spy).nodes[2].meta).toEqual({ position: { x: 512, y: 78 } })
    // Every other card is kept where it was drawn, so nothing jumps.
    expect(lastDoc(spy).nodes.every((n) => n.meta?.position)).toBe(true)
    expect(lastOpts(spy)).toEqual({ layoutOnly: true })
    fireEvent.click(screen.getByRole('button', { name: 'graph.tidy' }))
    expect(lastDoc(spy).nodes.some((n) => n.meta?.position)).toBe(false)
    expect(lastOpts(spy)).toEqual({ layoutOnly: true })
  })

  it('selecting another node wins whichever order React Flow reports the two changes in', () => {
    render(<Harness />)
    selectNode('bore')
    act(() => rf.props.onNodesChange([
      { type: 'select', id: 'plate', selected: true },
      { type: 'select', id: 'bore', selected: false },
    ]))
    expect(screen.getByTestId('graph-inspector')).toHaveTextContent('plate')
    act(() => rf.props.onNodesChange([
      { type: 'select', id: 'plate', selected: false },
      { type: 'select', id: 'outline', selected: true },
    ]))
    expect(screen.getByTestId('graph-inspector')).toHaveTextContent('outline')
  })

  it('selects on click and deselects on the pane', () => {
    render(<Harness />)
    selectNode('bore')
    expect(screen.getByTestId('graph-inspector')).toHaveTextContent('bore')
    act(() => rf.props.onNodesChange([{ type: 'select', id: 'bore', selected: false }]))
    expect(screen.queryByTestId('graph-inspector')).not.toBeInTheDocument()
    selectNode('bore')
    act(() => rf.props.onPaneClick())
    expect(screen.getByText('graph.select_hint')).toBeInTheDocument()
  })
})

describe('GraphEditor: wires let go somewhere else than on a dot', () => {
  const from = { nodeId: 'bore', id: 'out', type: 'source' }
  const drop = (id) => {
    document.elementFromPoint = () => ({ closest: () => (id ? { dataset: { id } } : null) })
    act(() => rf.props.onConnectEnd({ clientX: 1, clientY: 1 }, { isValid: null, fromHandle: from, toHandle: null }))
  }

  it('takes the first free socket of the card it was let go on', () => {
    const spy = vi.fn()
    const loose = structuredClone(FLANGE)
    delete loose.nodes[3].inputs.b
    render(<Harness initial={loose} spy={spy} />)
    drop('drilled')
    expect(lastDoc(spy).nodes[3].inputs).toEqual({ a: 'plate', b: 'bore' })
  })

  it('never replaces an input by guessing', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    drop('drilled')
    expect(spy).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('graph.refused_full(Drilled)')
  })

  it('says why when that card cannot take it, and nothing when let go on empty canvas', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    drop('plate')
    expect(screen.getByRole('alert')).toHaveTextContent('graph.refused_kind(graph.socket.profile,graph.kind.profile,Bore,graph.kind.solid)')
    drop(null)
    expect(spy).not.toHaveBeenCalled()
  })
})

describe('GraphEditor: adding to what is selected', () => {
  const openPalette = () => fireEvent.click(screen.getByRole('button', { name: /graph.palette/ }))

  it('puts a one-shape operation on the selected shape, and hands it the finished part', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    selectNode('drilled')
    openPalette()
    fireEvent.click(screen.getByTestId('graph-palette-fillet'))
    const doc = lastDoc(spy)
    expect(doc.nodes.find((n) => n.type === 'fillet').inputs).toEqual({ shape: 'drilled' })
    expect(doc.outputs).toEqual({ flange: 'fillet_1' })
  })

  it('leaves a two-shape operation for the author to connect', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    selectNode('drilled')
    openPalette()
    fireEvent.click(screen.getByTestId('graph-palette-cut'))
    expect(lastDoc(spy).nodes.find((n) => n.id === 'cut_1').inputs ?? {}).toEqual({})
    expect(lastDoc(spy).outputs).toEqual({ flange: 'drilled' })
  })
})

describe('GraphEditor: undo', () => {
  it('keeps moving and tidying cards layout-only through undo and redo', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    act(() => rf.props.onNodeDragStop({}, { id: 'bore' }, [{ id: 'bore', position: { x: 511, y: 79 } }]))
    const moved = lastDoc(spy)
    expect(moved.nodes[2].meta.position).toEqual({ x: 511, y: 79 })
    fireEvent.click(screen.getByRole('button', { name: 'graph.tidy' }))
    const undo = screen.getByRole('button', { name: 'graph.undo' })
    const redo = screen.getByRole('button', { name: 'graph.redo' })
    fireEvent.click(undo)
    expect(lastDoc(spy)).toEqual(moved)
    fireEvent.click(undo)
    expect(lastDoc(spy)).toEqual(FLANGE)
    fireEvent.click(redo)
    expect(lastDoc(spy)).toEqual(moved)
    fireEvent.click(redo)
    expect(lastDoc(spy)).toEqual(FLANGE)
    expect(spy.mock.calls.map(([, opts]) => opts.layoutOnly)).toEqual([true, true, true, true, true, true])
  })

  it('groups typing in one field, but undoes two settings of the same node separately as geometry', () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const spy = vi.fn()
      render(<Harness spy={spy} />)
      selectNode('bore')
      const change = (name, value) => fireEvent.change(screen.getByLabelText(`graph.param_value(graph.param.${name})`), { target: { value } })
      change('h', '5')
      change('h', '55')
      change('r', '21')
      expect(lastDoc(spy).nodes[2].params).toEqual({ h: 55, r: 21 })
      const undo = screen.getByRole('button', { name: 'graph.undo' })
      const redo = screen.getByRole('button', { name: 'graph.redo' })
      fireEvent.click(undo)
      expect(lastDoc(spy).nodes[2].params).toEqual({ h: 55, r: 12 })
      fireEvent.click(undo)
      expect(lastDoc(spy)).toEqual(FLANGE)
      fireEvent.click(redo)
      expect(lastDoc(spy).nodes[2].params).toEqual({ h: 55, r: 12 })
      fireEvent.click(redo)
      expect(lastDoc(spy).nodes[2].params).toEqual({ h: 55, r: 21 })
      expect(spy.mock.calls.every(([, opts]) => opts.layoutOnly === false)).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('takes an edit back with the button and puts it back with the keyboard', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    expect(screen.getByRole('button', { name: 'graph.undo' })).toBeDisabled()
    act(() => rf.props.onNodesDelete([{ id: 'bore' }]))
    fireEvent.click(screen.getByRole('button', { name: 'graph.undo' }))
    expect(lastDoc(spy)).toEqual(FLANGE)
    fireEvent.keyDown(screen.getByTestId('graph-canvas'), { key: 'z', metaKey: true, shiftKey: true })
    expect(lastDoc(spy).nodes.map((n) => n.id)).not.toContain('bore')
    fireEvent.keyDown(screen.getByTestId('graph-canvas'), { key: 'z', ctrlKey: true })
    expect(lastDoc(spy)).toEqual(FLANGE)
  })

  it('brings back the bindings a deletion dropped', () => {
    const spy = vi.fn()
    function Bound() {
      const [bindings, setBindings] = useState({ plate_radius: ['outline.r'] })
      return <Harness spy={(c, o) => { spy(c, o); if (o.bindings) setBindings(o.bindings) }} bindings={bindings} />
    }
    render(<Bound />)
    act(() => rf.props.onNodesDelete([{ id: 'outline' }]))
    expect(lastOpts(spy).bindings).toEqual({})
    fireEvent.click(screen.getByRole('button', { name: 'graph.undo' }))
    expect(lastOpts(spy).bindings).toEqual({ plate_radius: ['outline.r'] })
  })

  it('leaves Cmd+Z in a text field to the field', () => {
    const spy = vi.fn()
    render(<Harness spy={spy} />)
    act(() => rf.props.onNodesDelete([{ id: 'bore' }]))
    selectNode('drilled')
    fireEvent.keyDown(screen.getByLabelText('graph.output_part_id'), { key: 'z', metaKey: true })
    expect(spy).toHaveBeenCalledTimes(1)
  })
})

describe('GraphEditor: filling the window', () => {
  it('becomes a dialog, and Escape on the canvas brings it back', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'graph.expand' }))
    expect(screen.getByRole('dialog', { name: 'flange.graph.json' })).toBeInTheDocument()
    fireEvent.keyDown(screen.getByTestId('graph-canvas'), { key: 'Escape' })
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the list of problems in sight, and a problem leads to its node', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: 'graph.expand' }))
    expect(screen.queryByText(/^graph\.problems/)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'graph.palette' }))
    fireEvent.click(screen.getByTestId('graph-palette-cut'))
    fireEvent.click(screen.getByRole('button', { name: 'inside.close_details' }))
    expect(screen.queryByTestId('graph-inspector')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'cut_1.a:' }))
    expect(screen.getByTestId('graph-inspector')).toBeInTheDocument()
  })
})

describe('GraphEditor on a phone', () => {
  beforeEach(() => { viewport.phone = true })
  afterEach(() => { viewport.phone = false })

  it('opens in the whole window, holding the focus, and can go back to the sheet', () => {
    render(<Harness />)
    expect(screen.getByRole('dialog', { name: 'flange.graph.json' })).toBeInTheDocument()
    expect(screen.getByTestId('graph-canvas')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'graph.collapse' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('puts the details under the canvas and lets them be closed', () => {
    render(<Harness />)
    selectNode('bore')
    const details = screen.getByTestId('graph-inspector')
    expect(details.parentElement.className).toContain('border-t')
    expect(details.parentElement.className).not.toContain('w-96')
    fireEvent.click(screen.getByRole('button', { name: 'inside.close_details' }))
    expect(screen.queryByTestId('graph-inspector')).not.toBeInTheDocument()
    expect(screen.getByText('graph.select_hint')).toBeInTheDocument()
  })
})

describe('GraphEditor inspector', () => {
  function select(id, props = {}) {
    const spy = vi.fn()
    const onBindingsChange = vi.fn()
    render(<Harness spy={spy} onBindingsChange={onBindingsChange} {...props} />)
    selectNode(id)
    return { spy, onBindingsChange }
  }

  it('edits a literal and resets it to the catalog default', () => {
    const { spy } = select('bore')
    fireEvent.change(screen.getByLabelText('graph.param_value(graph.param.h)'), { target: { value: '55' } })
    expect(lastDoc(spy).nodes[2].params.h).toBe(55)
    // The radius comes first, then the height.
    fireEvent.click(screen.getAllByText('graph.reset_default')[1])
    expect(lastDoc(spy).nodes[2].params).not.toHaveProperty('h')
  })

  it('binds a param to a manifest parameter', () => {
    const { onBindingsChange } = select('bore')
    fireEvent.change(screen.getByLabelText('graph.param_mode(graph.param.r)'), { target: { value: 'bound' } })
    // the first bindable manifest parameter is offered first; one driver per node param
    expect(onBindingsChange).toHaveBeenCalledWith({ plate_radius: ['outline.r', 'bore.r'] })
  })

  it('disconnects a socket and deletes the node', () => {
    const { spy } = select('drilled')
    fireEvent.click(screen.getByLabelText('graph.disconnect(graph.socket.cut.b)'))
    expect(lastDoc(spy).nodes[3].inputs).toEqual({ a: 'plate' })
    fireEvent.click(screen.getByLabelText('graph.delete_node(drilled)'))
    expect(lastDoc(spy).nodes.map((n) => n.id)).not.toContain('drilled')
    expect(lastDoc(spy).outputs).toEqual({})
  })

  it('sets and removes the part a solid outputs', () => {
    const { spy } = select('plate')
    const input = screen.getByLabelText('graph.output_part_id')
    fireEvent.change(input, { target: { value: 'blank' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(lastDoc(spy).outputs).toEqual({ flange: 'drilled', blank: 'plate' })
    fireEvent.click(screen.getByText('graph.remove_output'))
    expect(lastDoc(spy).outputs).toEqual({ flange: 'drilled' })
  })

  it('offers no output part on a profile', () => {
    select('outline')
    expect(screen.queryByLabelText('graph.output_part_id')).not.toBeInTheDocument()
  })

  it('says why bindings are unavailable on a project that is not a fork', () => {
    select('bore', { bindBlockedReason: 'graph.bind_blocked_not_fork' })
    expect(screen.getByText('graph.bind_blocked_not_fork')).toBeInTheDocument()
    const option = screen.getByLabelText('graph.param_mode(graph.param.h)').querySelector('option[value="bound"]')
    expect(option.disabled).toBe(true)
  })
})

describe('GraphEditor save and export', () => {
  it('saves on request, and only when there is something to save', () => {
    const onSave = vi.fn()
    const { rerender } = render(<Harness onSave={onSave} saveStatus="clean" />)
    expect(screen.getByRole('button', { name: /graph.save$/ })).toBeDisabled()
    rerender(<Harness onSave={onSave} saveStatus="dirty" />)
    fireEvent.click(screen.getByRole('button', { name: /graph.save$/ }))
    expect(onSave).toHaveBeenCalled()
    expect(screen.getByTestId('graph-save-status')).toHaveTextContent('graph.status_dirty')
  })

  it('shows the save error the server gave', () => {
    render(<Harness saveStatus="error" saveError="parameter binds unknown node" />)
    expect(screen.getByTestId('graph-save-status')).toHaveTextContent('parameter binds unknown node')
  })

  it('offers a fork instead of a save on a commons cartridge', () => {
    const onForkRequest = vi.fn()
    render(<Harness saveBlockedReason="graph.save_blocked_commons" onForkRequest={onForkRequest} />)
    expect(screen.queryByRole('button', { name: /graph.save$/ })).not.toBeInTheDocument()
    expect(screen.getByTestId('graph-save-status')).toHaveTextContent('graph.save_blocked_commons')
    fireEvent.click(screen.getByRole('button', { name: /graph.fork_to_save/ }))
    expect(onForkRequest).toHaveBeenCalled()
  })

  it('exports the document as a .graph.json download', async () => {
    const createObjectURL = vi.fn(() => 'blob:graph')
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    const clicks = []
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
      clicks.push({ download: this.download, href: this.href })
    })
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: /graph.export/ }))
    expect(clicks).toEqual([{ download: 'flange.graph.json', href: 'blob:graph' }])
    const blob = createObjectURL.mock.calls[0][0]
    const text = await new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.readAsText(blob)
    })
    expect(JSON.parse(text)).toEqual(FLANGE)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:graph')
    clickSpy.mockRestore()
  })

  it('opens the declarations panel', () => {
    render(<Harness />)
    fireEvent.click(screen.getByRole('button', { name: /graph.declarations/ }))
    expect(screen.getByTestId('graph-declarations')).toBeInTheDocument()
  })
})

describe('GraphEditor on a large graph', () => {
  // Thirty pins, each moved into place, joined one after another: 89 nodes, one finished part.
  const LARGE = { version: '1.0.0', nodes: [], outputs: { flange: 'join_30' } }
  for (let n = 1; n <= 30; n += 1) {
    LARGE.nodes.push({ id: `pin_${n}`, type: 'cylinder', params: { r: n, h: 5 } })
    LARGE.nodes.push({ id: `place_${n}`, type: 'translate', inputs: { shape: `pin_${n}` }, params: { x: n * 10, y: 0, z: 0 } })
    if (n > 1) LARGE.nodes.push({ id: `join_${n}`, type: 'union', inputs: { a: n === 2 ? 'place_1' : `join_${n - 1}`, b: `place_${n}` } })
  }
  const drawn = () => rf.props.nodes.map((n) => n.id)
  const steps = (id) => rf.props.nodes.find((n) => n.id === id)?.data.steps

  it('opens on a handful of cards, and draws every step when asked', () => {
    render(<Harness initial={LARGE} />)
    expect(drawn().length).toBeLessThan(30)
    fireEvent.click(screen.getByTestId('graph-fold-all'))
    expect(drawn()).toHaveLength(89)
    expect(rf.props.onlyRenderVisibleElements).toBe(true)
    fireEvent.click(screen.getByTestId('graph-fold-all'))
    expect(drawn().length).toBeLessThan(30)
  })

  it('finds a node that is folded away, by name, size or id, and shows it', () => {
    render(<Harness initial={LARGE} />)
    expect(drawn()).not.toContain('pin_17')
    const find = screen.getByRole('combobox', { name: 'graph.find' })
    fireEvent.focus(find)
    fireEvent.change(find, { target: { value: 'pin 17' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    fireEvent.keyDown(find, { key: 'Enter' })
    expect(drawn()).toContain('pin_17')
    expect(screen.getByTestId('graph-inspector')).toHaveTextContent('pin_17')
  })

  it('shows and folds the steps of one card on the card itself', () => {
    render(<Harness initial={LARGE} />)
    const card = rf.props.nodes.find((n) => n.data.steps?.folded).id
    const before = drawn().length
    fireEvent.click(screen.getByTestId(`graph-steps-${card}`))
    expect(steps(card).folded).toBe(false)
    expect(drawn().length).toBeGreaterThan(before)
    fireEvent.click(screen.getByTestId(`graph-steps-${card}`))
    expect(drawn()).toHaveLength(before)
  })

  it('removes a folded card with the steps that are only there for it, says so, and changes nothing else', () => {
    const spy = vi.fn()
    render(<Harness initial={LARGE} spy={spy} />)
    const card = rf.props.nodes.find((n) => n.data.steps?.folded)
    const inside = card.data.steps.count
    act(() => rf.props.onNodesDelete([card]))
    expect(lastDoc(spy).nodes).toHaveLength(89 - inside - 1)
    expect(screen.getByTestId('graph-notice')).toHaveTextContent('graph.removed_steps')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('moves the steps with the card they are folded into', () => {
    const spy = vi.fn()
    const placed = structuredClone(LARGE)
    for (const node of placed.nodes) node.meta = { position: { x: 100, y: 100 } }
    render(<Harness initial={placed} spy={spy} />)
    // An arrangement of the author's own is shown as it is, until they fold it.
    expect(drawn()).toHaveLength(89)
    fireEvent.click(screen.getByTestId('graph-fold-all'))
    const card = rf.props.nodes.find((n) => n.data.steps?.folded)
    act(() => rf.props.onNodeDragStop({}, card, [{ ...card, position: { x: 140, y: 90 } }]))
    const moved = lastDoc(spy).nodes.filter((n) => n.meta.position.x === 140 && n.meta.position.y === 90)
    expect(moved).toHaveLength(card.data.steps.count + 1)
    expect(lastOpts(spy)).toEqual({ layoutOnly: true })
  })
})

describe('GraphEditor and a type of node this Studio does not know', () => {
  it('draws it with the inputs it has, and says so', () => {
    render(<Harness initial={{
      version: '1.0.0',
      nodes: [{ id: 'plate', type: 'box' }, { id: 'bent', type: 'bend_sheet', inputs: { shape: 'plate' }, params: { radius: 4 } }],
      outputs: { flange: 'bent' },
    }} />)
    const card = screen.getByTestId('graph-node-bent')
    expect(card).toHaveTextContent('Bent')
    expect(card).toHaveTextContent('bend sheet')
    expect(screen.getByTestId('handle-target-shape')).toBeInTheDocument()
    expect(screen.getByTestId('rf').dataset.edges).toBe('plate->bent.shape')
    selectNode('bent')
    expect(screen.getByText('graph.unknown_type(bend_sheet)')).toBeInTheDocument()
  })
})
