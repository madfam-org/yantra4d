import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render } from '@testing-library/react'
import StudioNotices from './StudioNotices'
import { Toaster } from '@/components/ui/sonner'

vi.mock('@/components/ui/sonner', () => ({ Toaster: vi.fn(() => null) }))

const placed = (props) => {
  render(<StudioNotices isPhone={false} isDesktop={false} sheetOpen={false} {...props} />)
  return Toaster.mock.lastCall[0]
}

describe('StudioNotices', () => {
  beforeEach(() => Toaster.mockClear())

  it('stands in the bottom right corner on a desktop, whatever is open', () => {
    expect(placed({ isDesktop: true })).toEqual({ richColors: true, position: 'bottom-right' })
    expect(placed({ isDesktop: true, sheetOpen: true })).toEqual({ richColors: true, position: 'bottom-right' })
  })

  it('stands low on a phone, above the console strip (45 px) and the chat\'s message box (61 px)', () => {
    const { position, offset, mobileOffset } = placed({ isPhone: true })
    expect(position).toBe('bottom-center')
    // sonner reads `mobileOffset` up to 600 px and `offset` above it
    expect(mobileOffset).toEqual(offset)
    expect(Number(offset.bottom.match(/\d+/)[0])).toBeGreaterThan(61)
  })

  it('stands as high on a tablet', () => {
    const { position, offset } = placed({})
    expect(position).toBe('bottom-right')
    expect(Number(offset.bottom.match(/\d+/)[0])).toBeGreaterThan(61)
  })

  it.each([true, false])('moves up while a sheet is open, left of its close button (phone: %s)', (isPhone) => {
    const { position, className } = placed({ isPhone, sheetOpen: true })
    expect(position).toBe('top-center')
    expect(className).toContain('max-w-[calc(100vw-68px)]')
    expect(className).toMatch(/^toaster group /)
  })
})
