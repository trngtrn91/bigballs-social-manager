"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, GitMerge } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { SexBadge, SkillTierBadge } from "@/components/players/SkillTierPicker";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import {
  ClientApiError,
  apiFetch,
  formatTimeShort,
  formatVnd,
} from "@/lib/api/client";
import type {
  PlayerSex,
  PlayerSkillTier,
  SessionDto,
  SessionStatus,
} from "@/types/api";

interface MergePreviewResponse {
  sourceSession: {
    id: string;
    name: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    ticketPrice: number;
    status: SessionStatus;
    reclubMeetCode: string | null;
  };
  targetSession: {
    id: string;
    name: string;
    endTime: string;
    maxCapacity: number;
    activeCount: number;
  };
  newPlayersCount: number;
  overlapPlayersCount: number;
  incomingCheckedInCount: number;
  sourceInProgressMatchesCount: number;
  projectedTotalPlayers: number;
  projectedMaxCapacity: number;
  projectedEndTime: string;
  newPlayersPreview: Array<{
    playerId: string;
    fullName: string;
    attendanceStatus: string;
    sex: PlayerSex | null;
    skillTier: PlayerSkillTier;
    isMember: boolean;
  }>;
}

interface MergeResultResponse {
  addedCount: number;
  overlapCount: number;
  promotedCheckInCount: number;
  closedSource: boolean;
  targetEndTime: string;
  targetMaxCapacity: number;
}

