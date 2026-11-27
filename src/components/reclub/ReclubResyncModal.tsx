"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Lock, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { SexBadge } from "@/components/players/SkillTierPicker";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { ClientApiError, apiFetch, formatVnd } from "@/lib/api/client";
import type { ReclubResyncPreviewDto } from "@/types/api";

interface AdditionResolution {
  selected: boolean;
  action: "create_new" | "link_existing" | "skip";
  existingPlayerId: string;
}

export function ReclubResyncModal({
  open,
  onClose,
  sessionId,
  sessionVersion,
  onConflict,
}: {
  open: boolean;
  onClose: () => void;
  sessionId: string;
  sessionVersion: number;
  onConflict: (msg: string) => void;
}) {
  const queryClient = useQueryClient();

  const [preview, setPreview] = useState<ReclubResyncPreviewDto | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [addRes, setAddRes] = useState<Record<string, AdditionResolution>>({});
  const [selectedRemovals, setSelectedRemovals] = useState<Record<string, boolean>>({});
  const [selectedMeta, setSelectedMeta] = useState<Record<string, boolean>>({});
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const previewMutation = useMutation({
    mutationFn: () =>
      apiFetch<ReclubResyncPreviewDto>(
        `/api/sessions/${sessionId}/reclub-resync/preview`,
        { method: "POST" },
      ),
    onSuccess: (data) => {
      setErrorMsg(null);
      setDoneMsg(null);
      setPreview(data);

      const nextAdd: Record<string, AdditionResolution> = {};
      for (const p of data.newParticipants) {
        if (p.matchStatus === "exact_reclub_match" && p.matchedPlayer) {
          nextAdd[p.key] = {
            selected: true,
            action: "link_existing",
            existingPlayerId: p.matchedPlayer.id,
          };
        } else if (p.matchStatus === "possible_duplicate" && p.candidates[0]) {
          nextAdd[p.key] = {
            selected: true,
            action: "create_new",
            existingPlayerId: p.candidates[0].id,
          };
        } else {
          nextAdd[p.key] = {
            selected: p.matchStatus !== "invalid",
            action: p.matchStatus === "invalid" ? "skip" : "create_new",
            existingPlayerId: "",
          };
        }
      }
      setAddRes(nextAdd);

      const nextRem: Record<string, boolean> = {};
      for (const d of data.missingParticipants) {
        nextRem[d.participantId] = false;
      }
      setSelectedRemovals(nextRem);

      const nextMeta: Record<string, boolean> = {};
      for (const m of data.metadataDiffs) {
        nextMeta[m.field] = false;
      }
      setSelectedMeta(nextMeta);
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ClientApiError ? err.message : "Failed to load Reclub diff",
      );
    },
  });

  useEffect(() => {
    if (open) {
      previewMutation.mutate();
    } else {
      setPreview(null);
      setErrorMsg(null);
      setDoneMsg(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, sessionId]);

  const commitMutation = useMutation({
    mutationFn: () => {
      if (!preview) throw new Error("No preview loaded");

      const additions = preview.newParticipants.map((p) => {
        const res = addRes[p.key];
        const action = !res || !res.selected ? "skip" : res.action;
        return {
          key: p.key,
          action,
          existingPlayerId:
            action === "link_existing" ? res?.existingPlayerId || null : null,
          fullName: p.fullName,
          reclubId: p.reclubId,
          sex: p.sex,
          avatarUrl: p.avatarUrl,
          reclubCheckedIn: p.reclubTags.some(
            (t) => t.trim().toLowerCase() === "checked_in",
          ),
          notes: p.notes,
        };
      });

      const removalParticipantIds = preview.missingParticipants
        .filter((d) => d.canRemove && selectedRemovals[d.participantId])
        .map((d) => d.participantId);

      const attendanceCheckInParticipantIds = (
        preview.attendanceCheckIns ?? []
      ).map((c) => c.participantId);

      const profileBackfills = (preview.profileBackfills ?? []).map((bf) => ({
        playerId: bf.playerId,
        avatarUrl: bf.avatarUrl,
        sex: bf.sex,
      }));

      const metadataUpdates: Record<string, string | number> = {};
      for (const diff of preview.metadataDiffs) {
        if (selectedMeta[diff.field]) {
          metadataUpdates[diff.field] = diff.reclubValue;
        }
      }

      return apiFetch<{
        summary: {
          addedCount: number;
          removedCount: number;
          checkedInCount?: number;
          profileUpdatedCount?: number;
          metadataUpdatedFields: string[];
        };
      }>(`/api/sessions/${sessionId}/reclub-resync/commit`, {
        method: "POST",
        body: JSON.stringify({
          version: preview.session.version ?? sessionVersion,
          additions,
          removalParticipantIds,
          attendanceCheckInParticipantIds,
          profileBackfills,
          metadataUpdates:
            Object.keys(metadataUpdates).length > 0 ? metadataUpdates : undefined,
        }),
      });
    },
    onSuccess: (res) => {
      setErrorMsg(null);
      setDoneMsg(
        `Synced: +${res.summary.addedCount} added, -${res.summary.removedCount} removed${
          (res.summary.checkedInCount ?? 0) > 0
            ? `, ${res.summary.checkedInCount} checked in`
            : ""
        }${
          (res.summary.profileUpdatedCount ?? 0) > 0
            ? `, ${res.summary.profileUpdatedCount} profiles updated`
            : ""
        }${
          res.summary.metadataUpdatedFields.length > 0
            ? `, updated ${res.summary.metadataUpdatedFields.join(", ")}`
            : ""
        }.`,
      );
      void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
      void queryClient.invalidateQueries({
        queryKey: ["session", sessionId, "participants"],
      });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409) {
        onClose();
        onConflict(err.message);
      } else {
        setErrorMsg(
          err instanceof ClientApiError ? err.message : "Re-sync failed",
        );
      }
    },
  });

  const formatDiffVal = (field: string, val: string | number) =>
    field === "ticketPrice" ? formatVnd(Number(val)) : String(val);

  return (
    <Modal
      open={open}
      onClose={onClose}
      overline="RECLUB LIVE DIFF"
      title="Re-sync Roster & Details from Reclub"
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        {errorMsg ? (
          <div className="font-mono-tech border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {errorMsg}
          </div>
        ) : null}

        {doneMsg ? (
          <div className="flex items-center justify-between gap-3 border border-emerald-300 bg-emerald-50 p-3 text-emerald-900">
            <span className="font-mono-tech flex items-center gap-2 text-xs">
              <CheckCircle2 className="h-4 w-4" />
              {doneMsg}
            </span>
            <TechButton size="sm" variant="solid" onClick={onClose}>
              DONE
            </TechButton>
          </div>
        ) : null}

        {previewMutation.isPending && !preview ? (
          <div className="font-mono-tech py-10 text-center text-xs text-[#5c6370]">
            // FETCHING LATEST ROSTER FROM RECLUB...
          </div>
        ) : null}

        {preview && !doneMsg ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dde1e7] pb-3">
              <div className="font-mono-tech text-xs text-[#5c6370]">
                MEET {preview.reclubMeet.reclubMeetCode} ·{" "}
                {preview.alreadyEnrolledCount} ALREADY ENROLLED
              </div>
              <TechButton
                size="sm"
                variant="bracket"
                disabled={previewMutation.isPending}
                onClick={() => previewMutation.mutate()}
              >
                <RefreshCw className="h-3 w-3" />
                REFRESH
              </TechButton>
            </div>

            {preview.warnings.length > 0 ? (
              <div className="font-mono-tech flex items-start gap-2 border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>{preview.warnings.join(" ")}</div>
              </div>
            ) : null}

            {/* 1. New RSVPs */}
            <TechBracketBox className="overflow-hidden">
              <div className="font-mono-tech border-b border-[#dde1e7] bg-[#f4f5f7] px-4 py-2 text-[11px] font-semibold uppercase">
                1. NEW CONFIRMED PLAYERS ON RECLUB ({preview.newParticipants.length})
              </div>
              {preview.newParticipants.length === 0 ? (
                <div className="font-mono-tech px-4 py-3 text-xs text-[#5c6370]">
                  No new confirmed players since last sync.
                </div>
              ) : (
                <div className="max-h-56 divide-y divide-[#dde1e7] overflow-y-auto text-xs">
                  {preview.newParticipants.map((p) => {
                    const res = addRes[p.key] ?? {
                      selected: true,
                      action: "create_new",
                      existingPlayerId: "",
                    };
                    const pool = p.matchedPlayer ? [p.matchedPlayer] : p.candidates;
                    return (
                      <div
                        key={p.key}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                      >
                        <label className="flex cursor-pointer items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={res.selected}
                            onChange={(e) =>
                              setAddRes((prev) => ({
                                ...prev,
                                [p.key]: { ...res, selected: e.target.checked },
                              }))
                            }
                          />
                          <div>
                            <div className="flex items-center gap-1.5 font-medium">
                              <PlayerAvatar
                                avatarUrl={p.avatarUrl}
                                fullName={p.fullName}
                                sex={p.sex}
                                size="sm"
                              />
                              <span>{p.fullName}</span>
                              <SexBadge sex={p.sex} />
                              {p.isHost ? <StatusBadge status="host" label="HOST" /> : null}
                              {p.participantKind === "plus_one" ? (
                                <StatusBadge status="plus_one" label="+1" />
                              ) : null}
                              {p.reclubTags.some(
                                (t) => t.trim().toLowerCase() === "checked_in",
                              ) ? (
                                <StatusBadge status="paid" label="CHECKED IN" />
                              ) : null}
                              <StatusBadge status={p.matchStatus} />
                            </div>
                            <div className="font-mono-tech text-[10px] text-[#5c6370]">
                              {p.reclubId ?? "Guest"}
                              {p.notes ? ` · ${p.notes}` : ""}
                            </div>
                          </div>
                        </label>

                        <div className="flex items-center gap-2">
                          <select
                            disabled={!res.selected}
                            value={res.action}
                            onChange={(e) =>
                              setAddRes((prev) => ({
                                ...prev,
                                [p.key]: {
                                  ...res,
                                  action: e.target.value as AdditionResolution["action"],
                                  existingPlayerId:
                                    e.target.value === "link_existing" &&
                                    !res.existingPlayerId
                                      ? (pool[0]?.id ?? "")
                                      : res.existingPlayerId,
                                },
                              }))
                            }
                            className="font-mono-tech border border-[#dde1e7] bg-white px-2 py-1 text-[11px]"
                          >
                            <option value="create_new">Create New</option>
                            {pool.length > 0 ? (
                              <option value="link_existing">Link Existing</option>
                            ) : null}
                            <option value="skip">Skip</option>
                          </select>
                          {res.selected &&
                          res.action === "link_existing" &&
                          pool.length > 0 ? (
                            <select
                              value={res.existingPlayerId}
                              onChange={(e) =>
                                setAddRes((prev) => ({
                                  ...prev,
                                  [p.key]: {
                                    ...res,
                                    existingPlayerId: e.target.value,
                                  },
                                }))
                              }
                              className="font-mono-tech border border-cyan-300 bg-cyan-50/50 px-2 py-1 text-[10px]"
                            >
                              {pool.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.fullName}
                                </option>
                              ))}
                            </select>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </TechBracketBox>

            {/* 2. Dropouts */}
            <TechBracketBox className="overflow-hidden">
              <div className="font-mono-tech border-b border-[#dde1e7] bg-[#f4f5f7] px-4 py-2 text-[11px] font-semibold uppercase">
                2. MISSING FROM RECLUB — POTENTIAL DROPOUTS (
                {preview.missingParticipants.length})
              </div>
              {preview.missingParticipants.length === 0 ? (
                <div className="font-mono-tech px-4 py-3 text-xs text-[#5c6370]">
                  All active BigBalls players are still confirmed on Reclub.
                </div>
              ) : (
                <div className="max-h-48 divide-y divide-[#dde1e7] overflow-y-auto text-xs">
                  {preview.missingParticipants.map((d) => (
                    <div
                      key={d.participantId}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5"
                    >
                      <label
                        className={`flex items-center gap-2.5 ${
                          d.canRemove ? "cursor-pointer" : "opacity-65"
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!d.canRemove}
                          checked={Boolean(selectedRemovals[d.participantId])}
                          onChange={(e) =>
                            setSelectedRemovals((prev) => ({
                              ...prev,
                              [d.participantId]: e.target.checked,
                            }))
                          }
                        />
                        <div>
                          <div className="font-medium text-[#0b0c0f]">
                            {d.fullName}
                          </div>
                          <div className="font-mono-tech text-[10px] text-[#5c6370]">
                            Check to remove from session roster
                          </div>
                        </div>
                      </label>

                      {!d.canRemove ? (
                        <div className="font-mono-tech flex items-center gap-1 text-[10px] text-amber-800">
                          <Lock className="h-3 w-3" />
                          <span>LOCKED: {d.lockReasons.join(", ").toUpperCase()}</span>
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </TechBracketBox>

            {/* 3. Opt-in Metadata Diff */}
            {preview.metadataDiffs.length > 0 ? (
              <TechBracketBox className="overflow-hidden">
                <div className="font-mono-tech border-b border-[#dde1e7] bg-[#f4f5f7] px-4 py-2 text-[11px] font-semibold uppercase">
                  3. SESSION DETAILS CHANGED ON RECLUB (OPT-IN)
                </div>
                <div className="divide-y divide-[#dde1e7] text-xs">
                  {preview.metadataDiffs.map((diff) => (
                    <label
                      key={diff.field}
                      className="flex cursor-pointer items-center justify-between gap-3 px-4 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={Boolean(selectedMeta[diff.field])}
                          onChange={(e) =>
                            setSelectedMeta((prev) => ({
                              ...prev,
                              [diff.field]: e.target.checked,
                            }))
                          }
                        />
                        <span className="font-mono-tech text-[11px] font-semibold uppercase">
                          {diff.label}
                        </span>
                      </div>
                      <div className="font-mono-tech text-[11px]">
                        <span className="text-[#5c6370] line-through">
                          {formatDiffVal(diff.field, diff.currentValue)}
                        </span>{" "}
                        →{" "}
                        <span className="font-semibold text-cyan-700">
                          {formatDiffVal(diff.field, diff.reclubValue)}
                        </span>
                      </div>
                    </label>
                  ))}
                </div>
              </TechBracketBox>
            ) : null}

            {(preview.attendanceCheckIns?.length ?? 0) > 0 ? (
              <div className="font-mono-tech border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-[11px] text-emerald-900">
                RECLUB CHECK-INS: {preview.attendanceCheckIns!.length} pending
                player{preview.attendanceCheckIns!.length === 1 ? "" : "s"}{" "}
                checked in on Reclub (
                {preview.attendanceCheckIns!
                  .slice(0, 5)
                  .map((c) => c.fullName)
                  .join(", ")}
                {preview.attendanceCheckIns!.length > 5
                  ? `, +${preview.attendanceCheckIns!.length - 5} more`
                  : ""}
                ) will be marked Checked In on apply.
              </div>
            ) : null}

            {(preview.profileBackfills?.length ?? 0) > 0 ? (
              <div className="font-mono-tech border border-cyan-300 bg-cyan-50 px-4 py-2.5 text-[11px] text-cyan-900">
                RECLUB PROFILE SYNC: {preview.profileBackfills!.length} enrolled
                player{preview.profileBackfills!.length === 1 ? "" : "s"} will
                receive updated Reclub profile photo / sex on apply.
              </div>
            ) : null}

            <div className="flex justify-end gap-2 pt-2">
              <TechButton variant="ghost" onClick={onClose}>
                CANCEL
              </TechButton>
              <TechButton
                variant="solid"
                disabled={commitMutation.isPending}
                onClick={() => commitMutation.mutate()}
              >
                {commitMutation.isPending ? "SYNCING..." : "APPLY RE-SYNC"}
              </TechButton>
            </div>
          </>
        ) : null}
      </div>
    </Modal>
  );
}
