import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import { PerspectiveCamera } from 'three'

// Mock R3F dependencies before import
const frames = []
vi.mock('@react-three/fiber', () => ({ useFrame: (callback) => { frames.push(callback) } }))
vi.mock('@react-three/drei', () => ({
  Text: ({ children, position, anchorX, anchorY, depthOffset, ...props }) => (
    <span data-testid="drei-text" data-at={position.join()} data-anchor={`${anchorX} ${anchorY}`} data-offset={depthOffset} {...props}>{children}</span>
  ),
  Line: ({ color, polygonOffset, polygonOffsetFactor, polygonOffsetUnits }) => (
    <div data-testid="drei-line" data-color={color} data-offset={polygonOffset ? Math.max(polygonOffsetFactor, polygonOffsetUnits) : 0} />
  ),
}))

import NumberedAxes from './NumberedAxes'

beforeEach(() => { frames.length = 0 })

describe('NumberedAxes', () => {
  it('renders three axis groups (X, Y, Z)', () => {
    const { container } = render(<NumberedAxes />)
    // Each axis has a label text: X, Y, Z
    const texts = container.querySelectorAll('[data-testid="drei-text"]')
    const labels = Array.from(texts).map(t => t.textContent)
    expect(labels).toContain('X')
    expect(labels).toContain('Y')
    expect(labels).toContain('Z')
  })

  it('renders tick marks at interval of 10 up to 100', () => {
    const { container } = render(<NumberedAxes />)
    const texts = container.querySelectorAll('[data-testid="drei-text"]')
    const values = Array.from(texts).map(t => t.textContent)
    // Each axis should have ticks: 10, 20, ..., 100 (10 ticks per axis)
    // Plus the label text (X, Y, Z) = 33 total
    expect(values).toContain('10')
    expect(values).toContain('50')
    expect(values).toContain('100')
  })

  it('renders lines for axes and tick marks', () => {
    const { container } = render(<NumberedAxes />)
    const lines = container.querySelectorAll('[data-testid="drei-line"]')
    // 3 axis lines + 10 ticks per axis * 3 axes = 33 lines
    expect(lines.length).toBe(33)
  })

  it('stands every number beside its axis, on the side the model never takes', () => {
    const { container } = render(<NumberedAxes />)
    const tens = Array.from(container.querySelectorAll('[data-testid="drei-text"]')).filter(text => text.textContent === '10')
    // Top and right are the edges a number hangs from: it runs on from there, away from the model.
    expect(tens.map(text => [text.dataset.at, text.dataset.anchor])).toEqual([
      ['10,-2,0', 'center top'], ['-2,10,0', 'right middle'], ['-2,0,10', 'right middle'],
    ])
  })

  it('draws every line, number and letter in front of the floor, which lies in the same plane', () => {
    const { container } = render(<NumberedAxes />)
    const offsets = Array.from(container.querySelectorAll('[data-offset]')).map(({ dataset }) => Number(dataset.offset))
    expect(offsets).toHaveLength(66)
    expect(Math.max(...offsets)).toBeLessThan(0)
  })

  it('uses default axis colors (red, green, blue)', () => {
    const { container } = render(<NumberedAxes />)
    const lines = container.querySelectorAll('[data-testid="drei-line"]')
    const colors = Array.from(lines).map(l => l.getAttribute('data-color'))
    expect(colors).toContain('#ef4444') // red for X
    expect(colors).toContain('#22c55e') // green for Y
    expect(colors).toContain('#3b82f6') // blue for Z
  })

  it('accepts custom axis colors', () => {
    const customColors = ['#000000', '#111111', '#222222']
    const { container } = render(<NumberedAxes axisColors={customColors} />)
    const lines = container.querySelectorAll('[data-testid="drei-line"]')
    const colors = Array.from(lines).map(l => l.getAttribute('data-color'))
    expect(colors).toContain('#000000')
    expect(colors).toContain('#111111')
    expect(colors).toContain('#222222')
    expect(colors).not.toContain('#ef4444')
  })

  it.each([
    ['the top', [0, 0, 200], ['X', 'Y']],
    ['a front view a little above the part', [0, -200, 30], ['X', 'Z']],
    ['a corner', [120, 120, 100], ['X', 'Y', 'Z']],
  ])('seen from %s, only axes that are not end-on keep their numbers', (_name, position, expected) => {
    const { container } = render(<NumberedAxes />)
    const camera = new PerspectiveCamera()
    camera.up.set(0, 0, 1)
    camera.position.set(...position)
    camera.lookAt(0, 0, 0)
    for (const frame of frames) frame({ camera })
    // In jsdom a <group> is an element, so what the scene would hide is a plain property on it.
    const shown = Array.from(container.querySelectorAll('[data-testid="drei-text"]'))
      .filter((text) => text.parentElement.visible)
    expect(shown.map((text) => text.textContent).filter((text) => /[XYZ]/.test(text))).toEqual(expected)
    expect(shown.filter((text) => text.textContent === '10')).toHaveLength(expected.length)
  })
})