export function MergeSessionModal({
  open,
  onClose,
  targetSession,
}: {
  open: boolean;
  onClose: () => void;
  targetSession: SessionDto;
}) {
  const queryClient = useQueryClient();
  const [sourceSessionId, setSourceSessionId] = useState("");
  const [closeSourceSession, setCloseSourceSession] = useState(true);
  const [extendSchedule, setExtendSchedule] = useState(true);
  const [checkInAllIncoming, setCheckInAllIncoming] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { data: sessionsData, isLoading: sessionsLoading } = useQuery({
    queryKey: ["sessions", "for-merge", targetSession.id],
    queryFn: () => apiFetch<{ sessions: SessionDto[] }>("/api/sessions"),
    enabled: open,
  });

  const candidateSessions = useMemo(() => {
    const list = (sessionsData?.sessions ?? []).filter(
      (s) => s.id !== targetSession.id && s.status !== "closed",
    );
    return [...list].sort((a, b) => {
      const aSameDate = a.sessionDate === targetSession.sessionDate ? 0 : 1;
      const bSameDate = b.sessionDate === targetSession.sessionDate ? 0 : 1;
      if (aSameDate !== bSameDate) return aSameDate - bSameDate;
      return a.startTime.localeCompare(b.startTime);
    });
  }, [sessionsData, targetSession.id, targetSession.sessionDate]);

  useEffect(() => {
    if (!open) {
      setSourceSessionId("");
      setCloseSourceSession(true);
      setExtendSchedule(true);
      setCheckInAllIncoming(false);
      setErrorMsg(null);
      return;
    }
    if (!sourceSessionId && candidateSessions.length > 0) {
      setSourceSessionId(candidateSessions[0].id);
    }
  }, [open, sourceSessionId, candidateSessions]);

  const { data: preview, isLoading: previewLoading } = useQuery({
    queryKey: ["session", targetSession.id, "merge-preview", sourceSessionId],
    queryFn: () =>
      apiFetch<MergePreviewResponse>(
        `/api/sessions/${targetSession.id}/merge?sourceSessionId=${encodeURIComponent(sourceSessionId)}`,
      ),
    enabled: open && Boolean(sourceSessionId),
  });

  useEffect(() => {
    if (preview && preview.sourceInProgressMatchesCount > 0) {
      setCloseSourceSession(false);
    }
  }, [preview]);

  const mergeMutation = useMutation({
    mutationFn: () =>
      apiFetch<MergeResultResponse>(`/api/sessions/${targetSession.id}/merge`, {
        method: "POST",
        body: JSON.stringify({
          sourceSessionId,
          closeSourceSession,
          extendSchedule,
          checkInAllIncoming,
        }),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      void queryClient.invalidateQueries({
        queryKey: ["session", targetSession.id],
      });
      void queryClient.invalidateQueries({
        queryKey: ["session", targetSession.id, "participants"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["session", targetSession.id, "stats"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["session", targetSession.id, "queues"],
      });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
      onClose();
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ClientApiError ? err.message : "Failed to merge session",
      );
    },
  });

  const hasLiveSourceMatches = (preview?.sourceInProgressMatchesCount ?? 0) > 0;

  return (
    <Modal
      open={open}
      onClose={onClose}
      overline="COMBINE WORKSPACES"
      title={`Merge Another Session into "${targetSession.name}"`}
      maxWidthClass="max-w-xl"
    >
      <div className="space-y-4">
        <p className="font-mono-tech text-xs leading-relaxed text-[#5c6370]">
          Pull all active players from another session (e.g. a 1:30 PM slot)
          into this workspace so everyone shares one Checked-In pool and 6-queue
          rack. Overlapping players are deduplicated automatically.
        </p>

        {errorMsg ? (
          <div className="font-mono-tech border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {errorMsg}
          </div>
        ) : null}

        <div>
          <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
            // SOURCE SESSION TO PULL PLAYERS FROM
          </label>
          {sessionsLoading ? (
            <div className="font-mono-tech mt-2 text-xs text-[#5c6370]">
              Loading sessions...
            </div>
          ) : candidateSessions.length === 0 ? (
            <div className="font-mono-tech mt-2 border border-[#dde1e7] bg-[#f4f5f7] px-3 py-3 text-xs text-[#5c6370]">
              No other open, draft, or in-progress sessions available to merge.
            </div>
          ) : (
            <select
              value={sourceSessionId}
              onChange={(e) => {
                setSourceSessionId(e.target.value);
                setErrorMsg(null);
              }}
              className="font-mono-tech mt-1.5 min-h-[40px] w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs text-[#0b0c0f]"
            >
              {candidateSessions.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.status.toUpperCase()}] {s.sessionDate}{" "}
                  {formatTimeShort(s.startTime)}–{formatTimeShort(s.endTime)} ·{" "}
                  {s.name} ({s.participantCount ?? 0} players ·{" "}
                  {formatVnd(s.ticketPrice)})
                </option>
              ))}
            </select>
          )}
        </div>

        {sourceSessionId && previewLoading ? (
          <div className="font-mono-tech py-4 text-center text-xs text-[#5c6370]">
            Calculating merge preview...
          </div>
        ) : null}

        {preview ? (
          <div className="space-y-4">
            {hasLiveSourceMatches ? (
              <div className="flex items-start gap-2 border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  Source session still has{" "}
                  <strong>{preview.sourceInProgressMatchesCount}</strong> live{" "}
                  {preview.sourceInProgressMatchesCount === 1
                    ? "match"
                    : "matches"}{" "}
                  in progress. Finish or cancel those matches first before
                  closing it, or keep it open while pooling players here.
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <TechBracketBox className="p-2.5">
                <div className="font-mono-tech text-[9px] text-[#5c6370] uppercase">
                  NEW PLAYERS
                </div>
                <div className="mt-0.5 text-lg font-bold text-cyan-700">
                  +{preview.newPlayersCount}
                </div>
              </TechBracketBox>
              <TechBracketBox className="p-2.5">
                <div className="font-mono-tech text-[9px] text-[#5c6370] uppercase">
                  OVERLAP SKIP
                </div>
                <div className="mt-0.5 text-lg font-bold text-[#0b0c0f]">
                  {preview.overlapPlayersCount}
                </div>
              </TechBracketBox>
              <TechBracketBox className="p-2.5">
                <div className="font-mono-tech text-[9px] text-[#5c6370] uppercase">
                  TOTAL ROSTER
                </div>
                <div className="mt-0.5 text-lg font-bold text-[#0b0c0f]">
                  {preview.projectedTotalPlayers}
                </div>
              </TechBracketBox>
              <TechBracketBox className="p-2.5">
                <div className="font-mono-tech text-[9px] text-[#5c6370] uppercase">
                  NEW END TIME
                </div>
                <div className="mt-0.5 text-lg font-bold text-violet-700">
                  {formatTimeShort(preview.projectedEndTime)}
                </div>
              </TechBracketBox>
            </div>

            {preview.newPlayersPreview.length > 0 ? (
              <div className="space-y-1.5">
                <div className="font-mono-tech text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                  INCOMING PLAYERS ({preview.newPlayersPreview.length})
                </div>
                <div className="max-h-40 space-y-1 overflow-y-auto border border-[#dde1e7] bg-[#f8f9fb] p-2">
                  {preview.newPlayersPreview.map((p) => (
                    <div
                      key={p.playerId}
                      className="flex items-center justify-between gap-2 border border-[#dde1e7] bg-white px-2.5 py-1.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <PlayerAvatar
                          avatarUrl={null}
                          fullName={p.fullName}
                          sex={p.sex}
                          size="sm"
                        />
                        <span className="truncate font-semibold text-[#0b0c0f]">
                          {p.fullName}
                        </span>
                        <SexBadge sex={p.sex} />
                        <SkillTierBadge tier={p.skillTier} compact />
                      </div>
                      <StatusBadge
                        status={
                          p.attendanceStatus === "checked_in"
                            ? "paid"
                            : p.attendanceStatus === "absent"
                              ? "unpaid"
                              : "draft"
                        }
                        label={p.attendanceStatus.replace(/_/g, " ")}
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="font-mono-tech border border-[#dde1e7] bg-[#f4f5f7] px-3 py-2 text-xs text-[#5c6370]">
                All players from the source session are already in this
                session.
              </div>
            )}

            <div className="space-y-1.5 border-t border-[#dde1e7] pt-3">
              <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-[#0b0c0f]">
                <input
                  type="checkbox"
                  checked={closeSourceSession}
                  disabled={hasLiveSourceMatches}
                  onChange={(e) => setCloseSourceSession(e.target.checked)}
                />
                <span>
                  Close source session after merging (keeps 1 active workspace)
                </span>
              </label>

              <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-[#0b0c0f]">
                <input
                  type="checkbox"
                  checked={extendSchedule}
                  onChange={(e) => setExtendSchedule(e.target.checked)}
                />
                <span>
                  Extend end time &amp; court windows to{" "}
                  {formatTimeShort(preview.projectedEndTime)} if source ends
                  later
                </span>
              </label>

              <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-[#0b0c0f]">
                <input
                  type="checkbox"
                  checked={checkInAllIncoming}
                  onChange={(e) => setCheckInAllIncoming(e.target.checked)}
                />
                <span>
                  Auto check-in all incoming players immediately (ready for
                  queues)
                </span>
              </label>
            </div>
          </div>
        ) : null}

        <div className="flex justify-end gap-2 pt-2">
          <TechButton variant="ghost" onClick={onClose}>
            CANCEL
          </TechButton>
          <TechButton
            variant="solid"
            disabled={
              !sourceSessionId ||
              previewLoading ||
              mergeMutation.isPending ||
              candidateSessions.length === 0
            }
            onClick={() => mergeMutation.mutate()}
          >
            <GitMerge className="h-3.5 w-3.5" />
            {mergeMutation.isPending ? "MERGING..." : "MERGE INTO THIS SESSION"}
          </TechButton>
        </div>
      </div>
    </Modal>
  );
}
