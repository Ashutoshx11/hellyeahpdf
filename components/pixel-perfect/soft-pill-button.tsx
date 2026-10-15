"use client";
import React from "react";
import { cn } from "@/lib/utils";

export type SoftPillVariant = "secondary" | "primary";

interface SoftPillButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: SoftPillVariant;
  roundedClassName?: string;
  contentClassName?: string;
}

const SoftPillButton = React.forwardRef<HTMLButtonElement, SoftPillButtonProps>(
  ({ className, children, variant = "secondary", roundedClassName, contentClassName, ...props }, ref) => {
    const isPrimary = variant === "primary";
    const radius = roundedClassName || "rounded-full";

    return (
      <button
        ref={ref}
        className={cn(
          "group relative block text-center text-[13px] font-medium tracking-tight transition-[transform] duration-200 active:scale-[0.99] active:duration-[50ms]",
          "[backdrop-filter:blur(6px)]",
          radius,
          isPrimary ? "text-white/90" : "text-neutral-900 dark:text-neutral-300",
          className,
        )}
        {...props}
      >
        <span
          aria-hidden="true"
          className={cn(
            "absolute inset-0 overflow-hidden border transition-all duration-200 group-active:duration-[50ms]",
            radius,
            isPrimary
              ? "border-black/35 bg-black/55 shadow-[0_12px_24px_-8px_rgba(0,0,0,0.28),0_4px_8px_-2px_rgba(0,0,0,0.16),0_1px_2px_rgba(0,0,0,0.12)]"
              : "border-black/10 bg-white/90 shadow-[0_12px_24px_-8px_rgba(0,0,0,0.12),0_4px_8px_-2px_rgba(0,0,0,0.08),0_1px_2px_rgba(0,0,0,0.06)] dark:border-white/[0.08] dark:bg-neutral-900 dark:shadow-[0_1px_2px_rgba(0,0,0,0.45),inset_0_1px_rgba(255,255,255,0.035)]",
          )}
        >
          {!isPrimary && (
            <span
              className="absolute inset-0 bg-black/[0.06] transition duration-100 group-hover:bg-black/[0.03] group-active:bg-black/[0.07] group-active:duration-[50ms] dark:bg-transparent dark:group-hover:bg-white/[0.04] dark:group-active:bg-black/10"
            />
          )}
          <span
            className={cn(
              "absolute inset-0 transition duration-200 group-active:opacity-0 group-active:duration-[50ms]",
              isPrimary ? "opacity-[0.12]" : "opacity-[0.32] dark:opacity-[0.025]",
            )}
            style={{
              background: isPrimary
                ? "linear-gradient(rgb(255, 255, 255) 0%, rgba(255, 255, 255, 0) 100%)"
                : "linear-gradient(rgb(255, 255, 255) 0%, rgba(255, 255, 255, 0) 100%)",
            }}
          />
          <span
            className="absolute inset-0 transition duration-200 group-active:duration-[50ms]"
            style={{
              background:
                "radial-gradient(65.62% 65.62% at 50% 100%, rgb(0, 0, 0) 0%, rgba(0, 0, 0, 0) 100%)",
              opacity: isPrimary ? 0.32 : 0.08,
            }}
          />
          {!isPrimary && (
            <span
              className="absolute inset-0 transition duration-200 group-active:opacity-0 group-active:duration-[50ms] dark:opacity-0"
              style={{
                background:
                  "linear-gradient(99deg, rgba(255, 255, 255, 0) 27.7%, rgba(255, 255, 255, 0.12) 60.19%, rgba(255, 255, 255, 0) 86.06%)",
              }}
            />
          )}
          <span
            aria-hidden="true"
            className={cn(
              "absolute inset-0 p-px",
              radius,
              isPrimary ? "opacity-[0.24]" : "opacity-[0.12] dark:opacity-0",
            )}
            style={{
              background: isPrimary
                ? "linear-gradient(rgb(255, 255, 255) 0%, rgb(153, 153, 153) 55%, rgb(255, 255, 255) 80%, rgb(153, 153, 153) 95%)"
                : "linear-gradient(transparent 0%, rgb(255, 255, 255) 55%, transparent 80%, rgb(255, 255, 255) 95%)",
              WebkitMask:
                "linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)",
              WebkitMaskComposite: "xor",
              maskComposite: "exclude",
            }}
          />
        </span>
        <span className={cn("relative z-10 block", contentClassName)}>{children}</span>
      </button>
    );
  },
);

SoftPillButton.displayName = "SoftPillButton";

export default SoftPillButton;
