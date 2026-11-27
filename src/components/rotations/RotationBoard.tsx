"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, RotateCcw, Sparkles, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { ClientApiError, apiFetch, formatTimeShort } from "@/lib/api/client";
import type {
  CourtDto,
  MatchDto,
  RotationRoundDto,
  SessionDto,
  SessionParticipantDto,
  SessionStatsDto,
} from "@/types/api";

interface DraftMatchEdit {
  matchId: string;
  courtId: string;
  courtName: string;
  matchNumber: number;
  team1: [string, string];
  team2: [string, string];
}

type SwapSelection =
  | { kind: "match"; matchId: string; team: 1 | 2; idx: 0 | 1; playerId: string }
  | { kind: "bench"; playerId: string };

function toMinutes(t: string): number {
  const [h, m] = t.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

function fromMinutes(mins: number): string {
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

export function RotationBoard({
  session,
  courts,
  participants,
  onConflict,
}: {
  session: SessionDto;
  courts: CourtDto[];
  participants: SessionParticipantDto[];
  onConflict: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const isClosed = session.status === "closed";

  const [scheduledAt, setScheduledAt] = useState<string>(
    formatTimeShort(session.startTime),
  );
  const [boardError, setBoardError] = useState<string | null>(null);
  const [lastPenaltyMsg, setLastPenaltyMsg] = useState<string | null>(null);

  // Local 2-click swap draft state
  const [draftEdits, setDraftEdits] = useState<DraftMatchEdit[] | null>(null);
  const [dirtySwaps, setDirtySwaps] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<SwapSelection | null>(null);

  const { data: rotationsData } = useQuery({
    queryKey: ["session", session.id, "rotations"],
    queryFn: () =>
      apiFetch<{ rounds: RotationRoundDto[] }>(
        `/api/sessions/${session.id}/rotations`,
      ),
  });

  const { data: statsData } = useQuery({
    queryKey: ["session", session.id, "stats"],
    queryFn: () =>
      apiFetch<SessionStatsDto>(`/api/sessions/${session.id}/stats`),
  });

  const rounds = rotationsData?.rounds ?? [];
  const proposedRound = rounds.find((r) => r.status === "proposed") ?? null;
  const approvedRounds = rounds.filter((r) => r.status === "approved");

  const playerLookup = useMemo(() => {
    const map = new Map<
      string,
      { fullName: string; skillTier: "green" | "red" | "orange"; matchesPlayed: number }
    >();
    const statsById = new Map(
      (statsData?.players ?? []).map((s) => [s.playerId, s]),
    );
    for (const p of participants) {
      const st = statsById.get(p.playerId);
      map.set(p.playerId, {
        fullName: p.player.fullName,
        skillTier: p.player.skillTier ?? "red",
        matchesPlayed: st?.matchesPlayed ?? 0,
      });
    }
    return map;
  }, [participants, statsData]);

  // Sync draft state whenever proposedRound changes on server
  useEffect(() => {
    if (!proposedRound) {
      setDraftEdits(null);
      setDirtySwaps(false);
      setSelectedSlot(null);
      return;
    }
    setDraftEdits(
      proposedRound.matches.map((m: MatchDto) => {
        const t1 = m.players.filter((p) => p.teamNumber === 1);
        const t2 = m.players.filter((p) => p.teamNumber === 2);
        return {
          matchId: m.id,
          courtId: m.courtId,
          courtName: m.courtName,
          matchNumber: m.matchNumber,
          team1: [t1[0]?.playerId ?? "", t1[1]?.playerId ?? ""],
          team2: [t2[0]?.playerId ?? "", t2[1]?.playerId ?? ""],
        };
      }),
    );
    setDirtySwaps(false);
    setSelectedSlot(null);
  }, [proposedRound?.id, proposedRound?.version]);

  const hourlySlots = useMemo(() => {
    const s = toMinutes(session.startTime);
    const e = toMinutes(session.endTime);
    const res: string[] = [];
    for (let m = s; m < e; m += 60) {
      res.push(fromMinutes(m));
    }
    return res;
  }, [session.startTime, session.endTime]);

  const readyPlayersCount = useMemo(() => {
    if (statsData?.players) {
      return statsData.players.filter(
        (p) =>
          p.attendanceStatus === "checked_in" &&
          !p.pausedForRotation &&
          !p.isPlayingNow,
      ).length;
    }
    return participants.filter(
      (p) => p.attendanceStatus === "checked_in" && !p.pausedForRotation,
    ).length;
  }, [statsData, participants]);

  const availableCourtsCount = useMemo(() => {
    const target = `${scheduledAt}:00`;
    return courts.filter(
      (c) =>
        c.isEnabled &&
        c.availability.some(
          (w) => w.availableFrom <= target && target < w.availableUntil,
        ),
    ).length;
  }, [courts, scheduledAt]);

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["session", session.id] });
    void queryClient.invalidateQueries({
      queryKey: ["session", session.id, "rotations"],
    });
    void queryClient.invalidateQueries({
      queryKey: ["session", session.id, "matches"],
    });
    void queryClient.invalidateQueries({
      queryKey: ["session", session.id, "stats"],
    });
  };

  const generateMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        round: RotationRoundDto;
        totalPenalty: number;
        sittingOutPlayerIds: string[];
      }>(`/api/sessions/${session.id}/rotations/generate`, {
        method: "POST",
        body: JSON.stringify({ scheduledAt: `${scheduledAt}:00` }),
      }),
    onSuccess: (res) => {
      setBoardError(null);
      setLastPenaltyMsg(
        `Draft Round #${res.round.roundNumber} generated (penalty score ${res.totalPenalty}, ${res.sittingOutPlayerIds.length} sitting out). Review and approve before publishing.`,
      );
      invalidateAll();
    },
    onError: (err) => {
      setBoardError(
        err instanceof ClientApiError
          ? err.message
          : "Failed to generate rotation",
      );
    },
  });

  const saveSwapsMutation = useMutation({
    mutationFn: () => {
      if (!proposedRound || !draftEdits) {
        throw new Error("No proposed round");
      }
      return apiFetch(
        `/api/sessions/${session.id}/rotations/${proposedRound.id}`,
        {
          method: "PUT",
          body: JSON.stringify({
            version: proposedRound.version,
            matches: draftEdits.map((m) => ({
              matchId: m.matchId,
              courtId: m.courtId,
              team1: m.team1,
              team2: m.team2,
            })),
          }),
        },
      );
    },
    onSuccess: () => {
      setBoardError(null);
      setDirtySwaps(false);
      invalidateAll();
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409) {
        onConflict(err.message);
      } else {
        setBoardError(
          err instanceof ClientApiError ? err.message : "Failed to save swaps",
        );
      }
    },
  });

  const approveMutation = useMutation({
    mutationFn: () => {
      if (!proposedRound) throw new Error("No proposed round");
      return apiFetch(
        `/api/sessions/${session.id}/rotations/${proposedRound.id}/approve`,
        {
          method: "POST",
          body: JSON.stringify({ version: proposedRound.version }),
        },
      );
    },
    onSuccess: () => {
      setBoardError(null);
      setLastPenaltyMsg(null);
      invalidateAll();
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409) {
        onConflict(err.message);
      } else {
        setBoardError(
          err instanceof ClientApiError
            ? err.message
            : "Failed to approve round",
        );
      }
    },
  });

  const cancelMutation = useMutation({
    mutationFn: () => {
      if (!proposedRound) throw new Error("No proposed round");
      return apiFetch(
        `/api/sessions/${session.id}/rotations/${proposedRound.id}/cancel`,
        {
          method: "POST",
          body: JSON.stringify({ version: proposedRound.version }),
        },
      );
    },
    onSuccess: () => {
      setBoardError(null);
      setLastPenaltyMsg(null);
      invalidateAll();
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409) {
        onConflict(err.message);
      } else {
        setBoardError(
          err instanceof ClientApiError
            ? err.message
            : "Failed to discard draft",
        );
      }
    },
  });

  const assignedPlayerIds = useMemo(() => {
    const set = new Set<string>();
    for (const m of draftEdits ?? []) {
      m.team1.forEach((id) => set.add(id));
      m.team2.forEach((id) => set.add(id));
    }
    return set;
  }, [draftEdits]);

  const benchPlayers = useMemo(
    () =>
      participants.filter(
        (p) =>
          p.attendanceStatus === "checked_in" &&
          !p.pausedForRotation &&
          !assignedPlayerIds.has(p.playerId),
      ),
    [participants, assignedPlayerIds],
  );

  const handleSlotClick = (next: SwapSelection) => {
    if (!draftEdits) return;
    if (!selectedSlot) {
      setSelectedSlot(next);
      return;
    }

    if (selectedSlot.playerId === next.playerId) {
      setSelectedSlot(null);
      return;
    }

    const updated = draftEdits.map((m) => ({
      ...m,
      team1: [...m.team1] as [string, string],
      team2: [...m.team2] as [string, string],
    }));

    const writeSlot = (slot: SwapSelection, newPlayerId: string) => {
      if (slot.kind !== "match") return;
      const target = updated.find((m) => m.matchId === slot.matchId);
      if (!target) return;
      if (slot.team === 1) target.team1[slot.idx] = newPlayerId;
      else target.team2[slot.idx] = newPlayerId;
    };

    writeSlot(selectedSlot, next.playerId);
    writeSlot(next, selectedSlot.playerId);

    setDraftEdits(updated);
    setDirtySwaps(true);
    setSelectedSlot(null);
  };

  const resetDraftSwaps = () => {
    if (!proposedRound) return;
    setDraftEdits(
      proposedRound.matches.map((m) => {
        const t1 = m.players.filter((p) => p.teamNumber === 1);
        const t2 = m.players.filter((p) => p.teamNumber === 2);
        return {
          matchId: m.id,
          courtId: m.courtId,
          courtName: m.courtName,
          matchNumber: m.matchNumber,
          team1: [t1[0]?.playerId ?? "", t1[1]?.playerId ?? ""],
          team2: [t2[0]?.playerId ?? "", t2[1]?.playerId ?? ""],
        };
      }),
    );
    setDirtySwaps(false);
    setSelectedSlot(null);
  };

  return (
    <div className="space-y-5">
      {/* Generator Control Strip */}
      <TechBracketBox className="p-4">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="font-mono-tech flex items-center gap-2 text-[10px] tracking-[0.16em] text-[#5c6370] uppercase">
              <Sparkles className="h-3.5 w-3.5 text-cyan-600" />
              DETERMINISTIC ROTATION ENGINE · HOST APPROVAL REQUIRED
            </div>
            <div className="mt-1 text-sm font-semibold text-[#0b0c0f]">
              <span className="font-mono-tech text-cyan-700">
                {readyPlayersCount}
              </span>{" "}
              ELIGIBLE PLAYERS ·{" "}
              <span className="font-mono-tech text-cyan-700">
                {availableCourtsCount}
              </span>{" "}
              COURTS AVAILABLE AT{" "}
              <span className="font-mono-tech">{scheduledAt}</span>
            </div>
          </div>

          {!isClosed ? (
            <div className="flex flex-wrap items-center gap-2">
              {hourlySlots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setScheduledAt(slot)}
                  className={`font-mono-tech cursor-pointer border px-2.5 py-1 text-[11px] transition ${
                    scheduledAt === slot
                      ? "border-[#0b0c0f] bg-[#0b0c0f] text-white"
                      : "border-[#dde1e7] bg-white text-[#5c6370] hover:border-[#0b0c0f]"
                  }`}
                >
                  {slot}
                </button>
              ))}
              <input
                type="time"
                value={scheduledAt}
                onChange={(e) => setScheduledAt(e.target.value)}
                className="font-mono-tech border border-[#dde1e7] bg-white px-2 py-1 text-xs"
              />
              <TechButton
                variant="solid"
                disabled={
                  Boolean(proposedRound) || generateMutation.isPending
                }
                onClick={() => generateMutation.mutate()}
              >
                <Sparkles className="h-3.5 w-3.5" />
                {generateMutation.isPending
                  ? "SOLVING..."
                  : "GENERATE PROPOSED ROTATION"}
              </TechButton>
            </div>
          ) : null}
        </div>
      </TechBracketBox>

      {boardError ? (
        <div className="font-mono-tech border border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          {boardError}
        </div>
      ) : null}

      {lastPenaltyMsg ? (
        <div className="font-mono-tech border border-cyan-300 bg-cyan-50 px-4 py-2 text-xs text-cyan-900">
          {lastPenaltyMsg}
        </div>
      ) : null}

      {/* Proposed Draft Review Panel */}
      {proposedRound && draftEdits ? (
        <TechBracketBox
          className="space-y-4 border-cyan-500/70 bg-white/90 p-5"
          bracketColor="border-cyan-600"
        >
          <div className="flex flex-col justify-between gap-3 border-b border-[#dde1e7] pb-3 sm:flex-row sm:items-center">
            <div>
              <div className="flex items-center gap-2">
                <StatusBadge status="open" label="PROPOSED DRAFT" />
                <span className="font-mono-tech text-xs font-bold">
                  ROUND #{proposedRound.roundNumber} · @{" "}
                  {formatTimeShort(proposedRound.scheduledAt)} · v
                  {proposedRound.version}
                </span>
              </div>
              <p className="font-mono-tech mt-1 text-[11px] text-[#5c6370]">
                Click any two players (courts or bench) to swap before
                publishing.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {dirtySwaps ? (
                <>
                  <TechButton
                    size="sm"
                    variant="ghost"
                    onClick={resetDraftSwaps}
                  >
                    <RotateCcw className="h-3 w-3" />
                    RESET
                  </TechButton>
                  <TechButton
                    size="sm"
                    variant="bracket"
                    disabled={saveSwapsMutation.isPending}
                    onClick={() => saveSwapsMutation.mutate()}
                  >
                    SAVE SWAPS
                  </TechButton>
                </>
              ) : null}

              <TechButton
                size="sm"
                variant="danger"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate()}
              >
                <XCircle className="h-3.5 w-3.5" />
                DISCARD
              </TechButton>

              <TechButton
                size="sm"
                variant="solid"
                disabled={dirtySwaps || approveMutation.isPending}
                title={
                  dirtySwaps
                    ? "Save your manual swaps before approving"
                    : "Approve and publish to courts"
                }
                onClick={() => approveMutation.mutate()}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                APPROVE &amp; PUBLISH
              </TechButton>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {draftEdits.map((m) => (
              <div
                key={m.matchId}
                className="border border-[#dde1e7] bg-[#f4f5f7]/70 p-3.5"
              >
                <div className="font-mono-tech mb-2 flex items-center justify-between text-[11px] font-semibold">
                  <span>
                    {m.courtName} · MATCH #{m.matchNumber}
                  </span>
                  <span className="text-[#5c6370]">DOUBLES</span>
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  <div className="space-y-1.5">
                    {m.team1.map((pid, idx) => {
                      const info = playerLookup.get(pid);
                      const isSelected = selectedSlot?.playerId === pid;
                      return (
                        <button
                          key={`${m.matchId}-t1-${idx}`}
                          type="button"
                          onClick={() =>
                            handleSlotClick({
                              kind: "match",
                              matchId: m.matchId,
                              team: 1,
                              idx: idx as 0 | 1,
                              playerId: pid,
                            })
                          }
                          className={`w-full cursor-pointer border px-2.5 py-1.5 text-left text-xs transition ${
                            isSelected
                              ? "border-cyan-600 bg-cyan-50 font-semibold text-cyan-950"
                              : "border-[#dde1e7] bg-white hover:border-[#0b0c0f]"
                          }`}
                        >
                          <div className="truncate font-medium">
                            {info?.fullName ?? pid}
                          </div>
                          <div className="font-mono-tech text-[10px] text-[#5c6370]">
                            M:{info?.matchesPlayed ?? 0} ·{" "}
                            {(info?.skillTier ?? "red").toUpperCase()}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  <span className="font-mono-tech text-[10px] font-bold text-[#5c6370]">
                    VS
                  </span>

                  <div className="space-y-1.5">
                    {m.team2.map((pid, idx) => {
                      const info = playerLookup.get(pid);
                      const isSelected = selectedSlot?.playerId === pid;
                      return (
                        <button
                          key={`${m.matchId}-t2-${idx}`}
                          type="button"
                          onClick={() =>
                            handleSlotClick({
                              kind: "match",
                              matchId: m.matchId,
                              team: 2,
                              idx: idx as 0 | 1,
                              playerId: pid,
                            })
                          }
                          className={`w-full cursor-pointer border px-2.5 py-1.5 text-left text-xs transition ${
                            isSelected
                              ? "border-cyan-600 bg-cyan-50 font-semibold text-cyan-950"
                              : "border-[#dde1e7] bg-white hover:border-[#0b0c0f]"
                          }`}
                        >
                          <div className="truncate font-medium">
                            {info?.fullName ?? pid}
                          </div>
                          <div className="font-mono-tech text-[10px] text-[#5c6370]">
                            M:{info?.matchesPlayed ?? 0} ·{" "}
                            {(info?.skillTier ?? "red").toUpperCase()}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {benchPlayers.length > 0 ? (
            <div className="border-t border-[#dde1e7] pt-3">
              <div className="font-mono-tech mb-2 text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                SITTING OUT BENCH ({benchPlayers.length}) — CLICK TO SWAP IN
              </div>
              <div className="flex flex-wrap gap-2">
                {benchPlayers.map((bp) => {
                  const isSelected = selectedSlot?.playerId === bp.playerId;
                  return (
                    <button
                      key={bp.playerId}
                      type="button"
                      onClick={() =>
                        handleSlotClick({
                          kind: "bench",
                          playerId: bp.playerId,
                        })
                      }
                      className={`font-mono-tech cursor-pointer border px-2.5 py-1 text-[11px] transition ${
                        isSelected
                          ? "border-cyan-600 bg-cyan-50 font-semibold text-cyan-950"
                          : "border-[#dde1e7] bg-white text-[#0b0c0f] hover:border-[#0b0c0f]"
                      }`}
                    >
                      {bp.player.fullName} (M:
                      {playerLookup.get(bp.playerId)?.matchesPlayed ?? 0})
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </TechBracketBox>
      ) : null}

      {/* Active Approved Rounds Strip */}
      {approvedRounds.length > 0 ? (
        <div className="space-y-2">
          <div className="font-mono-tech text-[10px] tracking-[0.16em] text-[#5c6370] uppercase">
            // ACTIVE PUBLISHED ROUNDS ({approvedRounds.length}) — RECORD SCORES
            BELOW
          </div>
          {approvedRounds.map((round) => (
            <TechBracketBox key={round.id} className="p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StatusBadge status="in_progress" label="LIVE ROUND" />
                  <span className="font-mono-tech text-xs font-bold">
                    ROUND #{round.roundNumber} @{" "}
                    {formatTimeShort(round.scheduledAt)}
                  </span>
                </div>
                <span className="font-mono-tech text-[11px] text-[#5c6370]">
                  APPROVED BY {round.approvedByName ?? "Host"} ·{" "}
                  {round.matches.filter((m) => m.status === "completed").length}
                  /{round.matches.length} COMPLETED
                </span>
              </div>
            </TechBracketBox>
          ))}
        </div>
      ) : null}
    </div>
  );
}
