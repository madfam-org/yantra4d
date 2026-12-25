import { Toaster } from '@/components/ui/sonner'

// Clear of what lines the bottom of a phone or tablet: the console strip (45 px)
// or, with the AI chat open, its message box (61 px), and the phone's own safe area.
const ABOVE_BOTTOM_STRIP = 'calc(68px + env(safe-area-inset-bottom, 0px))'
// A sheet's close button is 44 px wide in the top right corner; this keeps the notice left of it.
// `toaster group` are the classes the Toaster has by default, which its styles need.
const CLEAR_OF_CLOSE_BUTTON = 'toaster group [&_[data-sonner-toast]]:max-w-[calc(100vw-68px)]'

interface StudioNoticesProps {
  isPhone: boolean
  isDesktop: boolean
  /** The settings or the code editor covers the lower part of the screen, as a sheet. */
  sheetOpen: boolean
}

/**
 * Where the Studio's notices stand, so that they cover nothing a visitor has to
 * tap. On a phone the header and the mode tabs fill the top, so a notice stands
 * low, over the 3D view or the chat. An open sheet has its own buttons down
 * there, such as Generate, and dims the top: the notice moves up.
 */
export default function StudioNotices({ isPhone, isDesktop, sheetOpen }: StudioNoticesProps) {
  if (isDesktop) return <Toaster richColors position="bottom-right" />
  if (sheetOpen) {
    return (
      <Toaster
        richColors
        position="top-center"
        offset={8}
        mobileOffset={8}
        className={CLEAR_OF_CLOSE_BUTTON}
      />
    )
  }
  return (
    <Toaster
      richColors
      position={isPhone ? 'bottom-center' : 'bottom-right'}
      offset={{ bottom: ABOVE_BOTTOM_STRIP }}
      mobileOffset={{ bottom: ABOVE_BOTTOM_STRIP }}
    />
  )
}
