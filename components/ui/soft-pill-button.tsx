"use client";
import React from "react";
import { cn } from "@/lib/utils";

export type SoftPillVariant = "secondary" | "primary";

export interface SoftPillButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: SoftPillVariant;
  as?: React.ElementType;
  href?: any;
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
    const isPrimary = variant === "primary";
    const radius = roundedClassName || "rounded-2xl";

    return (
      <Comp
        ref={ref}
        className={cn(
          "group relative block tracking-tight transition-[transform,box-shadow] duration-150 ease-out active:scale-[0.99] active:duration-75",
          radius,
          isPrimary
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
            isPrimary
              ? "bg-gradient-to-b from-neutral-900 via-neutral-900 to-neutral-950 border border-neutral-800 shadow-[0_4px_20px_-4px_rgba(0,0,0,0.18),inset_0_1px_1px_rgba(255,255,255,0.1)] dark:bg-gradient-to-b dark:from-white dark:via-white dark:to-neutral-100 dark:border-white/20 dark:shadow-[0_8px_32px_rgba(0,0,0,0.35),inset_0_1px_1px_rgba(255,255,255,0.9)]"
              : "bg-white/80 hover:bg-white border border-black/[0.06] hover:border-black/[0.12] shadow-[0_1px_3px_rgba(0,0,0,0.03),0_4px_16px_rgba(0,0,0,0.02)] hover:shadow-[0_4px_20px_rgba(0,0,0,0.07)] backdrop-blur-md dark:bg-card/50 dark:hover:bg-neutral-900/80 dark:border-white/[0.07] dark:hover:border-white/[0.15] dark:shadow-[0_2px_12px_rgba(0,0,0,0.25)] dark:hover:shadow-[0_6px_24px_rgba(0,0,0,0.4)]"
          )}
        >
          {/* Subtle top hairline highlight */}
          <span
            className={cn(
              "absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent to-transparent pointer-events-none",
              isPrimary
                ? "via-white/20 dark:via-white/80"
                : "via-black/[0.06] dark:via-white/[0.12]"
            )}
          />

          {/* Gentle ambient light wash */}
          <span
            className={cn(
              "absolute inset-0 pointer-events-none transition-opacity duration-150",
              isPrimary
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
