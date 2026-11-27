import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/api/client";

interface TechButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "solid" | "bracket" | "ghost" | "danger";
  size?: "sm" | "md";
  children: ReactNode;
}

export function TechButton({
  variant = "solid",
  size = "md",
  className,
  children,
  type = "button",
  ...props
}: TechButtonProps) {
  const sizeClass =
    size === "sm" ? "px-3 py-1.5 text-[11px]" : "px-4 py-2.5 text-xs";

  if (variant === "bracket") {
    return (
      <button
        type={type}
        {...props}
        className={cn(
          "font-mono-tech glass-panel relative inline-flex cursor-pointer items-center justify-center gap-2 border border-[#dde1e7] font-medium tracking-[0.14em] text-[#0b0c0f] uppercase transition hover:border-[#0b0c0f]/40 hover:bg-white disabled:cursor-not-allowed disabled:opacity-45",
          sizeClass,
          className,
        )}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-px -left-px h-2 w-2 border-t border-l border-[#0b0c0f]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-px -right-px h-2 w-2 border-t border-r border-[#0b0c0f]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-px -left-px h-2 w-2 border-b border-l border-[#0b0c0f]"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-px -bottom-px h-2 w-2 border-r border-b border-[#0b0c0f]"
        />
        {children}
      </button>
    );
  }

  const variantMap = {
    solid:
      "bg-[#0b0c0f] text-white border border-[#0b0c0f] hover:bg-[#1e212a]",
    ghost:
      "bg-transparent text-[#5c6370] border border-transparent hover:border-[#dde1e7] hover:bg-white/70 hover:text-[#0b0c0f]",
    danger:
      "bg-rose-600 text-white border border-rose-700 hover:bg-rose-700",
  };

  return (
    <button
      type={type}
      {...props}
      className={cn(
        "font-mono-tech inline-flex cursor-pointer items-center justify-center gap-2 font-medium tracking-[0.14em] uppercase transition disabled:cursor-not-allowed disabled:opacity-45",
        sizeClass,
        variantMap[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}
