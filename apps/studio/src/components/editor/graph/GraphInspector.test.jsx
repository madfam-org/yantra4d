import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

// The catalog as it reads once the engine marks numeric params expressible.
vi.mock('../../../config/graph-node-catalog.json', async (importOriginal) => {
  const catalog = structuredClone((await importOriginal()).default)
  for (const spec of Object.values(catalog.nodes)) {
    for (const param of Object.values(spec.params)) param.expr = param.kind === 'float' || param.kind === 'count'
  }
  return { default: catalog }
})
// One object, as the provider gives: a `t` that changes on every render would redraw the canvas for ever.
const lang = vi.hoisted(() => ({
  t: (key, params) => (params ? `${key}(${Object.values(params).join(',')})` : key),
}))
vi.mock('../../../contexts/system/LanguageProvider', () => ({
  useLanguage: () => lang,
}))

const GraphInspector = (await import('./GraphInspector')).default
const { useNodeWords } = await import('./nodeWords')
const { checkExpression } = await import('../../../lib/graph/graphExpressions')
const { valueReader } = await import('../../../lib/graph/graphReadOnly')
const { useGraphView } = await import('../../../hooks/editor/useGraphView')

const DOC = {
  version: '1.0.0',
  nodes: [{ id: 'body', type: 'box', params: { w: { expr: 'width / 2' } } }],
  outputs: { part: 'body' },
}
const MANIFEST = [
  { id: 'width', type: 'slider', default: 40 },
  { id: 'nema', type: 'select', default: 'NEMA17', options: [{ value: 'NEMA17' }] },
  { id: 'odd', type: 'slider' },
]

/** The inspector with the words its editor gives it. */
function Inspector(props) {
  const view = useGraphView(props.doc, { shownParts: [], selectedId: props.node.id, onSelect: () => {}, editing: true })
  return <GraphInspector words={useNodeWords()} partLabel={(id) => id} view={view} valueOf={valueReader(props.doc, {}, {})} {...props} />
}

function setup(doc = DOC, node = doc.nodes[0]) {
  const onDocChange = vi.fn()
  render(
    <Inspector
      doc={doc}
      node={node}
      issues={[]}
      bindings={{}}
      bindable={[]}
      bindBlockedReason={null}
      manifestParameters={MANIFEST}
      partIds={['part']}
      checkExpression={(expr) => checkExpression(expr, doc.parameters ?? {}, {}, [])}
      onDocChange={onDocChange}
      onBindingsChange={vi.fn()}
      onDelete={vi.fn()}
    />,
  )
  return { onDocChange, last: () => onDocChange.mock.calls[onDocChange.mock.calls.length - 1][0] }
}

describe('GraphInspector expressions', () => {
  it('declares a manifest parameter an expression reads, with its manifest default', () => {
    const { last } = setup()
    fireEvent.click(screen.getByText('graph.declare_parameter(width)'))
    expect(last().parameters).toEqual({ width: { default: 40 } })
    expect(last().version).toBe('1.1.0')
  })

  it('declares a named select with its option as default; the map is the author’s to add', () => {
    const doc = { ...DOC, nodes: [{ id: 'body', type: 'box', params: { w: { expr: 'nema * 2' } } }] }
    const { last } = setup(doc)
    fireEvent.click(screen.getByText('graph.declare_parameter(nema)'))
    expect(last().parameters).toEqual({ nema: { default: 'NEMA17' } })
  })

  it('falls back to 0 for a manifest parameter with no default', () => {
    const doc = { ...DOC, nodes: [{ id: 'body', type: 'box', params: { w: { expr: 'odd' } } }] }
    const { last } = setup(doc)
    fireEvent.click(screen.getByText('graph.declare_parameter(odd)'))
    expect(last().parameters).toEqual({ odd: { default: 0 } })
  })

  it('writes an expression as the author types', () => {
    const { last } = setup()
    fireEvent.change(screen.getByTestId('graph-expr-body-w'), { target: { value: 'width / 4' } })
    expect(last().nodes[0].params.w).toEqual({ expr: 'width / 4' })
  })
})

describe('GraphInspector edge cases', () => {
  it('shows node-level issues', () => {
    const onDocChange = vi.fn()
    render(
      <Inspector doc={DOC} node={DOC.nodes[0]} issues={[{ message: 'Duplicate node id "body".', nodeId: 'body' }]}
        bindings={{}} bindable={[]} bindBlockedReason={null} manifestParameters={[]} partIds={[]}
        checkExpression={() => ({ undeclared: [] })} onDocChange={onDocChange} onBindingsChange={vi.fn()} onDelete={vi.fn()} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Duplicate node id')
  })

  it('ignores an empty part id', () => {
    const { onDocChange } = setup()
    fireEvent.click(screen.getByText('graph.set_output'))
    fireEvent.keyDown(screen.getByLabelText('graph.output_part_id'), { key: 'Enter' })
    expect(onDocChange).not.toHaveBeenCalled()
  })
})

describe('GraphInspector connections', () => {
  const WIRED = {
    version: '1.0.0',
    nodes: [
      { id: 'outline', type: 'profile_circle' },
      { id: 'plate', type: 'box' },
      { id: 'pin', type: 'cylinder' },
      { id: 'body', type: 'cut', inputs: { a: 'plate' } },
      { id: 'soft', type: 'fillet', inputs: { shape: 'body' } },
    ],
    outputs: { part: 'soft' },
  }

  it('offers only what may be connected: no outline, no loop, not itself', () => {
    setup(WIRED, WIRED.nodes[3])
    const options = [...screen.getByLabelText('graph.connect_from(graph.socket.cut.b)').options].map((o) => o.value)
    expect(options).toEqual(['', 'plate', 'pin'])
  })

  it('connects and disconnects without a pointer', () => {
    const { last } = setup(WIRED, WIRED.nodes[3])
    fireEvent.change(screen.getByLabelText('graph.connect_from(graph.socket.cut.b)'), { target: { value: 'pin' } })
    expect(last().nodes[3].inputs).toEqual({ a: 'plate', b: 'pin' })
    fireEvent.change(screen.getByLabelText('graph.connect_from(graph.socket.cut.a)'), { target: { value: '' } })
    expect(last().nodes[3].inputs).toEqual({})
  })
})

describe('GraphInspector: a type of node this Studio does not know', () => {
  const NEWER = {
    version: '1.0.0',
    nodes: [
      { id: 'plate', type: 'box' },
      { id: 'pin', type: 'cylinder' },
      { id: 'mystery', type: 'bend_sheet', inputs: { shape: 'plate' }, params: { radius: 4, mood: 'soft' } },
    ],
    outputs: { part: 'mystery' },
  }

  it('is still named, wired and edited by what it holds', () => {
    const { last } = setup(NEWER, NEWER.nodes[2])
    expect(screen.getByTestId('graph-inspector')).toHaveTextContent('Mystery')
    fireEvent.change(screen.getByLabelText('graph.connect_from(graph.socket.shape)'), { target: { value: 'pin' } })
    expect(last().nodes[2].inputs).toEqual({ shape: 'pin' })
    fireEvent.change(screen.getByLabelText('graph.param_value(graph.param.radius)'), { target: { value: '5' } })
    expect(last().nodes[2].params).toEqual({ radius: 5, mood: 'soft' })
    fireEvent.change(screen.getByLabelText('graph.param_value(mood)'), { target: { value: 'hard' } })
    expect(last().nodes[2].params).toEqual({ radius: 4, mood: 'hard' })
  })
})
