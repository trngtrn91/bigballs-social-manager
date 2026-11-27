"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Calendar, Download, Layers, Plus, Users } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { SexBadge } from "@/components/players/SkillTierPicker";
import { ReclubImportModal } from "@/components/reclub/ReclubImportModal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { TechStatCard } from "@/components/ui/TechStatCard";
import { apiFetch, formatTimeShort, formatVnd } from "@/lib/api/client";
import type { DashboardSummaryDto, SessionDto } from "@/types/api";

function SessionSection({
  title,
  overline,
  sessions,
  emptyLabel,
}: {
  title: string;
  overline: string;
  sessions: SessionDto[];
  emptyLabel: string;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between border-b border-[#dde1e7] pb-2">
        <div>
          <div className="font-mono-tech text-[10px] tracking-[0.18em] text-[#5c6370] uppercase">
            // {overline}
          </div>
          <h2 className="text-lg font-bold tracking-tight text-[#0b0c0f]">
            {title}
          </h2>
        </div>
        <span className="font-mono-tech text-[11px] text-[#5c6370]">
          {sessions.length} RECORD{sessions.length === 1 ? "" : "S"}
        </span>
      </div>

      {sessions.length === 0 ? (
        <TechBracketBox className="p-6 text-center">
          <p className="font-mono-tech text-xs text-[#5c6370]">{emptyLabel}</p>
        </TechBracketBox>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {sessions.map((s) => (
            <Link key={s.id} href={`/sessions/${s.id}`} className="group block">
              <TechBracketBox className="p-5 transition group-hover:border-[#0b0c0f]/45 group-hover:bg-white">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={s.status} />
                      {s.reclubMeetCode ? (
                        <StatusBadge
                          status="reclub"
                          label={`RECLUB · ${s.reclubMeetCode}`}
                        />
                      ) : null}
                    </div>
                    <h3 className="mt-2 text-base font-bold tracking-tight text-[#0b0c0f] group-hover:underline">
                      {s.name}
                    </h3>
                  </div>
                  <span className="font-mono-tech border border-[#dde1e7] bg-white px-2.5 py-1 text-xs font-semibold text-[#0b0c0f]">
                    {formatVnd(s.ticketPrice)}
                  </span>
                </div>

                <div className="font-mono-tech mt-4 grid grid-cols-2 gap-2 border-t border-[#dde1e7] pt-3 text-[11px] text-[#5c6370]">
                  <div>
                    DATE: <span className="text-[#0b0c0f]">{s.sessionDate}</span>
                  </div>
                  <div>
                    TIME:{" "}
                    <span className="text-[#0b0c0f]">
                      {formatTimeShort(s.startTime)}–{formatTimeShort(s.endTime)}
                    </span>
                  </div>
                  <div className="col-span-2 truncate">
                    VENUE: <span className="text-[#0b0c0f]">{s.venue}</span>
                  </div>
                </div>

                <div className="mt-3 border-t border-[#dde1e7] pt-3">
                  <div className="font-mono-tech flex flex-wrap items-center justify-between gap-2 text-[10px] tracking-[0.12em] text-[#5c6370] uppercase">
                    <span>
                      PLAYERS ({s.participantCount ?? s.rosterPreview?.length ?? 0}/
                      {s.maxCapacity})
                    </span>
                    {s.sexCounts &&
                    (s.sexCounts.male > 0 ||
                      s.sexCounts.female > 0 ||
                      s.sexCounts.other > 0) ? (
                      <div className="flex items-center gap-1.5">
                        <span className="border border-sky-300 bg-sky-50 px-1.5 py-0.5 text-[9px] font-semibold text-sky-800">
                          M: {s.sexCounts.male}
                        </span>
                        <span className="border border-pink-300 bg-pink-50 px-1.5 py-0.5 text-[9px] font-semibold text-pink-800">
                          F: {s.sexCounts.female}
                        </span>
                        {s.sexCounts.other > 0 ? (
                          <span className="border border-slate-300 bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-700">
                            O: {s.sexCounts.other}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>

                  {(s.rosterPreview?.length ?? 0) > 0 ? (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {s.rosterPreview!.slice(0, 10).map((p) => (
                        <div
                          key={p.playerId}
                          title={`${p.fullName}${p.sex ? ` (${p.sex})` : ""}`}
                          className="inline-flex max-w-[140px] items-center gap-1.5 border border-[#dde1e7] bg-white px-1.5 py-0.5"
                        >
                          <PlayerAvatar
                            avatarUrl={p.avatarUrl}
                            fullName={p.fullName}
                            sex={p.sex}
                            size="sm"
                          />
                          <span className="truncate text-[11px] font-medium text-[#0b0c0f]">
                            {p.fullName.split(" ")[0]}
                          </span>
                          <SexBadge sex={p.sex} />
                        </div>
                      ))}
                      {s.rosterPreview!.length > 10 ? (
                        <span className="font-mono-tech border border-[#dde1e7] bg-[#f4f5f7] px-2 py-1 text-[10px] text-[#5c6370]">
                          +{s.rosterPreview!.length - 10} MORE
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <div className="font-mono-tech mt-1.5 text-[10px] text-[#8a93a2]">
                      No players enrolled yet
                    </div>
                  )}
                </div>

                <div className="font-mono-tech mt-3 flex items-center justify-between text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                  <span>
                    CAP {s.maxCapacity} · TARGET {s.targetMatchesPerPlayer} MATCHES
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#0b0c0f]">
                    OPEN WORKSPACE <ArrowRight className="h-3 w-3" />
                  </span>
                </div>
              </TechBracketBox>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

export default function DashboardPage() {
  const [reclubOpen, setReclubOpen] = useState(false);
  const { data, isLoading, error } = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => apiFetch<DashboardSummaryDto>("/api/dashboard"),
  });

  if (isLoading) {
    return (
      <div className="font-mono-tech py-12 text-center text-xs tracking-[0.16em] text-[#5c6370] uppercase">
        // LOADING TELEMETRY...
      </div>
    );
  }

  if (error || !data) {
    return (
      <TechBracketBox className="p-6">
        <p className="font-mono-tech text-xs text-rose-600">
          Failed to load dashboard summary.
        </p>
      </TechBracketBox>
    );
  }

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#dde1e7] pb-6 sm:flex-row sm:items-end">
        <div>
          <div className="font-mono-tech text-[10px] tracking-[0.2em] text-[#5c6370] uppercase">
            // COMMAND CENTER · {data.currency}
          </div>
          <h1 className="mt-1 text-3xl tracking-tight text-[#0b0c0f] sm:text-4xl">
            <span className="font-bold">Operations </span>
            <span className="font-light">Overview</span>
          </h1>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link href="/players">
            <TechButton variant="bracket">
              <Users className="h-3.5 w-3.5" />
              MANAGE PLAYERS
            </TechButton>
          </Link>
          <Link href="/templates">
            <TechButton variant="bracket">
              <Layers className="h-3.5 w-3.5" />
              TEMPLATES
            </TechButton>
          </Link>
          <TechButton variant="solid" onClick={() => setReclubOpen(true)}>
            <Download className="h-3.5 w-3.5" />
            IMPORT FROM RECLUB
          </TechButton>
          <Link href="/sessions/new">
            <TechButton variant="bracket">
              <Plus className="h-3.5 w-3.5" />
              CREATE SESSION
            </TechButton>
          </Link>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <TechStatCard
          label="ACTIVE SESSIONS"
          value={data.activeSessions.length}
          hint="Currently on courts"
          accent="violet"
        />
        <TechStatCard
          label="UPCOMING SESSIONS"
          value={data.upcomingSessions.length}
          hint="Draft & Open"
          accent="cyan"
        />
        <TechStatCard
          label="REGISTERED PLAYERS"
          value={data.totalPlayers}
          hint="Central player database"
        />
        <TechStatCard
          label="RECENTLY CLOSED"
          value={data.recentlyClosedSessions.length}
          hint="Archived & reconciled"
        />
      </div>

      {/* Sessions Lists */}
      <SessionSection
        overline="LIVE ON COURTS"
        title="Active Sessions"
        sessions={data.activeSessions}
        emptyLabel="No sessions currently in progress."
      />

      <SessionSection
        overline="SCHEDULED PIPELINE"
        title="Upcoming & Draft Sessions"
        sessions={data.upcomingSessions}
        emptyLabel="No upcoming sessions yet. Create one from a template."
      />

      <SessionSection
        overline="READ-ONLY ARCHIVE"
        title="Recently Closed Sessions"
        sessions={data.recentlyClosedSessions}
        emptyLabel="No closed sessions archived yet."
      />

      {/* Quick Footer Hint */}
      <div className="font-mono-tech flex items-center justify-between border-t border-[#dde1e7] pt-4 text-[11px] text-[#5c6370]">
        <span className="inline-flex items-center gap-1.5">
          <Calendar className="h-3.5 w-3.5" />
          ALL MONETARY AMOUNTS IN VND
        </span>
        <span>LOCALHOST MVP // PG16 + DRIZZLE</span>
      </div>

      <ReclubImportModal open={reclubOpen} onClose={() => setReclubOpen(false)} />
    </div>
  );
}
