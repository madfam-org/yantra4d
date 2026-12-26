import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, within, act } from '@testing-library/react'
import { axe } from '../../test/axe-setup'
import { toHaveNoViolations } from 'jest-axe'

expect.extend(toHaveNoViolations)

// React Flow needs a real layout engine; this stand-in renders the node cards
// through the canvas's own nodeTypes and keeps the props it was given, so a
// test can check what the canvas allows (nothing that edits) and click a node.
const rf = vi.hoisted(() => ({
  props: null,
  applied: [],
  flow: {
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    setViewport: () => Promise.resolve(true),
    fitView: () => Promise.resolve(true),
    zoomTo: () => Promise.resolve(true),
    getZoom: () => 1,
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
            <div key={n.id} role={n.ariaRole} aria-label={n.ariaLabel} tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter') props.onNodesChange([{ type: 'select', id: n.id, selected: true }]) }}
              {...n.domAttributes}
              className="react-flow__node" data-id={n.id} data-testid={`rf-node-${n.id}`} onClick={(e) => props.onNodeClick?.(e, n)}>
              <Card id={n.id} data={n.data} selected={!!n.selected} isConnectable={false} />
            </div>
          )
        })}
        {props.children}
      </div>
    )
  },
  ReactFlowProvider: ({ children }) => children,
  applyNodeChanges: (changes, nodes) => { rf.applied.push(...changes); return nodes },
  Handle: ({ type, id }) => <span data-testid={`handle-${type}-${id}`} />,
  Position: { Left: 'left', Right: 'right', Top: 'top', Bottom: 'bottom' },
  useReactFlow: () => rf.flow,
  Background: () => null,
  Controls: () => null,
  MiniMap: () => null,
}))
vi.mock('@xyflow/react/dist/style.css', () => ({}))
// One object, as the provider gives: a `t` that changes on every render would redraw the canvas for ever.
const lang = vi.hoisted(() => ({
  t: (key, params) => (params ? `${key}(${Object.values(params).join(',')})` : key),
}))
vi.mock('../../contexts/system/LanguageProvider', () => ({
  useLanguage: () => lang,
}))
vi.mock('../../contexts/system/ThemeProvider', () => ({ useTheme: () => ({ theme: 'light' }) }))

const InsidePanel = (await import('./InsidePanel')).default

const FLANGE = {
  version: '1.0.0',
  nodes: [
    { id: 'outline', type: 'profile_circle', params: { r: 45 } },
    { id: 'plate', type: 'extrude', inputs: { profile: 'outline' }, params: { height: 8 } },
    { id: 'bore', type: 'cylinder', params: { r: 12, h: 400 } },
    { id: 'drilled', type: 'cut', inputs: { a: 'plate', b: 'bore' } },
  ],
  outputs: { flange: 'drilled' },
}
const ready = (doc = FLANGE, extra = {}) => ({
  status: 'ready', error: null,
  graph: { mode: 'flange', path: 'flange.graph.json', role: 'source', script: null, content: JSON.stringify(doc), ...extra },
})
const BINDINGS = { plate_radius: ['outline.r'], thickness: ['plate.height'] }
const LABELS = { plate_radius: 'Plate radius', thickness: 'Thickness' }

function renderPanel(props = {}) {
  return render(
    <InsidePanel
      state={ready()}
      onRetry={vi.fn()}
      bindings={BINDINGS}
      values={{ plate_radius: 50, thickness: 8 }}
      labelOf={(id) => LABELS[id] ?? id}
      activeParamId={null}
      {...props}
    />,
  )
}

beforeEach(() => { rf.props = null; rf.applied = [] })

