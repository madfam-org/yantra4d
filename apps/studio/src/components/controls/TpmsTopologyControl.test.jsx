import { describe, it, expect, vi } from 'vitest'
import { screen, fireEvent } from '@testing-library/react'
import { renderWithProviders as render } from '../../test/render-with-providers'
import TpmsTopologyControl from './TpmsTopologyControl'

const defaultProps = {
  param: { id: 'tpms_type' },
  value: 0,
  onChange: vi.fn(),
  getLabel: () => 'TPMS Topology',
  language: 'en',
}

describe('TpmsTopologyControl', () => {
  it('renders label from getLabel', () => {
    render(<TpmsTopologyControl {...defaultProps} />)
    expect(screen.getByText('TPMS Topology')).toBeInTheDocument()
  })

  it('renders all three TPMS options', () => {
    render(<TpmsTopologyControl {...defaultProps} />)
    expect(screen.getByText('Gyroid')).toBeInTheDocument()
    expect(screen.getByText('Diamond')).toBeInTheDocument()
    expect(screen.getByText('Schwarz P')).toBeInTheDocument()
  })

  it('describes the chosen option', () => {
    render(<TpmsTopologyControl {...defaultProps} value={1} />)
    expect(screen.getByText('High-stiffness network')).toBeInTheDocument()
    expect(screen.queryByText('Labyrinthine lattice')).not.toBeInTheDocument()
  })

  it('speaks the language of the Studio', () => {
    render(<TpmsTopologyControl {...defaultProps} />, { language: 'es' })
    expect(screen.getByRole('button', { name: 'Diamante' })).toBeInTheDocument()
    expect(screen.getByText('Retícula laberíntica')).toBeInTheDocument()
  })

  it('names the group after the label, without the codes a slider needs', () => {
    render(<TpmsTopologyControl {...defaultProps} getLabel={() => 'Topology: 0=Gyroid, 1=Diamond, 2=Schwarz P'} />)
    expect(screen.getByRole('group', { name: 'Topology' })).toBeInTheDocument()
  })

  it('marks the active option with aria-pressed=true', () => {
    render(<TpmsTopologyControl {...defaultProps} value={0} />)
    expect(screen.getByText('Gyroid').closest('button')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Diamond').closest('button')).toHaveAttribute('aria-pressed', 'false')
  })

  it('applies primary styling to selected option', () => {
    render(<TpmsTopologyControl {...defaultProps} value={1} />)
    const diamondBtn = screen.getByText('Diamond').closest('button')
    expect(diamondBtn.className).toContain('bg-primary')
    const gyroidBtn = screen.getByText('Gyroid').closest('button')
    expect(gyroidBtn.className).toContain('bg-background')
  })

  it('calls onChange with param id and value array when option clicked', () => {
    const onChange = vi.fn()
    render(<TpmsTopologyControl {...defaultProps} onChange={onChange} />)
    fireEvent.click(screen.getByText('Diamond'))
    expect(onChange).toHaveBeenCalledWith('tpms_type', [1])
  })

  it('calls onChange with Schwarz P value when clicked', () => {
    const onChange = vi.fn()
    render(<TpmsTopologyControl {...defaultProps} onChange={onChange} />)
    fireEvent.click(screen.getByText('Schwarz P'))
    expect(onChange).toHaveBeenCalledWith('tpms_type', [2])
  })

  it('passes param and language to getLabel', () => {
    const getLabel = vi.fn(() => 'Custom Label')
    render(<TpmsTopologyControl {...defaultProps} getLabel={getLabel} language="es" />)
    expect(getLabel).toHaveBeenCalledWith(defaultProps.param, 'label', 'es')
    expect(screen.getByText('Custom Label')).toBeInTheDocument()
  })
})
