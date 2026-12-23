"use client";
import {
  CircleCheck,
  Info,
  LoaderCircle,
  OctagonX,
  TriangleAlert,
} from "lucide-react"
import { useTheme } from "next-themes"
import { Toaster as Sonner } from "sonner"

// Sonner ships its own palette for `richColors`, and its light "info" text is
// 4.35:1 on its own tint. These are the Studio's tokens instead.
const surface = { bg: "hsl(var(--card))", border: "hsl(var(--border))" }
const TOAST_COLORS = Object.fromEntries(
  Object.entries({
    normal: "--foreground",
    info: "--foreground",
    success: "--success-readable",
    warning: "--warning-readable",
    error: "--destructive-readable",
  }).flatMap(([type, token]) => [
    [`--${type}-bg`, surface.bg],
    [`--${type}-border`, surface.border],
    [`--${type}-text`, `hsl(var(${token}))`],
  ])
)

const Toaster = ({
  ...props
}) => {
  const { theme = "system" } = useTheme()

  return (
    <Sonner
      theme={theme}
      className="toaster group"
      style={TOAST_COLORS}
      icons={{
        success: <CircleCheck className="h-4 w-4" />,
        info: <Info className="h-4 w-4" />,
        warning: <TriangleAlert className="h-4 w-4" />,
        error: <OctagonX className="h-4 w-4" />,
        loading: <LoaderCircle className="h-4 w-4 animate-spin" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "group toast group-[.toaster]:bg-background group-[.toaster]:text-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg",
          description: "group-[.toast]:text-muted-foreground",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
        },
      }}
      {...props} />
  );
}

export { Toaster }