describe('InsidePanel: the graph, read-only', () => {
  it('draws every node, and a wire wherever two cards do not touch', () => {
    renderPanel()
    for (const id of ['outline', 'plate', 'bore', 'drilled']) expect(screen.getByTestId(`rf-node-${id}`)).toBeInTheDocument()
    expect(screen.getByTestId('rf').dataset.edges.split('|').sort()).toEqual(['bore->drilled.b', 'plate->drilled.a'])
    // The outline and the plate it becomes are one stack: they touch.
    expect(rf.props.nodes.find((n) => n.id === 'plate').data.stack).toBe('last')
  })

  it('allows nothing that would edit the document', () => {
    renderPanel()
    expect(rf.props.nodesDraggable).toBe(false)
    expect(rf.props.nodesConnectable).toBe(false)
    expect(rf.props.deleteKeyCode).toBeNull()
    expect(rf.props.onConnect).toBeUndefined()
    expect(rf.props.onEdgesChange).toBeUndefined()
    expect(rf.props.onNodeDragStop).toBeUndefined()
    expect(rf.props.nodes.every((n) => n.draggable === false && n.connectable === false && n.deletable === false)).toBe(true)
    expect(screen.queryByText('graph.save')).toBeNull()
    expect(screen.queryByText('graph.palette')).toBeNull()
  })

  it('says how many nodes, and that the graph builds the view', () => {
    renderPanel()
    expect(screen.getByTestId('inside-summary')).toHaveTextContent('inside.node_count(4) · inside.role_source')
  })

  it('names the script a twin stands beside', () => {
    renderPanel({ state: ready(FLANGE, { role: 'twin', script: 'main.py' }) })
    expect(screen.getByTestId('inside-summary')).toHaveTextContent('inside.role_twin(main.py)')
  })

  it('uses the singular for one node', () => {
    renderPanel({ state: ready({ ...FLANGE, nodes: [FLANGE.nodes[0]] }) })
    expect(screen.getByTestId('inside-summary')).toHaveTextContent('inside.node_count_one(1)')
  })
})

describe('InsidePanel: React Flow changes', () => {
  it('applies measurements only: a move or a removal from React Flow changes nothing', () => {
    renderPanel()
    act(() => {
      rf.props.onNodesChange([
        { type: 'position', id: 'bore', position: { x: 999, y: 0 } },
        { type: 'remove', id: 'bore' },
      ])
    })
    expect(rf.applied).toEqual([])
    expect(screen.getByTestId('rf-node-bore')).toBeInTheDocument()
    expect(screen.getByText('inside.select_hint')).toBeInTheDocument()
    act(() => { rf.props.onNodesChange([{ type: 'dimensions', id: 'bore', dimensions: { width: 150, height: 60 } }]) })
    expect(rf.applied.map((c) => c.type)).toEqual(['dimensions'])
  })

  it('keeps measured sizes when a hover mark changes the node set', () => {
    const { rerender } = renderPanel()
    const measured = rf.props.nodes.map((n) => ({ ...n, measured: { width: 150, height: 60 } }))
    // Simulate React Flow having measured every node, then a hover mark arriving.
    act(() => { rf.props.onNodesChange(measured.map((n) => ({ type: 'dimensions', id: n.id, dimensions: n.measured }))) })
    rerender(
      <InsidePanel state={ready()} onRetry={vi.fn()} bindings={BINDINGS} values={{}} labelOf={(id) => id} activeParamId="plate_radius" />,
    )
    expect(rf.props.nodes.find((n) => n.id === 'outline').data.highlighted).toBe(true)
  })
})

