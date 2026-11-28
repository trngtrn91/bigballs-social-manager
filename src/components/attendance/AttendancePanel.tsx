"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Pause, Play, Plus, Trash2, UserX } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { SexBadge, SkillTierPicker } from "@/components/players/SkillTierPicker";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { ClientApiError, apiFetch, formatVnd } from "@/lib/api/client";
import type {
  PlayerSkillTier,
  SessionDto,
  SessionParticipantDto,
} from "@/types/api";

export function AttendancePanel({
  session,
  participants,
  onOpenRegister,
  onConflict,
}: {
  session: SessionDto;
  participants: SessionParticipantDto[];
  onOpenRegister: () => void;
  onConflict: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const isClosed = session.status === "closed";
  const [panelError, setPanelError] = useState<string | null>(null);

  const registeredCount = participants.length;
  const checkedInCount = participants.filter(
    (p) => p.attendanceStatus === "checked_in",
  ).length;
  const absentCount = participants.filter(
    (p) => p.attendanceStatus === "absent",
  ).length;
  const walkInCount = participants.filter(
    (p) => p.registrationStatus === "walk_in",
  ).length;

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ["session", session.id] });
    void queryClient.invalidateQueries({
      queryKey: ["session", session.id, "participants"],
    });
    void queryClient.invalidateQueries({
      queryKey: ["session", session.id, "stats"],
    });
  };

  const updateSkillTierMutation = useMutation({
    mutationFn: ({
      playerId,
      skillTier,
    }: {
      playerId: string;
      skillTier: PlayerSkillTier;
    }) =>
      apiFetch(`/api/players/${playerId}`, {
        method: "PATCH",
        body: JSON.stringify({ skillTier }),
      }),
    onSuccess: () => {
      setPanelError(null);
      void queryClient.invalidateQueries({
        queryKey: ["session", session.id, "participants"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["session", session.id, "stats"],
      });
      void queryClient.invalidateQueries({ queryKey: ["players"] });
    },
    onError: (err) => {
      setPanelError(
        err instanceof ClientApiError ? err.message : "Failed to update skill color",
      );
    },
  });

  const updateMutation = useMutation({
    mutationFn: (payload: {
      participantId: string;
      version: number;
      attendanceStatus?: "pending" | "checked_in" | "absent";
      pausedForRotation?: boolean;
    }) => {
      const { participantId, ...body } = payload;
      return apiFetch(
        `/api/sessions/${session.id}/participants/${participantId}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        },
      );
    },
    onSuccess: () => {
      setPanelError(null);
      invalidate();
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409) {
        onConflict(err.message);
      } else {
        setPanelError(
          err instanceof ClientApiError ? err.message : "Attendance update failed",
        );
      }
    },
  });

  const removeMutation = useMutation({
    mutationFn: (participantId: string) =>
      apiFetch(`/api/sessions/${session.id}/participants/${participantId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setPanelError(null);
      invalidate();
    },
    onError: (err) => {
      setPanelError(
        err instanceof ClientApiError ? err.message : "Failed to remove player",
      );
    },
  });

  return (
    <div className="space-y-4">
      {/* Mini Telemetry Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <TechBracketBox className="p-3.5">
          <div className="font-mono-tech text-[10px] text-[#5c6370] uppercase">
            REGISTERED
          </div>
          <div className="mt-1 text-xl font-bold">
            {registeredCount} / {session.maxCapacity}
          </div>
        </TechBracketBox>
        <TechBracketBox className="p-3.5">
          <div className="font-mono-tech text-[10px] text-emerald-700 uppercase">
            CHECKED IN
          </div>
          <div className="mt-1 text-xl font-bold text-emerald-700">
            {checkedInCount}
          </div>
        </TechBracketBox>
        <TechBracketBox className="p-3.5">
          <div className="font-mono-tech text-[10px] text-rose-700 uppercase">
            ABSENT
          </div>
          <div className="mt-1 text-xl font-bold text-rose-700">
            {absentCount}
          </div>
        </TechBracketBox>
        <TechBracketBox className="p-3.5">
          <div className="font-mono-tech text-[10px] text-cyan-700 uppercase">
            WALK-IN
          </div>
          <div className="mt-1 text-xl font-bold text-cyan-700">
            {walkInCount}
          </div>
        </TechBracketBox>
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="font-mono-tech text-xs text-[#5c6370]">
          1-TAP CHECK-IN · SEPARATE FROM REGISTRATION STATUS
        </div>
        <div className="flex gap-2">
          <Link href="/players">
            <TechButton size="sm" variant="bracket">
              IMPORT RECLUB CSV
            </TechButton>
          </Link>
          {!isClosed ? (
            <TechButton size="sm" variant="solid" onClick={onOpenRegister}>
              <Plus className="h-3.5 w-3.5" />
              ADD / WALK-IN PLAYER
            </TechButton>
          ) : null}
        </div>
      </div>

      {panelError ? (
        <div className="font-mono-tech border border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          {panelError}
        </div>
      ) : null}

      {/* Roster Cards (Mobile & iPad Portrait < lg) + Table (Landscape / Desktop lg+) */}
      <TechBracketBox className="overflow-hidden">
        <div className="block divide-y divide-[#dde1e7] lg:hidden">
          {participants.length === 0 ? (
            <div className="font-mono-tech px-4 py-8 text-center text-xs text-[#5c6370]">
              No players registered yet. Add players or import from Reclub CSV.
            </div>
          ) : (
            participants.map((p) => (
              <div key={p.id} className="space-y-3 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <PlayerAvatar
                      avatarUrl={p.player.avatarUrl}
                      fullName={p.player.fullName}
                      sex={p.player.sex}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#0b0c0f]">
                          {p.player.fullName}
                        </span>
                        <SexBadge sex={p.player.sex} />
                        {p.player.isMember ? (
                          <StatusBadge status="open" label="MEMBER" />
                        ) : null}
                      </div>
                      <div className="font-mono-tech mt-0.5 text-[10px] text-[#5c6370]">
                        {p.player.reclubId ?? "no reclub"} ·{" "}
                        {p.payment?.isExempt ? (
                          <span className="text-cyan-800">
                            0 ₫ ({p.payment.exemptReason ?? "EXEMPT"})
                          </span>
                        ) : p.payment?.amountDue !== null &&
                          p.payment?.amountDue !== undefined ? (
                          formatVnd(p.payment.amountDue)
                        ) : (
                          "—"
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusBadge status={p.registrationStatus} />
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
                    <StatusBadge
                      status={p.pausedForRotation ? "possible_duplicate" : "open"}
                      label={p.pausedForRotation ? "PAUSED" : "ELIGIBLE"}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <SkillTierPicker
                      value={p.player.skillTier}
                      disabled={isClosed || updateSkillTierMutation.isPending}
                      compact
                      onChange={(nextTier) =>
                        updateSkillTierMutation.mutate({
                          playerId: p.player.id,
                          skillTier: nextTier,
                        })
                      }
                    />
                    {(p.player.noShowCount ?? 0) > 0 ? (
                      <span
                        className={`font-mono-tech border px-1.5 py-0.5 text-[9px] uppercase ${
                          (p.player.noShowCount ?? 0) >= 3
                            ? "border-rose-300 bg-rose-50 text-rose-700"
                            : (p.player.noShowCount ?? 0) === 2
                              ? "border-amber-300 bg-amber-50 text-amber-800"
                              : "border-[#dde1e7] bg-[#f4f5f7] text-[#5c6370]"
                        }`}
                      >
                        NO-SHOWS: {p.player.noShowCount}
                      </span>
                    ) : null}
                  </div>

                  {!isClosed ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <TechButton
                        size="sm"
                        variant={
                          p.attendanceStatus === "checked_in"
                            ? "solid"
                            : "bracket"
                        }
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            participantId: p.id,
                            version: p.version,
                            attendanceStatus:
                              p.attendanceStatus === "checked_in"
                                ? "pending"
                                : "checked_in",
                          })
                        }
                      >
                        <Check className="h-3.5 w-3.5" />
                        {p.attendanceStatus === "checked_in"
                          ? "CHECKED IN"
                          : "CHECK IN"}
                      </TechButton>

                      <TechButton
                        size="sm"
                        variant={
                          p.attendanceStatus === "absent" ? "danger" : "ghost"
                        }
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            participantId: p.id,
                            version: p.version,
                            attendanceStatus:
                              p.attendanceStatus === "absent"
                                ? "pending"
                                : "absent",
                          })
                        }
                      >
                        <UserX className="h-3.5 w-3.5" />
                        ABSENT
                      </TechButton>

                      <TechButton
                        size="sm"
                        variant="ghost"
                        disabled={updateMutation.isPending}
                        onClick={() =>
                          updateMutation.mutate({
                            participantId: p.id,
                            version: p.version,
                            pausedForRotation: !p.pausedForRotation,
                          })
                        }
                        title={
                          p.pausedForRotation
                            ? "Resume for rotations"
                            : "Pause from rotations"
                        }
                      >
                        {p.pausedForRotation ? (
                          <Play className="h-3.5 w-3.5" />
                        ) : (
                          <Pause className="h-3.5 w-3.5" />
                        )}
                      </TechButton>

                      <button
                        type="button"
                        onClick={() => removeMutation.mutate(p.id)}
                        disabled={removeMutation.isPending}
                        className="inline-flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center border border-[#dde1e7] p-1.5 text-[#5c6370] hover:border-rose-300 hover:text-rose-600"
                        title="Remove from session"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            ))
          )}
        </div>

        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="font-mono-tech border-b border-[#dde1e7] bg-white/80 text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                <th className="px-4 py-3">PLAYER</th>
                <th className="px-4 py-3">REG</th>
                <th className="px-4 py-3">ATTENDANCE</th>
                <th className="px-4 py-3">ROTATION</th>
                <th className="px-4 py-3">TICKET (VND)</th>
                {!isClosed ? (
                  <th className="px-4 py-3 text-right">CONTROLS</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dde1e7] text-sm">
              {participants.length === 0 ? (
                <tr>
                  <td
                    colSpan={isClosed ? 5 : 6}
                    className="font-mono-tech px-4 py-8 text-center text-xs text-[#5c6370]"
                  >
                    No players registered yet. Add players or import from Reclub CSV.
                  </td>
                </tr>
              ) : (
                participants.map((p) => (
                  <tr key={p.id} className="hover:bg-white/60">
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <PlayerAvatar
                          avatarUrl={p.player.avatarUrl}
                          fullName={p.player.fullName}
                          sex={p.player.sex}
                          size="md"
                        />
                        <span className="font-semibold text-[#0b0c0f]">
                          {p.player.fullName}
                        </span>
                        <SexBadge sex={p.player.sex} />
                        {p.player.isMember ? (
                          <StatusBadge status="open" label="MEMBER" />
                        ) : null}
                      </div>
                      <div className="font-mono-tech mt-1 flex flex-wrap items-center gap-2 text-[10px] text-[#5c6370]">
                        <span>{p.player.reclubId ?? "no reclub"}</span>
                        <SkillTierPicker
                          value={p.player.skillTier}
                          disabled={isClosed || updateSkillTierMutation.isPending}
                          compact
                          onChange={(nextTier) =>
                            updateSkillTierMutation.mutate({
                              playerId: p.player.id,
                              skillTier: nextTier,
                            })
                          }
                        />
                        {(p.player.noShowCount ?? 0) > 0 ? (
                          <span
                            className={`border px-1.5 py-0.5 text-[9px] uppercase ${
                              (p.player.noShowCount ?? 0) >= 3
                                ? "border-rose-300 bg-rose-50 text-rose-700"
                                : (p.player.noShowCount ?? 0) === 2
                                  ? "border-amber-300 bg-amber-50 text-amber-800"
                                  : "border-[#dde1e7] bg-[#f4f5f7] text-[#5c6370]"
                            }`}
                          >
                            NO-SHOWS: {p.player.noShowCount}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={p.registrationStatus} />
                    </td>
                    <td className="px-4 py-3">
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
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        status={p.pausedForRotation ? "possible_duplicate" : "open"}
                        label={p.pausedForRotation ? "PAUSED" : "ELIGIBLE"}
                      />
                    </td>
                    <td className="font-mono-tech px-4 py-3 text-xs">
                      {p.payment?.isExempt ? (
                        <span className="text-cyan-800">
                          0 ₫ ({p.payment.exemptReason ?? "EXEMPT"})
                        </span>
                      ) : p.payment?.amountDue !== null &&
                        p.payment?.amountDue !== undefined ? (
                        formatVnd(p.payment.amountDue)
                      ) : (
                        "—"
                      )}
                    </td>
                    {!isClosed ? (
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <TechButton
                            size="sm"
                            variant={
                              p.attendanceStatus === "checked_in"
                                ? "solid"
                                : "bracket"
                            }
                            disabled={updateMutation.isPending}
                            onClick={() =>
                              updateMutation.mutate({
                                participantId: p.id,
                                version: p.version,
                                attendanceStatus:
                                  p.attendanceStatus === "checked_in"
                                    ? "pending"
                                    : "checked_in",
                              })
                            }
                          >
                            <Check className="h-3 w-3" />
                            {p.attendanceStatus === "checked_in"
                              ? "CHECKED IN"
                              : "CHECK IN"}
                          </TechButton>

                          <TechButton
                            size="sm"
                            variant={
                              p.attendanceStatus === "absent"
                                ? "danger"
                                : "ghost"
                            }
                            disabled={updateMutation.isPending}
                            onClick={() =>
                              updateMutation.mutate({
                                participantId: p.id,
                                version: p.version,
                                attendanceStatus:
                                  p.attendanceStatus === "absent"
                                    ? "pending"
                                    : "absent",
                              })
                            }
                          >
                            <UserX className="h-3 w-3" />
                            ABSENT
                          </TechButton>

                          <TechButton
                            size="sm"
                            variant="ghost"
                            disabled={updateMutation.isPending}
                            onClick={() =>
                              updateMutation.mutate({
                                participantId: p.id,
                                version: p.version,
                                pausedForRotation: !p.pausedForRotation,
                              })
                            }
                            title={
                              p.pausedForRotation
                                ? "Resume for rotations"
                                : "Pause from rotations"
                            }
                          >
                            {p.pausedForRotation ? (
                              <Play className="h-3 w-3" />
                            ) : (
                              <Pause className="h-3 w-3" />
                            )}
                          </TechButton>

                          <button
                            type="button"
                            onClick={() => removeMutation.mutate(p.id)}
                            disabled={removeMutation.isPending}
                            className="cursor-pointer p-1.5 text-[#5c6370] hover:text-rose-600"
                            title="Remove from session"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </TechBracketBox>
    </div>
  );
}
