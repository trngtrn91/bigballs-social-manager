import { cn } from "@/lib/api/client";

const BADGE_STYLES: Record<string, string> = {
  draft: "border-slate-300 bg-slate-100 text-slate-700",
  open: "border-cyan-300 bg-cyan-50 text-cyan-800",
  in_progress: "border-violet-300 bg-violet-50 text-violet-800",
  closed: "border-zinc-300 bg-zinc-200 text-zinc-700",
  exact_reclub_match: "border-cyan-300 bg-cyan-50 text-cyan-800",
  possible_duplicate: "border-amber-300 bg-amber-50 text-amber-800",
  new_player: "border-emerald-300 bg-emerald-50 text-emerald-800",
  invalid: "border-rose-300 bg-rose-50 text-rose-800",
  main_host: "border-[#0b0c0f] bg-[#0b0c0f] text-white",
  sub_host: "border-[#dde1e7] bg-white text-[#0b0c0f]",
  paid: "border-emerald-300 bg-emerald-50 text-emerald-800",
  unpaid: "border-rose-200 bg-rose-50 text-rose-700",
  reclub: "border-amber-300 bg-amber-50 text-amber-800",
  imported: "border-zinc-300 bg-zinc-100 text-zinc-700",
  host: "border-[#0b0c0f] bg-[#0b0c0f] text-white",
  plus_one: "border-violet-300 bg-violet-50 text-violet-800",
};

export function StatusBadge({
  status,
  label,
  className,
}: {
  status: string;
  label?: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "font-mono-tech inline-flex items-center gap-1.5 border px-2 py-0.5 text-[10px] font-medium tracking-[0.12em] uppercase",
        BADGE_STYLES[status] ?? "border-[#dde1e7] bg-white text-[#5c6370]",
        className,
      )}
    >
      {status === "in_progress" ? (
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-600" />
      ) : null}
      {label ?? status.replace(/_/g, " ")}
    </span>
  );
}