describe('InsidePanel: selecting a node shows what drives its inputs', () => {
  it('shows a hint until a node is selected', () => {
    renderPanel()
    expect(screen.getByText('inside.select_hint')).toBeInTheDocument()
  })

  it('shows a bound input with its slider label and current value', () => {
    renderPanel()
    fireEvent.click(screen.getByTestId('rf-node-outline'))
    const row = screen.getByTestId('inside-param-r')
    expect(row.dataset.source).toBe('bound')
    expect(row).toHaveTextContent('50 mm inside.source_bound(Plate radius)')
  })

  it('shows a literal and a node default', () => {
    renderPanel()
    fireEvent.click(screen.getByTestId('rf-node-bore'))
    expect(screen.getByTestId('inside-param-h')).toHaveTextContent('400 mm inside.source_literal')
    fireEvent.click(screen.getByTestId('rf-node-outline'))
    expect(screen.getByTestId('inside-param-plane')).toHaveTextContent('XY inside.source_default')
  })

  it('shows an expression and the sliders it reads', () => {
    const doc = {
      version: '1.1.0',
      parameters: { plate_radius: { default: 45 } },
      nodes: [{ id: 'outline', type: 'profile_circle', params: { r: { expr: 'plate_radius / 2' } } }],
      outputs: { flange: 'outline' },
    }
    renderPanel({ state: ready(doc), bindings: {} })
    fireEvent.click(screen.getByTestId('rf-node-outline'))
    expect(screen.getByTestId('inside-param-r')).toHaveTextContent('25 mm inside.source_reads(Plate radius)plate radius / 2')
  })

  it('lists wired inputs and follows one to its node', () => {
    renderPanel()
    fireEvent.click(screen.getByTestId('rf-node-drilled'))
    const details = screen.getByTestId('inside-node-details')
    fireEvent.click(within(details).getByRole('button', { name: 'Plate' }))
    expect(screen.getByTestId('inside-node-details')).toHaveTextContent('plate')
    expect(screen.getByTestId('inside-param-height')).toBeInTheDocument()
  })

  it('clicking the selected node again clears the selection', () => {
    renderPanel()
    fireEvent.click(screen.getByTestId('rf-node-bore'))
    fireEvent.click(screen.getByTestId('rf-node-bore'))
    expect(screen.getByText('inside.select_hint')).toBeInTheDocument()
  })
})

describe('InsidePanel: the link to the sliders', () => {
  it('marks the nodes the active parameter drives, and only those', () => {
    renderPanel({ activeParamId: 'plate_radius' })
    expect(screen.getByTestId('graph-node-outline').dataset.highlighted).toBe('true')
    expect(screen.getByTestId('graph-node-plate').dataset.highlighted).toBe('false')
    expect(screen.getByTestId('inside-link')).toHaveTextContent('inside.drives_one(Plate radius,1)')
  })

  it('says so when the active parameter drives nothing here', () => {
    renderPanel({ activeParamId: 'colour' })
    expect(screen.getByTestId('inside-link')).toHaveTextContent('colour · inside.drives_none')
    expect(screen.getAllByTestId(/^graph-node-/).every((n) => n.dataset.highlighted === 'false')).toBe(true)
  })

  it('marks the driven input in the selected node', () => {
    renderPanel({ activeParamId: 'thickness' })
    fireEvent.click(screen.getByTestId('rf-node-plate'))
    expect(screen.getByTestId('inside-param-height').dataset.active).toBe('true')
  })

  it('marks the nodes of a setting chosen from the list, without a pointer', () => {
    renderPanel()
    const choose = screen.getByLabelText('inside.trace_label')
    expect([...choose.options].map((o) => o.textContent)).toEqual(['inside.trace_choose', 'Plate radius', 'Thickness'])
    fireEvent.change(choose, { target: { value: 'thickness' } })
    expect(screen.getByTestId('graph-node-plate').dataset.highlighted).toBe('true')
    expect(screen.getByTestId('inside-link')).toHaveTextContent('inside.drives_one(Thickness,1)')
  })
})

describe('InsidePanel: by keyboard and by voice', () => {
  it('selects on Enter and lets go on Escape, which React Flow reports as selections', () => {
    renderPanel()
    fireEvent.keyDown(screen.getByTestId('rf-node-bore'), { key: 'Enter' })
    expect(screen.getByTestId('inside-node-details')).toHaveTextContent('bore')
    act(() => { rf.props.onNodesChange([{ type: 'select', id: 'bore', selected: false }]) })
    expect(screen.queryByTestId('inside-node-details')).toBeNull()
  })

  it('names every node by its place, its name and what it does, and says whether it is selected', () => {
    renderPanel()
    expect(screen.getByRole('button', { name: /^4\. Drilled\. graph\.type\.cut\. inside\.produces\(flange\)$/ })).toHaveAttribute('aria-pressed', 'false')
  })

  it('follows the wires with the arrow keys', () => {
    renderPanel()
    const node = screen.getByTestId('rf-node-drilled')
    node.focus()
    fireEvent.keyDown(node, { key: 'ArrowUp' })
    expect(screen.getByTestId('rf-node-plate')).toHaveFocus()
    fireEvent.keyDown(screen.getByTestId('rf-node-plate'), { key: 'ArrowRight' })
    expect(screen.getByTestId('rf-node-bore')).toHaveFocus()
    fireEvent.keyDown(screen.getByTestId('rf-node-bore'), { key: 'ArrowDown' })
    expect(node).toHaveFocus()
    expect(screen.getByTestId('inside-node-details')).toHaveTextContent('drilled')
  })
})

