"use client";
import React from "react";
import { cn } from "@/lib/utils";

/** "feature" is primary in light mode, but a raised dark surface in dark mode so it never glows white. */
export type SoftPillVariant = "secondary" | "primary" | "feature";

export interface SoftPillButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: SoftPillVariant;
  as?: React.ElementType;
  href?: string;
  target?: string;
  rel?: string;
  roundedClassName?: string;
  contentClassName?: string;
}

const SoftPillButton = React.forwardRef<HTMLButtonElement, SoftPillButtonProps>(
  (
    {
      className,
      children,
      variant = "secondary",
      as: Comp = "button",
      roundedClassName,
      contentClassName,
      ...props
    },
    ref
  ) => {
    const isFeature = variant === "feature";
    const isPrimary = variant === "primary" || isFeature;
    const radius = roundedClassName || "rounded-2xl";

    return (
      <Comp
        ref={ref}
        className={cn(
          "group relative block tracking-tight transition-[transform,box-shadow] duration-150 ease-out active:scale-[0.99] active:duration-75",
          radius,
          isFeature
            ? "text-neutral-50"
            : isPrimary
            ? "text-neutral-50 dark:text-neutral-950"
            : "text-neutral-900 dark:text-neutral-200",
          className
        )}
        {...props}
      >
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-0 overflow-hidden transition-[background-color,border-color,box-shadow] duration-150 ease-out",
            radius,
            isFeature
              ? "border border-neutral-800 bg-gradient-to-b from-neutral-900 via-neutral-900 to-neutral-950 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.18),inset_0_1px_1px_rgba(255,255,255,0.1)] dark:border-white/[0.14] dark:from-neutral-800 dark:via-neutral-800 dark:to-neutral-900 dark:shadow-[0_2px_12px_rgba(0,0,0,0.35),inset_0_1px_rgba(255,255,255,0.08)] dark:hover:border-white/[0.22]"
              : isPrimary
              ? "border border-neutral-800 bg-gradient-to-b from-neutral-900 via-neutral-900 to-neutral-950 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.18),inset_0_1px_1px_rgba(255,255,255,0.1)] dark:border-neutral-300 dark:bg-gradient-to-b dark:from-white dark:via-neutral-50 dark:to-neutral-200 dark:shadow-[0_1px_0_rgba(255,255,255,1)_inset,0_-1px_0_rgba(0,0,0,0.14)_inset,0_4px_10px_rgba(0,0,0,0.42)] dark:hover:border-neutral-200 dark:hover:from-white dark:hover:via-white dark:hover:to-neutral-100 dark:hover:shadow-[0_1px_0_rgba(255,255,255,1)_inset,0_-1px_0_rgba(0,0,0,0.1)_inset,0_6px_14px_rgba(0,0,0,0.48)]"
              : "border border-black/[0.08] bg-white/95 shadow-[0_1px_3px_rgba(0,0,0,0.04),0_4px_16px_rgba(0,0,0,0.03)] backdrop-blur-md hover:border-black/[0.14] hover:bg-white hover:shadow-[0_4px_20px_rgba(0,0,0,0.08)] dark:border-white/[0.12] dark:bg-neutral-900/95 dark:shadow-[0_2px_12px_rgba(0,0,0,0.35),inset_0_1px_rgba(255,255,255,0.05)] dark:hover:border-white/[0.2] dark:hover:bg-neutral-800/95 dark:hover:shadow-[0_6px_24px_rgba(0,0,0,0.48)]"
          )}
        >
          {/* Subtle top hairline highlight */}
          <span
            className={cn(
              "absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent pointer-events-none",
              isFeature
                ? "via-white/20"
                : isPrimary
                ? "via-white/20 dark:via-white/80"
                : "via-black/[0.06] dark:via-white/[0.12]"
            )}
          />

          {/* Gentle ambient light wash */}
          <span
            className={cn(
              "absolute inset-0 pointer-events-none transition-opacity duration-150",
              isFeature
                ? "bg-gradient-to-b from-white/[0.08] to-transparent dark:from-white/[0.04]"
                : isPrimary
                ? "bg-gradient-to-b from-white/[0.08] to-transparent dark:from-black/[0.02]"
                : "bg-gradient-to-b from-black/[0.01] to-transparent dark:from-white/[0.03] group-hover:opacity-100 opacity-60"
            )}
          />

          {/* Masked highlight border for primary */}
          {isPrimary && (
            <span
              aria-hidden="true"
              className={cn("absolute inset-0 p-px pointer-events-none", radius)}
              style={{
                background:
                  "linear-gradient(180deg, rgba(255, 255, 255, 0.25) 0%, rgba(255, 255, 255, 0.05) 40%, transparent 100%)",
                WebkitMask:
                  "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
                WebkitMaskComposite: "xor",
                maskComposite: "exclude",
              }}
            />
          )}
        </span>
        <span className={cn("relative z-10 block", contentClassName)}>{children}</span>
      </Comp>
    );
  }
);

SoftPillButton.displayName = "SoftPillButton";

export default SoftPillButton;
export { SoftPillButton };
