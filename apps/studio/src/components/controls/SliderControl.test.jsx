import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import SliderControl from './SliderControl'

const baseParam = {
  id: 'width',
  label: { en: 'Width', es: 'Ancho' },
  tooltip: { en: 'Width tooltip' },
  description: { en: 'Width desc' },
  min: 1,
  max: 10,
  step: 1,
  default: 5,
}

const defaultProps = {
  param: baseParam,
  value: 5,
  onSliderChange: vi.fn(),
  getLabel: (p, field, lang) => {
    if (typeof p[field] === 'object') return p[field][lang] || p[field].en
    return p[field] || ''
  },
  language: 'en',
  t: (key) => {
    const map = { 'ctrl.click_to_edit': 'Click to edit' }
    return map[key] || key
  },
}

function renderSlider(overrides = {}) {
  const props = { ...defaultProps, ...overrides }
  return render(<SliderControl {...props} />)
}

describe('SliderControl', () => {
  it('renders label and value display', () => {
    renderSlider()
    expect(screen.getByText('Width')).toBeInTheDocument()
    expect(screen.getByText('5')).toBeInTheDocument()
  })

  it('renders default star indicator', () => {
    renderSlider()
    expect(screen.getByTestId('default-star-width')).toBeInTheDocument()
  })

  it('renders description when param has description', () => {
    renderSlider()
    expect(screen.getByText('Width desc')).toBeInTheDocument()
  })

  it('does not render description when param lacks it', () => {
    renderSlider({ param: { ...baseParam, description: undefined } })
    expect(screen.queryByText('Width desc')).not.toBeInTheDocument()
  })

  describe('without a step in the manifest', () => {
    const { step: _step, ...param } = baseParam

    it('shows the value, the slider and a mark per whole number', () => {
      const { container } = renderSlider({ param })
      expect(screen.getByText('5')).toBeInTheDocument()
      expect(screen.getByRole('slider')).toHaveAttribute('aria-valuenow', '5')
      // 1 to 10, less the default, which has the star.
      expect(container.querySelectorAll('.w-px')).toHaveLength(9)
    })

    it('moves by one with the arrow keys', () => {
      const onSliderChange = vi.fn()
      renderSlider({ param, onSliderChange })
      fireEvent.keyDown(screen.getByRole('slider'), { key: 'ArrowRight' })
      expect(onSliderChange).toHaveBeenCalledWith('width', [6], false)
    })

    it('rounds a typed value to a whole number', () => {
      const onSliderChange = vi.fn()
      renderSlider({ param, onSliderChange })
      fireEvent.click(screen.getByRole('button', { name: /Width: 5/ }))
      const input = screen.getByRole('spinbutton')
      fireEvent.change(input, { target: { value: '7.4' } })
      fireEvent.blur(input)
      expect(onSliderChange).toHaveBeenCalledWith('width', [7])
    })
  })

  it('value display has correct aria attributes', () => {
    renderSlider()
    const valueBtn = screen.getByRole('button', { name: /Width: 5/ })
    expect(valueBtn).toHaveAttribute('tabIndex', '0')
  })

  it('clicking value enters edit mode with input', () => {
    renderSlider()
    fireEvent.click(screen.getByText('5'))
    const input = screen.getByRole('spinbutton')
    expect(input).toBeInTheDocument()
    expect(input).toHaveValue(5)
  })

  it('Enter key in edit mode commits clamped value', () => {
    const onSliderChange = vi.fn()
    renderSlider({ onSliderChange })
    // Enter edit mode
    fireEvent.click(screen.getByText('5'))
    const input = screen.getByRole('spinbutton')
    // Type value exceeding max
    fireEvent.change(input, { target: { value: '15' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    // Should clamp to max=10
    expect(onSliderChange).toHaveBeenCalledWith('width', [10])
  })

  it('Escape key cancels edit without calling onChange', () => {
    const onSliderChange = vi.fn()
    renderSlider({ onSliderChange })
    fireEvent.click(screen.getByText('5'))
    const input = screen.getByRole('spinbutton')
    fireEvent.change(input, { target: { value: '8' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(onSliderChange).not.toHaveBeenCalled()
    // Should exit edit mode - value display returns
    expect(screen.getByText('5')).toBeInTheDocument()
  })

  it('blur commits the edit value', () => {
    const onSliderChange = vi.fn()
    renderSlider({ onSliderChange })
    fireEvent.click(screen.getByText('5'))
    const input = screen.getByRole('spinbutton')
    fireEvent.change(input, { target: { value: '3' } })
    fireEvent.blur(input)
    expect(onSliderChange).toHaveBeenCalledWith('width', [3])
  })

  it('clamps value below min', () => {
    const onSliderChange = vi.fn()
    renderSlider({ onSliderChange })
    fireEvent.click(screen.getByText('5'))
    const input = screen.getByRole('spinbutton')
    fireEvent.change(input, { target: { value: '0' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSliderChange).toHaveBeenCalledWith('width', [1])
  })

  it('snaps to step for fractional params', () => {
    const onSliderChange = vi.fn()
    const fractionalParam = { ...baseParam, min: 0, max: 10, step: 0.5, default: 2 }
    renderSlider({ param: fractionalParam, value: 2, onSliderChange })
    fireEvent.click(screen.getByText('2'))
    const input = screen.getByRole('spinbutton')
    fireEvent.change(input, { target: { value: '3.3' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    // 3.3 rounded to nearest 0.5 = 3.5
    expect(onSliderChange).toHaveBeenCalledWith('width', [3.5])
  })

  it('NaN input does not call onChange', () => {
    const onSliderChange = vi.fn()
    renderSlider({ onSliderChange })
    fireEvent.click(screen.getByText('5'))
    const input = screen.getByRole('spinbutton')
    fireEvent.change(input, { target: { value: 'abc' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onSliderChange).not.toHaveBeenCalled()
  })

  it('disabled param has opacity-50 class', () => {
    const { container } = renderSlider({ param: { ...baseParam, disabled: true } })
    expect(container.firstChild).toHaveClass('opacity-50')
    expect(container.firstChild).toHaveClass('pointer-events-none')
  })

  it('does not render tick marks when step count exceeds 30', () => {
    const manySteps = { ...baseParam, min: 0, max: 100, step: 1 }
    const { container } = renderSlider({ param: manySteps, value: 50 })
    // 101 steps > 30 threshold, so no tick marks (only the star)
    const tickArea = container.querySelector('[aria-hidden="true"]')
    // Only the star should be present, no tick divs
    const ticks = tickArea.querySelectorAll('.w-px')
    expect(ticks.length).toBe(0)
  })

  it('renders tick marks when step count is within 30', () => {
    const fewSteps = { ...baseParam, min: 1, max: 5, step: 1 }
    const { container } = renderSlider({ param: fewSteps, value: 3 })
    const tickArea = container.querySelector('[aria-hidden="true"]')
    const ticks = tickArea.querySelectorAll('.w-px')
    // 5 steps total (1,2,3,4,5), minus the default tick (5) = 4 tick marks
    expect(ticks.length).toBeGreaterThan(0)
  })

  it('keyboard Enter/Space on value display enters edit mode', () => {
    renderSlider()
    const valueBtn = screen.getByRole('button', { name: /Width: 5/ })
    fireEvent.keyDown(valueBtn, { key: 'Enter' })
    expect(screen.getByRole('spinbutton')).toBeInTheDocument()
  })

  it('uses star override when param.star is set', () => {
    const paramWithStar = { ...baseParam, star: 3 }
    renderSlider({ param: paramWithStar })
    // Star should still render
    expect(screen.getByTestId('default-star-width')).toBeInTheDocument()
  })

  it('falls back to param.default when value is undefined', () => {
    renderSlider({ value: undefined })
    // Should display param.default (5) instead of crashing or showing 100
    expect(screen.getByText('5')).toBeInTheDocument()
  })

  it('falls back to param.default when value is null', () => {
    renderSlider({ value: null })
    expect(screen.getByText('5')).toBeInTheDocument()
  })

  // --- Unit conversion tests ---
  describe('unit conversion (mm/in)', () => {
    const mmParam = {
      id: 'wall_thickness',
      label: { en: 'Wall Thickness (mm)', es: 'Grosor de Pared (mm)' },
      tooltip: { en: 'Thickness tooltip' },
      min: 0.4,
      max: 10,
      step: 0.1,
      default: 2,
    }

    const unitlessParam = {
      id: 'quality',
      label: { en: 'Quality ($fn)', es: 'Calidad ($fn)' },
      tooltip: { en: 'Quality tooltip' },
      min: 10,
      max: 100,
      step: 1,
      default: 50,
    }

    const inchesUnitSystem = {
      unit: 'in',
      convert: (mm) => mm / 25.4,
    }

    const mmUnitSystem = {
      unit: 'mm',
      convert: (mm) => mm,
    }

    it('displays converted value for dimensional param in inches mode', () => {
      // 25.4mm should display as 1.00in
      renderSlider({ param: mmParam, value: 25.4, unitSystem: inchesUnitSystem })
      expect(screen.getByText('1')).toBeInTheDocument()
    })

    it('displays label with (in) instead of (mm) in inches mode', () => {
      renderSlider({ param: mmParam, value: 2, unitSystem: inchesUnitSystem })
      expect(screen.getByText('Wall Thickness (in)')).toBeInTheDocument()
      expect(screen.queryByText('Wall Thickness (mm)')).not.toBeInTheDocument()
    })

    it('does not convert non-dimensional param in inches mode', () => {
      renderSlider({ param: unitlessParam, value: 50, unitSystem: inchesUnitSystem })
      expect(screen.getByText('50')).toBeInTheDocument()
      expect(screen.getByText('Quality ($fn)')).toBeInTheDocument()
    })

    it('does not convert dimensional param when unit is mm', () => {
      renderSlider({ param: mmParam, value: 2, unitSystem: mmUnitSystem })
      expect(screen.getByText('2')).toBeInTheDocument()
      expect(screen.getByText('Wall Thickness (mm)')).toBeInTheDocument()
    })

    it('converts inches input back to mm on commit', () => {
      const onSliderChange = vi.fn()
      renderSlider({ param: mmParam, value: 25.4, unitSystem: inchesUnitSystem, onSliderChange })
      // Enter edit mode
      fireEvent.click(screen.getByText('1'))
      const input = screen.getByRole('spinbutton')
      // Type 0.5 inches
      fireEvent.change(input, { target: { value: '0.5' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      // 0.5in * 25.4 = 12.7mm, clamped to max=10, snapped to step=0.1 → 10
      expect(onSliderChange).toHaveBeenCalledWith('wall_thickness', [10])
    })

    it('converts and snaps inches input correctly within range', () => {
      const onSliderChange = vi.fn()
      renderSlider({ param: mmParam, value: 2.54, unitSystem: inchesUnitSystem, onSliderChange })
      // Enter edit mode — 2.54mm = 0.1in
      fireEvent.click(screen.getByText('0.1'))
      const input = screen.getByRole('spinbutton')
      // Type 0.2 inches = 5.08mm, snapped to 0.1 step → 5.1
      fireEvent.change(input, { target: { value: '0.2' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(onSliderChange).toHaveBeenCalledWith('wall_thickness', [5.1])
    })

    it('uses inch bounds and increments in the editor, keeping the native slider in mm', () => {
      const param = { ...mmParam, min: 50, max: 1525 }
      const onSliderChange = vi.fn()
      renderSlider({ param, value: 1219.2, unitSystem: inchesUnitSystem, onSliderChange })
      const thumb = screen.getByRole('slider')
      expect(thumb).toHaveAttribute('aria-labelledby', 'param-label-wall_thickness')
      expect(thumb).toHaveAccessibleName(/Wall Thickness \(in\).*48.*Wall Thickness \(mm\)/)
      fireEvent.keyDown(thumb, { key: 'ArrowRight' })
      expect(onSliderChange).toHaveBeenCalledWith(param.id, [1219.3], false)
      fireEvent.click(screen.getByText('48'))
      const input = screen.getByRole('spinbutton')
      expect(Number(input.min)).toBeCloseTo(50 / 25.4, 10)
      expect(Number(input.max)).toBeCloseTo(1525 / 25.4, 10)
      expect(input.step).toBe('any')
      fireEvent.change(input, { target: { value: '50' } })
      fireEvent.blur(input)
      expect(onSliderChange).toHaveBeenLastCalledWith(param.id, [1270])
    })

    it.each([
      [1219.3, 0.1, 50, 1525],
      [0.002, 0.002, 0, 20],
      [17, 1, 1, 50],
    ])('keeps the native %s mm step when opening and leaving an inch edit', (value, step, min, max) => {
      const onSliderChange = vi.fn()
      const param = { ...mmParam, min, max, step }
      renderSlider({ param, value, unitSystem: inchesUnitSystem, onSliderChange })
      const button = screen.getByRole('button')
      expect(Math.abs(Number(button.textContent) * 25.4 - value)).toBeLessThan(step / 2)
      fireEvent.keyDown(button, { key: 'Enter' })
      fireEvent.blur(screen.getByRole('spinbutton'))
      expect(onSliderChange).not.toHaveBeenCalled()
    })

    it('uses the manifest step precision when a computed bound contains floating point noise', () => {
      const param = { ...mmParam, min: 11.200000000000001, max: 16.8, step: 0.1 }
      const onSliderChange = vi.fn()
      renderSlider({ param, value: 14, unitSystem: inchesUnitSystem, onSliderChange })
      fireEvent.click(screen.getByText('0.551'))
      const input = screen.getByRole('spinbutton')
      fireEvent.keyDown(input, { key: 'ArrowDown' })
      expect(input).toHaveValue(0.547)
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(onSliderChange).toHaveBeenCalledWith(param.id, [13.9])
    })

    it.each([
      [60, 'ArrowUp', 61],
      [60, 'ArrowDown', 59],
      [120, 'ArrowDown', 119],
      [119, 'ArrowUp', 120],
      [59, 'ArrowDown', 57],
    ])('moves from %s to the next native tick with %s even on an offset grid', (value, key, expected) => {
      // Bird feeder uses odd ticks between 35 and 120 mm, starting at 60.
      const param = { ...mmParam, min: 35, max: 120, step: 2 }
      const onSliderChange = vi.fn()
      renderSlider({ param, value, unitSystem: inchesUnitSystem, onSliderChange })
      fireEvent.click(screen.getByRole('button'))
      const input = screen.getByRole('spinbutton')
      fireEvent.keyDown(input, { key })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(onSliderChange).toHaveBeenCalledWith(param.id, [expected])
    })

    it('distinguishes a fine-grained design default from its closest slider tick', () => {
      const param = { ...mmParam, min: 0, max: 86, step: 0.01 }
      const onSliderChange = vi.fn()
      renderSlider({ param, value: 53.8617, unitSystem: inchesUnitSystem, onSliderChange })
      fireEvent.click(screen.getByRole('button'))
      const input = screen.getByRole('spinbutton')
      fireEvent.keyDown(input, { key: 'ArrowDown' })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(onSliderChange).toHaveBeenCalledWith(param.id, [53.86])
    })

    it('advances one native tick near zero after subtracting a negative origin', () => {
      const param = { ...mmParam, min: -12, max: 0, step: 0.005 }
      const onSliderChange = vi.fn()
      renderSlider({ param, value: -0.004999999999999, unitSystem: inchesUnitSystem, onSliderChange })
      fireEvent.click(screen.getByRole('button'))
      const input = screen.getByRole('spinbutton')
      fireEvent.keyDown(input, { key: 'ArrowUp' })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(onSliderChange).toHaveBeenCalledWith(param.id, [0])
    })

    it('cancels an open edit on a unit change instead of reinterpreting it', () => {
      const props = { ...defaultProps, param: mmParam, value: 2, onSliderChange: vi.fn() }
      const { rerender } = renderSlider({ ...props, unitSystem: mmUnitSystem })
      fireEvent.click(screen.getByText('2'))
      fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '3' } })
      rerender(<SliderControl {...props} unitSystem={inchesUnitSystem} />)
      expect(screen.queryByRole('spinbutton')).toBeNull()
      rerender(<SliderControl {...props} unitSystem={mmUnitSystem} />)
      expect(screen.queryByRole('spinbutton')).toBeNull()
      expect(props.onSliderChange).not.toHaveBeenCalled()
    })

    it('snaps typed inches on the same minimum-based grid as the slider', () => {
      const onSliderChange = vi.fn()
      const param = { ...mmParam, min: 1, max: 11, step: 2 }
      renderSlider({ param, value: 3, unitSystem: inchesUnitSystem, onSliderChange })
      fireEvent.click(screen.getByRole('button'))
      const input = screen.getByRole('spinbutton')
      fireEvent.change(input, { target: { value: '0.2' } })
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(onSliderChange).toHaveBeenCalledWith(param.id, [5])
    })

    it('steps one native tick and accepts decimal inches without a browser step mismatch', () => {
      const param = { ...mmParam, min: 50, max: 1525 }
      const onSliderChange = vi.fn()
      renderSlider({ param, value: 1219.2, unitSystem: inchesUnitSystem, onSliderChange })
      fireEvent.click(screen.getByText('48'))
      const input = screen.getByRole('spinbutton')
      expect(input.checkValidity()).toBe(true)
      fireEvent.keyDown(input, { key: 'ArrowDown' })
      expect(input).toHaveValue(47.996)
      fireEvent.keyDown(input, { key: 'ArrowUp' })
      fireEvent.keyDown(input, { key: 'ArrowUp' })
      expect(input).toHaveValue(48.004)
      expect(onSliderChange).not.toHaveBeenCalled()
      fireEvent.keyDown(input, { key: 'Enter' })
      expect(onSliderChange).toHaveBeenCalledWith(param.id, [1219.3])
    })

    it('keeps the minimum valid even when displayed inches round below the bound', () => {
      const onSliderChange = vi.fn()
      const param = { ...mmParam, min: 20, max: 250, step: 0.05 }
      renderSlider({ param, value: 20, unitSystem: inchesUnitSystem, onSliderChange })
      fireEvent.click(screen.getByRole('button'))
      const input = screen.getByRole('spinbutton')
      fireEvent.keyDown(input, { key: 'ArrowDown' })
      expect(input.checkValidity()).toBe(true)
      fireEvent.blur(input)
      expect(onSliderChange).not.toHaveBeenCalled()
    })

    it('works without unitSystem prop (backward compat)', () => {
      renderSlider({ param: mmParam, value: 2 })
      expect(screen.getByText('2')).toBeInTheDocument()
      expect(screen.getByText('Wall Thickness (mm)')).toBeInTheDocument()
    })
  })
})