describe('InsidePanel: one mode of a graph with several parts', () => {
  const MANY = {
    version: '1.0.0',
    nodes: [...FLANGE.nodes, { id: 'cap', type: 'sphere', params: { r: 9 } }],
    outputs: { flange: 'drilled', lid: 'cap' },
  }

  it('shows the nodes of this mode, and the rest on request', () => {
    renderPanel({ state: ready(MANY), partIds: ['lid'], partLabel: (id) => (id === 'lid' ? 'The lid' : id) })
    expect(screen.getAllByTestId(/^graph-node-/)).toHaveLength(1)
    expect(screen.getByTestId('graph-node-cap')).toHaveTextContent('inside.produces(The lid)')
    expect(screen.getByTestId('inside-summary')).toHaveTextContent('inside.node_count_mode(1,5)')
    const show = screen.getByLabelText('graph.show_label')
    expect([...show.options].map((o) => o.textContent)).toEqual(['The lid', 'flange', 'graph.show_all(5)'])
    fireEvent.change(show, { target: { value: 'all' } })
    expect(screen.getAllByTestId(/^graph-node-/)).toHaveLength(5)
    fireEvent.change(show, { target: { value: 'part:lid' } })
    expect(screen.getAllByTestId(/^graph-node-/)).toHaveLength(1)
  })

  it('counts only what a setting does here', () => {
    renderPanel({ state: ready(MANY), partIds: ['lid'], activeParamId: 'plate_radius' })
    expect(screen.getByTestId('inside-link')).toHaveTextContent('inside.drives_none')
  })

  it('tells the 3D view which finished part is selected, and when none is', () => {
    const onPartsFocus = vi.fn()
    renderPanel({ onPartsFocus })
    fireEvent.click(screen.getByTestId('rf-node-drilled'))
    expect(onPartsFocus).toHaveBeenLastCalledWith(['flange'])
    fireEvent.click(screen.getByTestId('rf-node-bore'))
    expect(onPartsFocus).toHaveBeenLastCalledWith([])
  })
})

describe('InsidePanel: the list reading', () => {
  it('lists the nodes in build order and selects from the list', () => {
    renderPanel({ activeParamId: 'plate_radius' })
    fireEvent.click(screen.getByRole('radio', { name: /inside.layout_list/ }))
    const list = screen.getByTestId('inside-node-list')
    const buttons = within(list).getAllByRole('button')
    expect(buttons.map((b) => within(b).getByTestId('inside-list-name').textContent)).toEqual(['Outline', 'Plate', 'Bore', 'Drilled'])
    expect(buttons[0].dataset.highlighted).toBe('true')
    fireEvent.click(buttons[3])
    expect(buttons[3]).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByTestId('inside-node-details')).toHaveTextContent('drilled')
  })
})

