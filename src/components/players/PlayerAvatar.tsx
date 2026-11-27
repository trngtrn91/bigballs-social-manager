"use client";

import { useState } from "react";
import type { PlayerSex } from "@/types/api";

const SIZE_CLASSES = {
  sm: "h-6 w-6 text-[9px]",
  md: "h-8 w-8 text-[10px]",
  lg: "h-9 w-9 text-[11px]",
} as const;

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function PlayerAvatar({
  avatarUrl,
  fullName,
  sex,
  size = "md",
  className = "",
}: {
  avatarUrl?: string | null;
  fullName: string;
  sex?: PlayerSex | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const [failed, setFailed] = useState(false);

  const sexTone =
    sex === "male"
      ? "border-sky-300 bg-sky-50 text-sky-800"
      : sex === "female"
        ? "border-pink-300 bg-pink-50 text-pink-800"
        : "border-[#cfd5df] bg-[#f4f5f7] text-[#3f4654]";

  const showImg = Boolean(avatarUrl && !failed);

  return (
    <span
      title={fullName}
      className={`font-mono-tech relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border font-semibold ${SIZE_CLASSES[size]} ${sexTone} ${className}`}
    >
      {showImg ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={avatarUrl!}
          alt={fullName}
          referrerPolicy="no-referrer"
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span>{getInitials(fullName)}</span>
      )}
    </span>
  );
}
