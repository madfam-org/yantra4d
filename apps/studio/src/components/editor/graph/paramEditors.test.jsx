import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import en from '../../../locales/en.json'

// In the visitor's own words, because whether they can be understood is the point here.
vi.mock('../../../contexts/system/LanguageProvider', () => {
  const t = (key, params = {}) => (en[key] ?? key).replace(/\{(\w+)\}/g, (hole, name) => String(params[name] ?? hole))
  return { useLanguage: () => ({ t, language: 'en' }) }
})

import catalog from '../../../config/graph-node-catalog.json'
import { checkExpression } from '../../../lib/graph/graphExpressions'
import GraphParamField from './GraphParamField'
import RuleOutline from './RuleOutline'

const SETTINGS = [
  { id: 'size', type: 'slider', default: 12, label: 'Size' },
  { id: 'lid', type: 'checkbox', default: true, label: 'With a lid' },
  { id: 'fit', type: 'select', default: 'snug', label: 'Fit', options: [{ value: 'snug', label: 'Snug' }, { value: 'loose', label: 'Loose' }] },
]
const PARAMETERS = { size: { default: 12 }, lid: { default: true }, fit: { default: 'snug', map: { snug: 1, loose: 2 } } }
const SCOPE = { size: 12, lid: true, fit: 1 }

/** One setting of a node, holding what is written like the document does. */
function Field({ type, name, start, spy, ...rest }) {
  const spec = catalog.nodes[type].params[name]
  const [value, setValue] = useState(start)
  const write = (next) => { spy?.(next); setValue(next) }
  return (
    <GraphParamField
      nodeId="n" name={name} label={en[`graph.param.${type}.${name}`] ?? name} spec={spec} value={value} boundTo={null}
      bindable={[]} bindBlockedReason={null} settings={SETTINGS} parameters={PARAMETERS}
      checkExpression={(expr, also) => checkExpression(expr, PARAMETERS, SCOPE, [], also)}
      onLiteral={write} onReset={() => write(undefined)} onBind={() => {}} onExpression={(expr) => write({ expr })} onDeclare={() => {}}
      {...rest}
    />
  )
}
const show = (props) => {
  const spy = vi.fn()
  render(<Field spy={spy} {...props} />)
  return { written: () => spy.mock.lastCall?.[0], spy }
}
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

describe('a value for each copy', () => {
  const X = { type: 'repeat', name: 'x', counts: { i: 6 } }

  it('starts as a first copy and a step, and lists what every copy gets', () => {
    show({ ...X, start: undefined })
    expect(screen.getByLabelText('Move in X: Each next copy adds')).toHaveValue('20')
    const copies = within(screen.getByTestId('graph-series-copies-n-x')).getAllByRole('row').map((r) => r.textContent)
    // The first few, and the last one.
    expect(copies).toEqual(['Copy 10', 'Copy 220', 'Copy 340', 'Copy 460', 'Copy 6100'])
  })

  it('writes the formula of i for the author', () => {
    const { written } = show({ ...X, start: { expr: '20 * i' } })
    type('Move in X: Each next copy adds', '15')
    expect(written()).toEqual({ expr: '15 * i' })
    type('Move in X: First copy', '5')
    expect(checkExpression(written().expr, {}, {}, [], { i: 3 }).value).toBe(50)
  })

  it('explains i where a formula is written, and shows it beside each copy', () => {
    show({ ...X, start: { expr: 'i > 2 ? 100 : 20 * i' } })
    expect(screen.getByText(/“i” is the number of the copy, counted from 0/)).toBeInTheDocument()
    const rows = within(screen.getByTestId('graph-series-copies-n-x')).getAllByRole('row').map((r) => r.textContent)
    expect(rows[3]).toBe('Copy 4i = 3100')
  })

  it('goes between the same for every copy, a step and a formula without losing the value', () => {
    const { written } = show({ ...X, start: 7 })
    const mode = screen.getByLabelText(/How .*Move in X|Move in X/i, { selector: 'select' })
    expect([...mode.options].map((o) => o.textContent)).toContain('The same for every copy')
    fireEvent.change(mode, { target: { value: 'steps' } })
    expect(written()).toEqual({ expr: '7 + 10 * i' })
    fireEvent.change(mode, { target: { value: 'expr' } })
    expect(screen.getByTestId('graph-expr-n-x')).toHaveValue('7 + 10 * i')
    fireEvent.change(mode, { target: { value: 'literal' } })
    expect(written()).toBe(7)
  })
})