describe('InsidePanel: states', () => {
  it('loading', () => {
    renderPanel({ state: { status: 'loading', graph: null, error: null } })
    expect(screen.getByRole('status')).toHaveTextContent('inside.loading')
  })

  it('error offers a retry', () => {
    const onRetry = vi.fn()
    renderPanel({ state: { status: 'error', graph: null, error: new Error('x') }, onRetry })
    expect(screen.getByRole('alert')).toHaveTextContent('inside.error')
    fireEvent.click(screen.getByRole('button', { name: /inside.retry/ }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('an unreadable document says so instead of drawing nothing', () => {
    renderPanel({ state: { status: 'ready', error: null, graph: { mode: 'm', path: 'g.graph.json', role: 'source', script: null, content: 'nope' } } })
    expect(screen.getByText('inside.unreadable')).toBeInTheDocument()
    expect(screen.queryByTestId('rf')).toBeNull()
  })
})

describe('InsidePanel: accessibility', () => {
  it('has no axe violations with a node selected, in both layouts', async () => {
    const { container } = renderPanel({ activeParamId: 'plate_radius' })
    fireEvent.click(screen.getByTestId('rf-node-outline'))
    expect(await axe(container)).toHaveNoViolations()
    fireEvent.click(screen.getByRole('radio', { name: /inside.layout_list/ }))
    expect(await axe(container)).toHaveNoViolations()
  })
})

describe('InsidePanel: a large graph', () => {
  // Thirty pins, each moved into place, joined one after another: 89 nodes, one finished part.
  const LARGE = { version: '1.0.0', nodes: [], outputs: { flange: 'join_30' } }
  for (let n = 1; n <= 30; n += 1) {
    LARGE.nodes.push({ id: `pin_${n}`, type: 'cylinder', params: { r: n, h: 5 } })
    LARGE.nodes.push({ id: `place_${n}`, type: 'translate', inputs: { shape: `pin_${n}` }, params: { x: n * 10, y: 0, z: 0 } })
    if (n > 1) LARGE.nodes.push({ id: `join_${n}`, type: 'union', inputs: { a: n === 2 ? 'place_1' : `join_${n - 1}`, b: `place_${n}` } })
  }
  const drawn = () => rf.props.nodes.map((n) => n.id)

  it('folds what is only a step of something larger, and says how many steps', () => {
    renderPanel({ state: ready(LARGE) })
    expect(drawn().length).toBeLessThan(30)
    const card = rf.props.nodes.find((n) => n.data.steps?.folded)
    expect(card.ariaLabel).toContain(`graph.steps(${card.data.steps.count})`)
    expect(card.domAttributes['aria-expanded']).toBe(false)
  })

  it('opens and folds a card from the keyboard', () => {
    renderPanel({ state: ready(LARGE) })
    const { id } = rf.props.nodes.find((n) => n.data.steps?.folded)
    const before = drawn().length
    fireEvent.keyDown(screen.getByTestId(`rf-node-${id}`), { key: '+' })
    expect(drawn().length).toBeGreaterThan(before)
    fireEvent.keyDown(screen.getByTestId(`rf-node-${id}`), { key: '-' })
    expect(drawn()).toHaveLength(before)
  })

  it('finds a node that is folded away and shows it with its details', () => {
    renderPanel({ state: ready(LARGE) })
    const find = screen.getByRole('combobox', { name: 'graph.find' })
    fireEvent.focus(find)
    fireEvent.change(find, { target: { value: 'pin 17' } })
    fireEvent.click(screen.getByRole('option'))
    expect(drawn()).toContain('pin_17')
    expect(screen.getByTestId('inside-node-details')).toHaveTextContent('pin_17')
  })

  it('shows only what makes one node, and everything again', () => {
    renderPanel({ state: ready(LARGE) })
    const find = screen.getByRole('combobox', { name: 'graph.find' })
    fireEvent.focus(find)
    fireEvent.change(find, { target: { value: 'join 5' } })
    fireEvent.click(screen.getAllByRole('option')[0])
    fireEvent.click(screen.getByRole('button', { name: 'graph.only_this' }))
    expect(drawn().sort()).toEqual(['join_2', 'join_3', 'join_4', 'join_5', 'pin_1', 'pin_2', 'pin_3', 'pin_4', 'pin_5', 'place_1', 'place_2', 'place_3', 'place_4', 'place_5'])
    fireEvent.change(screen.getByLabelText('graph.show_label'), { target: { value: 'all' } })
    expect(drawn().length).toBeGreaterThan(14)
  })
})

describe('InsidePanel: a limit and a type it does not know', () => {
  it('says when the settings break a limit', () => {
    const doc = {
      version: '1.1.0',
      parameters: { plate_radius: { default: 45 } },
      nodes: [{ id: 'plate', type: 'box' }, { id: 'fits', type: 'require', inputs: { shape: 'plate' }, params: { when: { expr: 'plate_radius <= 48' } } }],
      outputs: { flange: 'fits' },
    }
    const { unmount } = renderPanel({ state: ready(doc), bindings: {} })
    expect(screen.getByTestId('graph-node-fits')).toHaveTextContent('graph.limit_broken')
    fireEvent.click(screen.getByTestId('rf-node-fits'))
    expect(screen.getByText('inside.limit_broken')).toBeInTheDocument()
    unmount()
    renderPanel({ state: ready(doc), bindings: {}, values: { plate_radius: 40 } })
    expect(screen.getByTestId('graph-node-fits')).not.toHaveTextContent('graph.limit_broken')
  })

  it('draws a type it does not know with the inputs and settings it has', () => {
    renderPanel({ state: ready({
      version: '1.0.0',
      nodes: [{ id: 'plate', type: 'box' }, { id: 'bent', type: 'bend_sheet', inputs: { shape: 'plate' }, params: { radius: 4 } }],
      outputs: { flange: 'bent' },
    }) })
    expect(screen.getByTestId('graph-node-bent')).toHaveTextContent('bend sheet')
    fireEvent.click(screen.getByTestId('rf-node-bent'))
    expect(screen.getByTestId('inside-param-radius')).toHaveTextContent('4')
  })
})

describe('InsidePanel: settings that are not one number', () => {
  const HOOKS = {
    version: '1.1.0',
    parameters: { width: { default: 40 } },
    derived: [{ id: 'half', expr: 'width / 2' }],
    nodes: [
      { id: 'outline', type: 'profile_path', params: { segments: [{ to: [0, 0] }, { to: [{ expr: 'half' }, 0] }, { via: [24, 6], to: [20, 12] }, { to: [0, 12] }] } },
      { id: 'hook', type: 'extrude', inputs: { profile: 'outline' }, params: { height: 4 } },
      { id: 'row', type: 'repeat', inputs: { shape: 'hook' }, params: { count: 3, x: { expr: '30 * i' }, angle: { expr: 'i % 2 == 0 ? 0 : 15' } } },
    ],
    outputs: { rail: 'row' },
  }
  const show = (id) => {
    renderPanel({ state: ready(HOOKS), bindings: {}, values: { width: 40 }, labelOf: (id) => id })
    fireEvent.click(screen.getByTestId(`rf-node-${id}`))
  }

  it('draws an outline instead of listing its coordinates', () => {
    show('outline')
    const line = screen.getByTestId('inside-param-segments')
    expect(within(line).getByTestId('graph-outline-drawing')).toBeTruthy()
    expect(line.textContent).not.toMatch(/[{"]/)
    expect(within(line).getByText('inside.source_reads(width)')).toBeTruthy()
  })

  it('says what i is where a formula needs it, and leaves an even step to its values', () => {
    show('row')
    expect(screen.getByTestId('inside-param-x').textContent).toContain('0, 30, 60 mm')
    expect(screen.getByTestId('inside-param-x').textContent).not.toContain('inside.series_i')
    expect(screen.getByTestId('inside-param-angle').textContent).toContain('inside.series_i')
  })
})

describe('InsidePanel: the canvas stays where the visitor is', () => {
  const original = { ...rf.flow }
  let at
  beforeEach(() => {
    at = { x: 0, y: 0, zoom: 1 }
    rf.flow.getViewport = () => at
    rf.flow.setViewport = (to) => { at = to; return Promise.resolve(true) }
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(480)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300)
  })
  afterEach(() => { Object.assign(rf.flow, original); vi.restoreAllMocks() })

  it('goes to a node that is picked, and does not jump back when its details close', () => {
    const long = {
      version: '1.0.0',
      nodes: [{ id: 'block', type: 'box' }, ...Array.from({ length: 12 }, (_, i) => ({ id: `lift_${i}`, type: 'cut', inputs: { a: i === 0 ? 'block' : `lift_${i - 1}`, b: 'block' } }))],
      outputs: { flange: 'lift_11' },
    }
    renderPanel({ state: ready(long), bindings: {}, values: {} })
    const opened = at
    fireEvent.click(screen.getByTestId('rf-node-block'))
    const reading = at
    expect(reading.y).toBeGreaterThan(opened.y)
    fireEvent.click(screen.getByRole('button', { name: 'inside.close_details' }))
    expect(screen.queryByTestId('inside-node-details')).toBeNull()
    expect(at).toBe(reading)
  })
})
