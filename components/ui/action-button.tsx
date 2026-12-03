"use client"

import * as React from "react"

import PixelSoftPillButton from "@/components/ui/pixel-soft-pill-button"
import { SoftPillButton } from "@/components/ui/soft-pill-button"
import { cn } from "@/lib/utils"

type Size = "lg" | "md" | "sm"

const sizes: Record<Size, { content: string; radius: string }> = {
  lg: { content: "h-11 px-4 text-[13px]/[18px]", radius: "rounded-xl" },
  md: { content: "h-9 px-3.5 text-[12px]/[16px]", radius: "rounded-xl" },
  sm: { content: "h-8 px-3 text-[11px]", radius: "rounded-lg" },
}

export type ActionButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  /** "primary" is the solid main action; "secondary" the soft button beside it. */
  tone?: "primary" | "secondary"
  size?: Size
  contentClassName?: string
}

/**
 * The pill buttons first used in the business tools, for every action in the app: a solid pill for the
 * main action on a screen and a soft pill for the actions around it. `className` is for layout only.
 */
export const ActionButton = React.forwardRef<HTMLButtonElement, ActionButtonProps>(
  ({ tone = "primary", size = "lg", className, contentClassName, children, type = "button", ...props }, ref) => {
    const outer = cn(tone === "primary" ? "font-semibold" : "font-medium", "disabled:pointer-events-none disabled:opacity-40", className)
    const content = cn("flex items-center justify-center gap-2 whitespace-nowrap", sizes[size].content, contentClassName)
    // A main action that is waiting for input stays a quiet outlined button, not a greyed-out solid slab.
    if (tone === "primary" && props.disabled) {
      return (
        <button ref={ref} type={type} className={cn("block cursor-not-allowed border border-border bg-muted/40 font-semibold text-muted-foreground", sizes[size].radius, className)} {...props}>
          <span className={content}>{children}</span>
        </button>
      )
    }
    return tone === "primary"
      ? <SoftPillButton ref={ref} type={type} variant="primary" roundedClassName={sizes[size].radius} className={outer} contentClassName={content} {...props}>{children}</SoftPillButton>
      : <PixelSoftPillButton ref={ref} type={type} roundedClassName={sizes[size].radius} className={outer} contentClassName={content} {...props}>{children}</PixelSoftPillButton>
  },
)
ActionButton.displayName = "ActionButton"

/** The pill look for a label inside something already clickable, such as "Choose PDF" in a drop zone. */
export function ActionLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <SoftPillButton as="span" variant="primary" roundedClassName="rounded-full" className={cn("font-semibold", className)} contentClassName="flex h-9 items-center px-4 text-[12px]/[16px]">
      {children}
    </SoftPillButton>
  )
}
