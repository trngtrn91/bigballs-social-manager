import { TechBracketBox } from "./TechBracketBox";

interface TechStatCardProps {
  value: string | number;
  label: string;
  hint?: string;
  accent?: "default" | "cyan" | "violet";
}

export function TechStatCard({
  value,
  label,
  hint,
  accent = "default",
}: TechStatCardProps) {
  const accentDot =
    accent === "cyan"
      ? "bg-cyan-500"
      : accent === "violet"
        ? "bg-violet-600"
        : "bg-[#0b0c0f]";

  return (
    <TechBracketBox className="p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-tech text-[10px] font-medium tracking-[0.16em] text-[#5c6370] uppercase">
          {label}
        </span>
        <span className={`h-1.5 w-1.5 rounded-full ${accentDot}`} />
      </div>
      <div className="mt-2.5 text-2xl font-bold tracking-tight text-[#0b0c0f] sm:text-3xl">
        {value}
      </div>
      {hint ? (
        <div className="font-mono-tech mt-1 text-[11px] text-[#5c6370]">
          {hint}
        </div>
      ) : null}
    </TechBracketBox>
  );
}
