"use client";

import { X } from "lucide-react";
import type { ReactNode } from "react";
import { TechBracketBox } from "./TechBracketBox";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  overline?: string;
  children: ReactNode;
  maxWidthClass?: string;
}

export function Modal({
  open,
  onClose,
  title,
  overline,
  children,
  maxWidthClass = "max-w-lg",
}: ModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#07090f]/55 p-4 backdrop-blur-xs">
      <TechBracketBox
        className={`w-full ${maxWidthClass} max-h-[90dvh] overflow-y-auto bg-white p-6 shadow-2xl`}
      >
        <div className="flex items-start justify-between gap-4 border-b border-[#dde1e7] pb-4">
          <div>
            {overline ? (
              <div className="font-mono-tech text-[10px] tracking-[0.18em] text-[#5c6370] uppercase">
                // {overline}
              </div>
            ) : null}
            <h2 className="mt-1 text-lg font-bold tracking-tight text-[#0b0c0f]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex min-h-[40px] min-w-[40px] cursor-pointer items-center justify-center border border-[#dde1e7] p-1.5 text-[#5c6370] transition hover:border-[#0b0c0f] hover:text-[#0b0c0f]"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </TechBracketBox>
    </div>
  );
}
