"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Plus, Trophy } from "lucide-react";
import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { ClientApiError, apiFetch } from "@/lib/api/client";
import type {
  CourtDto,
  MatchDto,
  SessionDto,
  SessionParticipantDto,
} from "@/types/api";

export function MatchesAndStatsPanel({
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

  const [panelError, setPanelError] = useState<string | null>(null);
  const [showMatchHistory, setShowMatchHistory] = useState(false);

  // Record Manual Match Modal
  const [recordOpen, setRecordOpen] = useState(false);
  const [courtId, setCourtId] = useState(courts[0]?.id ?? "");
  const [t1p1, setT1p1] = useState("");
  const [t1p2, setT1p2] = useState("");
  const [t2p1, setT2p1] = useState("");
  const [t2p2, setT2p2] = useState("");
  const [matchStatus, setMatchStatus] = useState<"completed" | "in_progress">(
    "completed",
  );
  const [t1Score, setT1Score] = useState<string>("11");
  const [t2Score, setT2Score] = useState<string>("7");

  // Edit / Complete Score Modal
  const [editingMatch, setEditingMatch] = useState<MatchDto | null>(null);
  const [editStatus, setEditStatus] = useState<
    "scheduled" | "in_progress" | "completed" | "cancelled"
  >("completed");
  const [editT1Score, setEditT1Score] = useState<string>("");
  const [editT2Score, setEditT2Score] = useState<string>("");

  const { data: matchesData, isLoading: matchesLoading } = useQuery({
    queryKey: ["session", session.id, "matches"],
    queryFn: () =>
      apiFetch<{ matches: MatchDto[] }>(`/api/sessions/${session.id}/matches`),
  });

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

  const createMatchMutation = useMutation({
    mutationFn: () => {
      const s1 = t1Score.trim() === "" ? null : Number(t1Score);
      const s2 = t2Score.trim() === "" ? null : Number(t2Score);
      return apiFetch(`/api/sessions/${session.id}/matches`, {
        method: "POST",
        body: JSON.stringify({
          courtId: courtId || courts[0]?.id,
          team1: [t1p1, t1p2],
          team2: [t2p1, t2p2],
          status: matchStatus,
          team1Score: matchStatus === "completed" ? s1 : null,
          team2Score: matchStatus === "completed" ? s2 : null,
        }),
      });
    },
    onSuccess: () => {
      setPanelError(null);
      setRecordOpen(false);
      invalidateAll();
    },
    onError: (err) => {
      setPanelError(
        err instanceof ClientApiError ? err.message : "Failed to record match",
      );
    },
  });

  const updateMatchMutation = useMutation({
    mutationFn: () => {
      if (!editingMatch) throw new Error("No match selected");
      const s1 = editT1Score.trim() === "" ? null : Number(editT1Score);
      const s2 = editT2Score.trim() === "" ? null : Number(editT2Score);
      return apiFetch(`/api/sessions/${session.id}/matches/${editingMatch.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          version: editingMatch.version,
          status: editStatus,
          team1Score: s1,
          team2Score: s2,
        }),
      });
    },
    onSuccess: () => {
      setPanelError(null);
      setEditingMatch(null);
      invalidateAll();
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409) {
        setEditingMatch(null);
        onConflict(err.message);
      } else {
        setPanelError(
          err instanceof ClientApiError ? err.message : "Failed to update match",
        );
      }
    },
  });

  const openRecordModal = () => {
    setPanelError(null);
    setCourtId(courts[0]?.id ?? "");
    const checked = participants.filter(
      (p) => p.attendanceStatus === "checked_in",
    );
    const pool = checked.length >= 4 ? checked : participants;
    setT1p1(pool[0]?.playerId ?? "");
    setT1p2(pool[1]?.playerId ?? "");
    setT2p1(pool[2]?.playerId ?? "");
    setT2p2(pool[3]?.playerId ?? "");
    setRecordOpen(true);
  };

  const openScoreModal = (m: MatchDto) => {
    setPanelError(null);
    setEditingMatch(m);
    setEditStatus(m.status === "scheduled" ? "completed" : m.status);
    setEditT1Score(m.team1Score !== null ? String(m.team1Score) : "11");
    setEditT2Score(m.team2Score !== null ? String(m.team2Score) : "7");
  };

  const matches = matchesData?.matches ?? [];
  const pickedIds = new Set([t1p1, t1p2, t2p1, t2p2].filter(Boolean));

  return (
    <div className="space-y-4">
      {panelError ? (
        <div className="font-mono-tech border border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          {panelError}
        </div>
      ) : null}

      {/* Match History Dropdown (default hidden) + Record Manual Match */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowMatchHistory((prev) => !prev)}
            aria-expanded={showMatchHistory}
            className="font-mono-tech flex flex-1 cursor-pointer items-center justify-between gap-2 border border-[#dde1e7] bg-white/90 px-4 py-3 text-left text-xs font-semibold tracking-[0.14em] text-[#0b0c0f] uppercase transition hover:border-[#0b0c0f]/45 hover:bg-white"
          >
            <span className="flex items-center gap-2">
              {showMatchHistory ? (
                <ChevronDown className="h-4 w-4 text-[#5c6370]" />
              ) : (
                <ChevronRight className="h-4 w-4 text-[#5c6370]" />
              )}
              // RECORDED MATCH HISTORY ({matches.length})
            </span>
            <span className="text-[10px] text-[#5c6370]">
              {showMatchHistory ? "HIDE" : "SHOW"}
            </span>
          </button>

          {!isClosed ? (
            <TechButton
              variant="solid"
              disabled={courts.length === 0 || participants.length < 4}
              onClick={openRecordModal}
            >
              <Plus className="h-3.5 w-3.5" />
              RECORD MANUAL MATCH
            </TechButton>
          ) : null}
        </div>

        {!showMatchHistory ? null : matchesLoading ? (
          <div className="font-mono-tech py-6 text-center text-xs text-[#5c6370]">
            // LOADING MATCHES...
          </div>
        ) : matches.length === 0 ? (
          <TechBracketBox className="p-6 text-center">
            <p className="font-mono-tech text-xs text-[#5c6370]">
              No matches recorded yet. Record a manual match above or generate
              rotations in Milestone 5.
            </p>
          </TechBracketBox>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {matches.map((m) => {
              const t1 = m.players.filter((p) => p.teamNumber === 1);
              const t2 = m.players.filter((p) => p.teamNumber === 2);
              return (
                <TechBracketBox key={m.id} className="space-y-3 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-mono-tech text-xs font-semibold">
                      MATCH #{m.matchNumber} · {m.courtName}
                    </div>
                    <StatusBadge
                      status={m.status === "completed" ? "paid" : "open"}
                      label={m.status}
                    />
                  </div>

                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-y border-[#dde1e7] py-2.5 text-sm">
                    <div>
                      <div className="font-mono-tech text-[9px] text-[#5c6370] uppercase">
                        TEAM 1 {m.winnerTeam === 1 ? "★ WIN" : ""}
                      </div>
                      <div className="font-medium">
                        {t1.map((p) => p.fullName).join(" & ")}
                      </div>
                    </div>

                    <div className="font-mono-tech border border-[#dde1e7] bg-white px-2.5 py-1 text-sm font-bold">
                      {m.team1Score !== null && m.team2Score !== null
                        ? `${m.team1Score} : ${m.team2Score}`
                        : "VS"}
                    </div>

                    <div className="text-right">
                      <div className="font-mono-tech text-[9px] text-[#5c6370] uppercase">
                        TEAM 2 {m.winnerTeam === 2 ? "★ WIN" : ""}
                      </div>
                      <div className="font-medium">
                        {t2.map((p) => p.fullName).join(" & ")}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono-tech text-[#5c6370]">
                      BY: {m.recordedByName ?? "Host"} · v{m.version}
                    </span>
                    {!isClosed ? (
                      <TechButton
                        size="sm"
                        variant="bracket"
                        onClick={() => openScoreModal(m)}
                      >
                        <Trophy className="h-3 w-3" />
                        UPDATE SCORE
                      </TechButton>
                    ) : null}
                  </div>
                </TechBracketBox>
              );
            })}
          </div>
        )}
      </div>

      {/* Record Manual Match Modal */}
      <Modal
        open={recordOpen}
        onClose={() => setRecordOpen(false)}
        overline="MANUAL MATCH"
        title="Record Doubles Match"
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                COURT
              </label>
              <select
                value={courtId}
                onChange={(e) => setCourtId(e.target.value)}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-2.5 py-2 text-xs"
              >
                {courts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                STATUS
              </label>
              <select
                value={matchStatus}
                onChange={(e) =>
                  setMatchStatus(e.target.value as "completed" | "in_progress")
                }
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-2.5 py-2 text-xs"
              >
                <option value="completed">Completed</option>
                <option value="in_progress">In Progress</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {(
              [
                ["TEAM 1 — PLAYER 1", t1p1, setT1p1],
                ["TEAM 1 — PLAYER 2", t1p2, setT1p2],
                ["TEAM 2 — PLAYER 1", t2p1, setT2p1],
                ["TEAM 2 — PLAYER 2", t2p2, setT2p2],
              ] as const
            ).map(([label, val, setter]) => (
              <div key={label}>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  {label}
                </label>
                <select
                  value={val}
                  onChange={(e) => setter(e.target.value)}
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-2.5 py-2 text-xs"
                >
                  <option value="">-- Select player --</option>
                  {participants.map((p) => (
                    <option
                      key={p.playerId}
                      value={p.playerId}
                      disabled={
                        pickedIds.has(p.playerId) && val !== p.playerId
                      }
                    >
                      {p.player.fullName} ({p.attendanceStatus})
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          {matchStatus === "completed" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  TEAM 1 SCORE (OPT)
                </label>
                <input
                  type="number"
                  value={t1Score}
                  onChange={(e) => setT1Score(e.target.value)}
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  TEAM 2 SCORE (OPT)
                </label>
                <input
                  type="number"
                  value={t2Score}
                  onChange={(e) => setT2Score(e.target.value)}
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-1.5 text-xs"
                />
              </div>
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <TechButton variant="ghost" onClick={() => setRecordOpen(false)}>
              CANCEL
            </TechButton>
            <TechButton
              variant="solid"
              disabled={pickedIds.size !== 4 || createMatchMutation.isPending}
              onClick={() => createMatchMutation.mutate()}
            >
              SAVE MATCH
            </TechButton>
          </div>
        </div>
      </Modal>

      {/* Edit Score Modal */}
      <Modal
        open={Boolean(editingMatch)}
        onClose={() => setEditingMatch(null)}
        overline={`MATCH #${editingMatch?.matchNumber ?? ""} · v${editingMatch?.version ?? ""}`}
        title="Update Match Status & Score"
      >
        <div className="space-y-4">
          <div>
            <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
              STATUS
            </label>
            <select
              value={editStatus}
              onChange={(e) =>
                setEditStatus(
                  e.target.value as
                    | "scheduled"
                    | "in_progress"
                    | "completed"
                    | "cancelled",
                )
              }
              className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
            >
              <option value="scheduled">Scheduled</option>
              <option value="in_progress">In Progress</option>
              <option value="completed">Completed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                TEAM 1 SCORE
              </label>
              <input
                type="number"
                value={editT1Score}
                onChange={(e) => setEditT1Score(e.target.value)}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                TEAM 2 SCORE
              </label>
              <input
                type="number"
                value={editT2Score}
                onChange={(e) => setEditT2Score(e.target.value)}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <TechButton variant="ghost" onClick={() => setEditingMatch(null)}>
              CANCEL
            </TechButton>
            <TechButton
              variant="solid"
              disabled={updateMatchMutation.isPending}
              onClick={() => updateMatchMutation.mutate()}
            >
              SAVE RESULT
            </TechButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