describe('an outline of lines and arcs', () => {
  const start = [{ to: [20, 0] }, { via: [25, 5], to: [20, 10] }, { to: [0, 10] }, { to: [0, 0] }]
  const PATH = { type: 'profile_path', name: 'segments', start }

  it('is a drawing with a row for each piece, never JSON', () => {
    show(PATH)
    expect(screen.getByRole('img', { name: 'The outline, with its points numbered' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(screen.queryByText(/JSON/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Piece 2: line or arc')).toHaveValue('arc')
    expect(screen.getByLabelText('piece 2 passes through X')).toHaveValue('25')
  })

  it('turns a line into an arc that can be drawn, and back', () => {
    const { written } = show(PATH)
    fireEvent.change(screen.getByLabelText('Piece 1: line or arc'), { target: { value: 'arc' } })
    expect(written()[0]).toEqual({ via: [10, -5], to: [20, 0] })
    fireEvent.change(screen.getByLabelText('Piece 1: line or arc'), { target: { value: 'line' } })
    expect(written()).toEqual(start)
  })

  it('moves, adds and removes pieces, and takes a formula for any number', () => {
    const { written } = show(PATH)
    type('piece 3 end Y', 'size')
    expect(written()[2]).toEqual({ to: [0, { expr: 'size' }] })
    fireEvent.click(screen.getByRole('button', { name: 'Add a piece after piece 3' }))
    expect(written()[3]).toEqual({ to: [0, 6] })
    fireEvent.click(screen.getByRole('button', { name: 'Remove piece 4' }))
    expect(written()).toHaveLength(4)
  })

  it('says so instead of drawing while a number has no value', () => {
    show({ ...PATH, start: [{ to: [{ expr: 'nothing_here' }, 0] }, { to: [5, 5] }] })
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
    expect(screen.getByText(/No drawing yet/)).toBeInTheDocument()
  })
})

describe('a limit on the settings', () => {
  const LIMIT = { type: 'require', name: 'when' }

  it('reads as lines, and says whether the standard settings keep it', () => {
    show({ ...LIMIT, start: { expr: 'size >= 11 && fit == 1' } })
    expect(screen.getByText('Allowed when')).toBeInTheDocument()
    expect(screen.getByLabelText('Line 1: what to compare').selectedOptions[0]).toHaveTextContent('Size')
    expect(screen.getByLabelText('Line 1: how').selectedOptions[0]).toHaveTextContent('is at least')
    // A named option by its name, not by the number it stands for.
    expect(screen.getByLabelText('Line 2: value').selectedOptions[0]).toHaveTextContent('Snug')
    expect(screen.getByText('With the standard settings: yes')).toBeInTheDocument()
  })

  it('is changed without writing a formula', () => {
    const { written } = show({ ...LIMIT, start: { expr: 'size >= 11' } })
    type('Line 1: value', '14')
    expect(written()).toEqual({ expr: 'size >= 14' })
    expect(screen.getByText('With the standard settings: no')).toBeInTheDocument()
    type('Line 1: how', '<')
    expect(written()).toEqual({ expr: 'size < 14' })
    type('Line 1: what to compare', 'lid')
    expect(written()).toEqual({ expr: 'lid' })
    fireEvent.click(screen.getByRole('button', { name: 'Add another line' }))
    expect(written()).toEqual({ expr: 'lid && size >= 12' })
    fireEvent.click(screen.getByRole('button', { name: 'Remove line 1' }))
    expect(written()).toEqual({ expr: 'size >= 12' })
  })

  it('becomes a formula when it says more than lines can, and lines again when it can', () => {
    show({ ...LIMIT, start: { expr: 'size > 3 || lid' } })
    expect(screen.getByTestId('graph-expr-n-when')).toHaveValue('size > 3 || lid')
    expect(screen.queryByRole('button', { name: 'Choose it from lists' })).not.toBeInTheDocument()
    fireEvent.change(screen.getByTestId('graph-expr-n-when'), { target: { value: 'size > 3' } })
    fireEvent.click(screen.getByRole('button', { name: 'Choose it from lists' }))
    expect(screen.getByLabelText('Line 1: how')).toHaveValue('>')
  })
})

describe('writing a formula', () => {
  it('offers the settings and functions, and puts the chosen one where the cursor is', () => {
    const { written } = show({ type: 'box', name: 'w', start: { expr: 'size' } })
    const field = screen.getByTestId('graph-expr-n-w')
    field.setSelectionRange(0, 4)
    fireEvent.click(screen.getByRole('button', { name: 'sqrt: square root' }))
    expect(written()).toEqual({ expr: 'sqrt()' })
    field.setSelectionRange(5, 5)
    fireEvent.click(screen.getByTitle('Size'))
    expect(written()).toEqual({ expr: 'sqrt(size)' })
    expect(screen.getByText(/^= 3\.46/)).toBeInTheDocument()
  })

  it('says in plain words what is wrong', () => {
    show({ type: 'box', name: 'w', start: { expr: 'hypot(size)' } })
    expect(screen.getByText('Hypot takes two values, and here it has 1')).toBeInTheDocument()
  })
})

describe('which edges and faces', () => {
  it('says a selector in words, and an engine selector too', () => {
    const { written } = show({ type: 'fillet', name: 'edges', start: '|Y and <X' })
    expect(screen.getByText('edges along Y and at the low end of X')).toBeInTheDocument()
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: '>Z' } })
    expect(written()).toBe('>Z')
  })

  it('names faces by where they look', () => {
    show({ type: 'fillet', name: 'faces', start: '|Z' })
    expect(screen.getByText('faces facing along Z')).toBeInTheDocument()
  })
})

describe('the corners and faces of a solid', () => {
  const tetrahedron = [[0, 0, 0], [10, 0, 0], [0, 10, 0], [0, 0, 10]]
  const faces = [[0, 2, 1], [0, 1, 3], [1, 2, 3], [2, 0, 3]]

  it('adds and removes corners only at the end so existing face numbers stay stable', () => {
    const { written } = show({ type: 'polyhedron', name: 'points', start: tetrahedron })
    expect(screen.queryByRole('button', { name: /Remove corner/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Add corner' }))
    type('corner 5 Y', 'size / 2')
    expect(written()).toEqual([...tetrahedron, [0, { expr: 'size / 2' }, 0]])
    fireEvent.click(screen.getByRole('button', { name: 'Remove corner 5' }))
    expect(written()).toEqual(tetrahedron)
  })

  it('shows one-based corner numbers and stores zero-based face indices', () => {
    const { written } = show({ type: 'polyhedron', name: 'faces', start: faces })
    const label = 'Corners of face 1'
    const field = screen.getByLabelText(label)
    expect(field).toHaveValue('1, 3, 2')
    type(label, '3; 2; 1; ')
    fireEvent.blur(field)
    expect(written()).toEqual([[2, 1, 0], ...faces.slice(1)])
    expect(field).toHaveValue('3, 2, 1')
    fireEvent.click(screen.getByRole('button', { name: 'Add face' }))
    expect(written().at(-1)).toEqual([0, 1, 2])
  })

  it.each(['0,2,3', 'one,2,3', '1,2,9007199254740993'])('never writes malformed corner numbers (%s)', text => {
    const { spy } = show({ type: 'polyhedron', name: 'faces', start: faces })
    const field = screen.getByLabelText('Corners of face 1')
    fireEvent.change(field, { target: { value: text } })
    expect(field).toHaveAttribute('aria-invalid', 'true')
    fireEvent.blur(field)
    expect(spy).not.toHaveBeenCalled()
    expect(field).toHaveValue('1, 3, 2')
  })
})

describe('sampled profiles and skins', () => {
  it('shows independent around-ring and ring-to-ring values for a skin formula', () => {
    show({ type: 'skin', name: 'x', start: { expr: '2 * i + 10 * j' }, counts: { i: 5, j: 3 } })
    const rows = within(screen.getByTestId('graph-grid-n-x')).getAllByRole('row')
    expect(rows[2]).toHaveTextContent('i = 4, j = 0')
    expect(rows[2].querySelector('td')).toHaveTextContent('8')
    expect(rows.at(-1)).toHaveTextContent('i = 0, j = 2')
    expect(rows.at(-1).querySelector('td')).toHaveTextContent('20')
  })

  it('draws a sampled profile only when the coordinates agree', () => {
    const node = { type: 'profile_series', id: 'outline' }
    const params = { count: 3, x: [0, 10, 5], y: [0, 0, 5] }
    const valueOf = (_, name) => params[name]
    const { rerender } = render(<RuleOutline node={node} valueOf={valueOf} />)
    expect(screen.getByRole('img', { name: en['graph.rule_drawing'] })).toBeInTheDocument()
    params.y = [0, 0]
    rerender(<RuleOutline node={node} valueOf={valueOf} />)
    expect(screen.queryByRole('img')).toBeNull()
  })
})
