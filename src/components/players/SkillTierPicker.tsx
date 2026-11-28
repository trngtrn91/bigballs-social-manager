"use client";

import type { PlayerSex, PlayerSkillTier } from "@/types/api";

export const SKILL_TIER_ORDER: PlayerSkillTier[] = ["green", "red", "orange"];

export const SKILL_TIER_META: Record<
  PlayerSkillTier,
  {
    shortLabel: string;
    label: string;
    description: string;
    dotClass: string;
    pillClass: string;
    activeClass: string;
    idleClass: string;
  }
> = {
  green: {
    shortLabel: "G",
    label: "Green",
    description: "Lowest skill level (Beginner)",
    dotClass: "bg-emerald-500",
    pillClass: "border-emerald-300 bg-emerald-50 text-emerald-800",
    activeClass:
      "border-emerald-700 bg-emerald-600 text-white shadow-[0_0_0_1px_rgba(4,120,87,0.35)]",
    idleClass:
      "border-[#dde1e7] bg-white text-emerald-700 hover:border-emerald-400 hover:bg-emerald-50",
  },
  red: {
    shortLabel: "R",
    label: "Red",
    description: "Average skill level (Middle)",
    dotClass: "bg-rose-500",
    pillClass: "border-rose-300 bg-rose-50 text-rose-800",
    activeClass:
      "border-rose-700 bg-rose-600 text-white shadow-[0_0_0_1px_rgba(190,18,60,0.35)]",
    idleClass:
      "border-[#dde1e7] bg-white text-rose-700 hover:border-rose-400 hover:bg-rose-50",
  },
  orange: {
    shortLabel: "O",
    label: "Orange",
    description: "Best skill level (Top)",
    dotClass: "bg-orange-500",
    pillClass: "border-orange-300 bg-orange-50 text-orange-800",
    activeClass:
      "border-orange-600 bg-orange-500 text-white shadow-[0_0_0_1px_rgba(234,88,12,0.35)]",
    idleClass:
      "border-[#dde1e7] bg-white text-orange-700 hover:border-orange-400 hover:bg-orange-50",
  },
};

export function SexBadge({
  sex,
  showEmpty = false,
}: {
  sex: PlayerSex | null | undefined;
  showEmpty?: boolean;
}) {
  if (!sex) {
    if (!showEmpty) return null;
    return (
      <span className="font-mono-tech inline-flex items-center border border-[#dde1e7] bg-[#f4f5f7] px-1.5 py-0.5 text-[9px] tracking-[0.08em] text-[#8a93a2] uppercase">
        —
      </span>
    );
  }

  const meta =
    sex === "male"
      ? {
          short: "M",
          title: "Male",
          cls: "border-sky-300 bg-sky-50 text-sky-800",
        }
      : sex === "female"
        ? {
            short: "F",
            title: "Female",
            cls: "border-pink-300 bg-pink-50 text-pink-800",
          }
        : {
            short: "O",
            title: "Other",
            cls: "border-slate-300 bg-slate-100 text-slate-700",
          };

  return (
    <span
      title={meta.title}
      className={`font-mono-tech inline-flex items-center border px-1.5 py-0.5 text-[9px] font-semibold tracking-[0.08em] uppercase ${meta.cls}`}
    >
      {meta.short}
    </span>
  );
}

export function SkillTierBadge({
  tier,
  compact = false,
}: {
  tier: PlayerSkillTier | null | undefined;
  compact?: boolean;
}) {
  const safeTier: PlayerSkillTier = tier ?? "red";
  const meta = SKILL_TIER_META[safeTier];
  return (
    <span
      title={`${meta.label} — ${meta.description}`}
      className={`font-mono-tech inline-flex items-center gap-1 border px-1.5 py-0.5 text-[9px] font-semibold tracking-[0.08em] uppercase ${meta.pillClass}`}
    >
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
      {compact ? meta.shortLabel : meta.label}
    </span>
  );
}

export function SkillTierPicker({
  value,
  onChange,
  disabled = false,
  compact = false,
}: {
  value: PlayerSkillTier | null | undefined;
  onChange: (nextTier: PlayerSkillTier) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const current: PlayerSkillTier = value ?? "red";

  return (
    <div
      className="inline-flex items-center gap-0.5"
      role="group"
      aria-label="Skill tier color"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      {SKILL_TIER_ORDER.map((tier) => {
        const meta = SKILL_TIER_META[tier];
        const active = current === tier;
        return (
          <button
            key={tier}
            type="button"
            disabled={disabled}
            title={`Set skill color: ${meta.label} (${meta.description})`}
            aria-pressed={active}
            onClick={(e) => {
              e.stopPropagation();
              if (!active) onChange(tier);
            }}
            className={`font-mono-tech inline-flex min-h-[32px] cursor-pointer items-center gap-1 border transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              compact ? "px-2 py-1 text-[9px]" : "px-2.5 py-1 text-[10px]"
            } font-semibold tracking-[0.08em] uppercase ${
              active ? meta.activeClass : meta.idleClass
            }`}
          >
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                active ? "bg-white" : meta.dotClass
              }`}
            />
            {compact ? meta.shortLabel : meta.label}
          </button>
        );
      })}
    </div>
  );
}

export function SkillTierCycleButton({
  value,
  onChange,
  disabled = false,
}: {
  value: PlayerSkillTier | null | undefined;
  onChange: (nextTier: PlayerSkillTier) => void;
  disabled?: boolean;
}) {
  const current: PlayerSkillTier = value ?? "red";
  const idx = SKILL_TIER_ORDER.indexOf(current);
  const nextTier = SKILL_TIER_ORDER[(idx + 1) % SKILL_TIER_ORDER.length];
  const meta = SKILL_TIER_META[current];

  return (
    <button
      type="button"
      disabled={disabled}
      title={`${meta.label} (${meta.description}) — tap to cycle color`}
      aria-label={`Skill color ${meta.label}. Tap to switch to ${SKILL_TIER_META[nextTier].label}.`}
      onClick={(e) => {
        e.stopPropagation();
        onChange(nextTier);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={`font-mono-tech inline-flex min-h-[36px] min-w-[40px] shrink-0 cursor-pointer items-center justify-center gap-1 border px-2.5 py-1.5 text-[10px] font-bold tracking-[0.08em] uppercase transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50 ${meta.pillClass}`}
    >
      <span className={`inline-block h-2 w-2 rounded-full ${meta.dotClass}`} />
      {meta.shortLabel}
    </button>
  );
}
