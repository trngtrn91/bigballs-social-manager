import type { ReactNode } from "react";
import { cn } from "@/lib/api/client";

interface TechBracketBoxProps {
  children: ReactNode;
  className?: string;
  variant?: "light" | "dark";
  bracketColor?: string;
  solid?: boolean;
}

export function TechBracketBox({
  children,
  className,
  variant = "light",
  bracketColor,
  solid = false,
}: TechBracketBoxProps) {
  const colorClass =
    bracketColor ??
    (variant === "dark" ? "border-cyan-400/70" : "border-[#0b0c0f]/75");

  return (
    <div
      className={cn(
        "relative border",
        variant === "dark"
          ? "glass-panel-dark border-white/12 text-white"
          : solid
            ? "border-[#dde1e7] bg-white/95"
            : "glass-panel border-[#dde1e7]",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -top-px -left-px h-2.5 w-2.5 border-t border-l",
          colorClass,
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -top-px -right-px h-2.5 w-2.5 border-t border-r",
          colorClass,
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -bottom-px -left-px h-2.5 w-2.5 border-b border-l",
          colorClass,
        )}
      />
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -right-px -bottom-px h-2.5 w-2.5 border-r border-b",
          colorClass,
        )}
      />
      {children}
    </div>
  );
}
