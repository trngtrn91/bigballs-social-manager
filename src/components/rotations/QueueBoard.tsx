"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  GripVertical,
  Play,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";

function normalizeSearchText(raw: string): string {
  return raw
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}
import { useMemo, useState, type DragEvent } from "react";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import {
  SKILL_TIER_META,
  SKILL_TIER_ORDER,
  SexBadge,
  SkillTierBadge,
  SkillTierCycleButton,
} from "@/components/players/SkillTierPicker";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { ClientApiError, apiFetch, formatTimeShort } from "@/lib/api/client";
import {
  findRepeatPartnersForPlacement,
  findRepeatPartnersForSwap,
  findRepeatPartnersInSlots,
  type RepeatPartnerWarning,
} from "@/lib/rotations/repeatPartnerCheck";
import type {
  CourtDto,
  MatchDto,
  PlayerSex,
  PlayerSkillTier,
  SessionDto,
  SessionParticipantDto,
  SessionQueueDto,
  SessionStatsDto,
} from "@/types/api";

type DragPayload =
  | { source: "pool"; playerId: string }
  | {
      source: "queue";
      queueId: string;
      slotIndex: 0 | 1 | 2 | 3;
      playerId: string;
    };

function NoShowBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  const tone =
    count >= 3
      ? "border-rose-300 bg-rose-50 text-rose-700"
      : count === 2
        ? "border-amber-300 bg-amber-50 text-amber-800"
        : "border-[#dde1e7] bg-[#f4f5f7] text-[#5c6370]";

  return (
    <span
      className={`font-mono-tech inline-block border px-1.5 py-0.5 text-[9px] tracking-[0.1em] uppercase ${tone}`}
    >
      NO-SHOWS: {count}
    </span>
  );
}

export function QueueBoard({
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

  const [boardError, setBoardError] = useState<string | null>(null);
  const [poolSearch, setPoolSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "idle">("all");
  const [sexFilter, setSexFilter] = useState<"all" | "male" | "female">("all");
  const [dragOverTier, setDragOverTier] = useState<PlayerSkillTier | null>(null);
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<{
    queueId: string;
    slotIndex: 0 | 1 | 2 | 3;
    playerId: string;
  } | null>(null);
  const [selectedCourts, setSelectedCourts] = useState<Record<string, string>>(
    {},
  );
  const [pendingRepeatAction, setPendingRepeatAction] = useState<{
    warnings: RepeatPartnerWarning[];
    execute: () => void;
  } | null>(null);
  const [inlineScores, setInlineScores] = useState<
    Record<string, { t1: string; t2: string }>
  >({});

  const { data: queuesData } = useQuery({
    queryKey: ["session", session.id, "queues"],
    queryFn: () =>
      apiFetch<{ queues: SessionQueueDto[] }>(
        `/api/sessions/${session.id}/queues`,
      ),
  });

  const { data: matchesData } = useQuery({
    queryKey: ["session", session.id, "matches"],
    queryFn: () =>
      apiFetch<{ matches: MatchDto[] }>(`/api/sessions/${session.id}/matches`),
  });

  const { data: statsData } = useQuery({
    queryKey: ["session", session.id, "stats"],
    queryFn: () =>
      apiFetch<SessionStatsDto>(`/api/sessions/${session.id}/stats`),
  });

  const queues = queuesData?.queues ?? [];
  const matches = matchesData?.matches ?? [];
  const liveMatches = useMemo(
    () => matches.filter((m) => m.status === "in_progress"),
    [matches],
  );
  const activeMatches = useMemo(
    () =>
      matches.filter(
        (m) => m.status === "in_progress" || m.status === "scheduled",
      ),
    [matches],
  );

  const liveMatchByCourt = useMemo(() => {
    const map = new Map<string, MatchDto>();
    for (const m of activeMatches) {
      map.set(m.courtId, m);
    }
    return map;
  }, [activeMatches]);

  const freeEnabledCourts = useMemo(
    () => courts.filter((c) => c.isEnabled && !liveMatchByCourt.has(c.id)),
    [courts, liveMatchByCourt],
  );

  const statsById = useMemo(
    () => new Map((statsData?.players ?? []).map((s) => [s.playerId, s])),
    [statsData],
  );

  const playerInfoMap = useMemo(() => {
    const map = new Map<
      string,
      {
        playerId: string;
        fullName: string;
        sex: PlayerSex | null;
        skillTier: PlayerSkillTier;
        avatarUrl: string | null;
        isMember: boolean;
        noShowCount: number;
        matchesPlayed: number;
        previousPartners: string[];
        partnerCounts: Record<string, number>;
      }
    >();
    for (const p of participants) {
      const st = statsById.get(p.playerId);
      map.set(p.playerId, {
        playerId: p.playerId,
        fullName: p.player.fullName,
        sex: p.player.sex ?? null,
        skillTier: p.player.skillTier ?? "red",
        avatarUrl: p.player.avatarUrl ?? null,
        isMember: p.player.isMember ?? false,
        noShowCount: p.player.noShowCount ?? 0,
        matchesPlayed: st?.matchesPlayed ?? 0,
        previousPartners: st?.previousPartners ?? [],
        partnerCounts: st?.partnerCounts ?? {},
      });
    }
    return map;
  }, [participants, statsById]);

  const liveCourtNameByPlayerId = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of activeMatches) {
      for (const mp of m.players) {
        map.set(mp.playerId, m.courtName);
      }
    }
    return map;
  }, [activeMatches]);

  const livePlayerIds = useMemo(
    () => new Set(liveCourtNameByPlayerId.keys()),
    [liveCourtNameByPlayerId],
  );

  const queueNumbersByPlayerId = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const q of queues) {
      for (const s of q.slots) {
        if (!s) continue;
        const list = map.get(s) ?? [];
        if (!list.includes(q.queueNumber)) {
          list.push(q.queueNumber);
        }
        map.set(s, list);
      }
    }
    return map;
  }, [queues]);

  const queuedPlayerIds = useMemo(
    () => new Set(queueNumbersByPlayerId.keys()),
    [queueNumbersByPlayerId],
  );

  const availablePool = useMemo(() => {
    return participants
      .filter(
        (p) =>
          p.attendanceStatus === "checked_in" &&
          !p.pausedForRotation,
      )
      .map((p) => playerInfoMap.get(p.playerId)!)
      .filter(Boolean)
      .sort((a, b) => {
        const aLive = livePlayerIds.has(a.playerId) ? 1 : 0;
        const bLive = livePlayerIds.has(b.playerId) ? 1 : 0;
        if (aLive !== bLive) return aLive - bLive;

        const aQueued = queuedPlayerIds.has(a.playerId) ? 1 : 0;
        const bQueued = queuedPlayerIds.has(b.playerId) ? 1 : 0;
        if (aQueued !== bQueued) return aQueued - bQueued;

        if (a.matchesPlayed !== b.matchesPlayed) {
          return a.matchesPlayed - b.matchesPlayed;
        }
        return a.fullName.localeCompare(b.fullName);
      });
  }, [participants, livePlayerIds, queuedPlayerIds, playerInfoMap]);

  const filteredPool = useMemo(() => {
    const q = normalizeSearchText(poolSearch);
    return availablePool.filter((p) => {
      if (q && !normalizeSearchText(p.fullName).includes(q)) return false;
      if (
        statusFilter === "idle" &&
        (livePlayerIds.has(p.playerId) || queuedPlayerIds.has(p.playerId))
      ) {
        return false;
      }
      if (sexFilter !== "all" && p.sex !== sexFilter) return false;
      return true;
    });
  }, [availablePool, poolSearch, statusFilter, sexFilter, livePlayerIds, queuedPlayerIds]);

  const playersByTier = useMemo(() => {
    const grouped: Record<PlayerSkillTier, typeof filteredPool> = {
      green: [],
      red: [],
      orange: [],
    };
    for (const p of filteredPool) {
      grouped[p.skillTier].push(p);
    }
    return grouped;
  }, [filteredPool]);

  const effectiveActiveQueue = useMemo(() => {
    if (queues.length === 0) return null;
    if (activeQueueId) {
      const match = queues.find((q) => q.id === activeQueueId);
      if (match) return match;
    }
    return queues.find((q) => q.slots.some((s) => s === null)) ?? queues[0];
  }, [queues, activeQueueId]);

  const activeWaitingPartnerId = useMemo(() => {
    if (!effectiveActiveQueue) return null;
    const openIdx = effectiveActiveQueue.slots.findIndex((s) => s === null);
    if (openIdx === -1) return null;
    const partnerIdx =
      openIdx === 0 ? 1 : openIdx === 1 ? 0 : openIdx === 2 ? 3 : 2;
    return effectiveActiveQueue.slots[partnerIdx] ?? null;
  }, [effectiveActiveQueue]);

  const targetMatches =
    statsData?.targetMatchesPerPlayer ?? session.targetMatchesPerPlayer;

  const invalidateAll = () => {
    void queryClient.invalidateQueries({ queryKey: ["session", session.id] });
    void queryClient.invalidateQueries({
      queryKey: ["session", session.id, "queues"],
    });
    void queryClient.invalidateQueries({
      queryKey: ["session", session.id, "matches"],
    });
    void queryClient.invalidateQueries({
      queryKey: ["session", session.id, "stats"],
    });
  };

  const handleMutationError = (err: unknown, fallback: string) => {
    if (err instanceof ClientApiError && err.status === 409) {
      onConflict(err.message);
    } else {
      setBoardError(err instanceof ClientApiError ? err.message : fallback);
    }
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
      setBoardError(null);
      void queryClient.invalidateQueries({
        queryKey: ["session", session.id, "participants"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["session", session.id, "stats"],
      });
      void queryClient.invalidateQueries({ queryKey: ["players"] });
    },
    onError: (err) =>
      handleMutationError(err, "Failed to update player skill color"),
  });

  const updateSlotsMutation = useMutation({
    mutationFn: (payload: {
      queueId: string;
      version: number;
      slots: [string | null, string | null, string | null, string | null];
    }) =>
      apiFetch<{ queues: SessionQueueDto[] }>(
        `/api/sessions/${session.id}/queues/${payload.queueId}`,
        {
          method: "PUT",
          body: JSON.stringify({
            version: payload.version,
            slots: payload.slots,
          }),
        },
      ),
    onSuccess: (res, vars) => {
      setBoardError(null);
      setSelectedSlot(null);
      const updated = res.queues.find((q) => q.id === vars.queueId);
      if (updated && updated.slots.every(Boolean)) {
        const nextOpen = res.queues.find((q) => q.slots.some((s) => s === null));
        if (nextOpen) {
          setActiveQueueId(nextOpen.id);
        }
      }
      invalidateAll();
    },
    onError: (err) => handleMutationError(err, "Failed to update queue"),
  });

  const swapMutation = useMutation({
    mutationFn: (payload: {
      fromQueueId: string;
      fromSlot: 0 | 1 | 2 | 3;
      toQueueId: string;
      toSlot: 0 | 1 | 2 | 3;
    }) =>
      apiFetch(`/api/sessions/${session.id}/queues/swap`, {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      setBoardError(null);
      setSelectedSlot(null);
      invalidateAll();
    },
    onError: (err) => handleMutationError(err, "Failed to swap queue slots"),
  });

  const assignMutation = useMutation({
    mutationFn: (payload: {
      queueId: string;
      version: number;
      courtId: string;
    }) =>
      apiFetch(`/api/sessions/${session.id}/queues/${payload.queueId}/assign`, {
        method: "POST",
        body: JSON.stringify({
          version: payload.version,
          courtId: payload.courtId,
        }),
      }),
    onSuccess: () => {
      setBoardError(null);
      invalidateAll();
    },
    onError: (err) => handleMutationError(err, "Failed to assign court"),
  });

  const finishMatchMutation = useMutation({
    mutationFn: (match: MatchDto) => {
      const score = inlineScores[match.id];
      const t1 = score?.t1?.trim() ? Number(score.t1) : null;
      const t2 = score?.t2?.trim() ? Number(score.t2) : null;
      return apiFetch(`/api/sessions/${session.id}/matches/${match.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          version: match.version,
          status: "completed",
          team1Score: Number.isFinite(t1) ? t1 : null,
          team2Score: Number.isFinite(t2) ? t2 : null,
        }),
      });
    },
    onSuccess: (_res, match) => {
      setBoardError(null);
      setInlineScores((prev) => {
        const next = { ...prev };
        delete next[match.id];
        return next;
      });
      invalidateAll();
    },
    onError: (err) => handleMutationError(err, "Failed to finish match"),
  });

  const startDrag = (e: DragEvent, payload: DragPayload) => {
    e.dataTransfer.setData("application/json", JSON.stringify(payload));
    e.dataTransfer.effectAllowed = "move";
  };

  const readDragPayload = (e: DragEvent): DragPayload | null => {
    try {
      const raw = e.dataTransfer.getData("application/json");
      return raw ? (JSON.parse(raw) as DragPayload) : null;
    } catch {
      return null;
    }
  };

  const placeInSlot = (
    targetQueue: SessionQueueDto,
    slotIndex: 0 | 1 | 2 | 3,
    playerId: string,
  ) => {
    const executePlace = () => {
      const nextSlots = [...targetQueue.slots] as [
        string | null,
        string | null,
        string | null,
        string | null,
      ];
      // Prevent duplicate within same queue by moving if already there
      const existingIdx = nextSlots.indexOf(playerId);
      if (existingIdx !== -1 && existingIdx !== slotIndex) {
        nextSlots[existingIdx] = nextSlots[slotIndex];
      }
      nextSlots[slotIndex] = playerId;
      updateSlotsMutation.mutate({
        queueId: targetQueue.id,
        version: targetQueue.version,
        slots: nextSlots,
      });
    };

    const warnings = findRepeatPartnersForPlacement({
      queueNumber: targetQueue.queueNumber,
      currentSlots: targetQueue.slots,
      slotIndex,
      playerId,
      statsById,
    });
    if (warnings.length > 0) {
      setPendingRepeatAction({ warnings, execute: executePlace });
      return;
    }

    executePlace();
  };

  const clearSlot = (queue: SessionQueueDto, slotIndex: 0 | 1 | 2 | 3) => {
    const nextSlots = [...queue.slots] as [
      string | null,
      string | null,
      string | null,
      string | null,
    ];
    nextSlots[slotIndex] = null;
    updateSlotsMutation.mutate({
      queueId: queue.id,
      version: queue.version,
      slots: nextSlots,
    });
  };

  const swapWithRepeatCheck = (
    fromQueue: SessionQueueDto,
    fromSlot: 0 | 1 | 2 | 3,
    toQueue: SessionQueueDto,
    toSlot: 0 | 1 | 2 | 3,
  ) => {
    const executeSwap = () =>
      swapMutation.mutate({
        fromQueueId: fromQueue.id,
        fromSlot,
        toQueueId: toQueue.id,
        toSlot,
      });

    const warnings = findRepeatPartnersForSwap({
      fromQueue,
      fromSlot,
      toQueue,
      toSlot,
      statsById,
    });
    if (warnings.length > 0) {
      setPendingRepeatAction({ warnings, execute: executeSwap });
      return;
    }

    executeSwap();
  };

  const handleQuickAddPlayer = (playerId: string) => {
    if (isClosed) return;
    setSelectedSlot(null);

    let targetQueue = effectiveActiveQueue;
    if (!targetQueue) return;

    let openIdx = targetQueue.slots.findIndex((s) => s === null);
    if (openIdx === -1) {
      const nextOpen = queues.find((q) => q.slots.some((s) => s === null));
      if (!nextOpen) {
        setBoardError(
          "All 6 queues are full — clear a slot or assign a queue to a court first.",
        );
        return;
      }
      targetQueue = nextOpen;
      setActiveQueueId(nextOpen.id);
      openIdx = nextOpen.slots.findIndex((s) => s === null);
    }

    if (targetQueue.slots.includes(playerId)) {
      const name = playerInfoMap.get(playerId)?.fullName ?? "Player";
      setBoardError(`${name} is already in Queue ${targetQueue.queueNumber}.`);
      return;
    }

    setBoardError(null);
    placeInSlot(targetQueue, openIdx as 0 | 1 | 2 | 3, playerId);
  };

  const handleSlotTap = (
    targetQueue: SessionQueueDto,
    slotIdx: 0 | 1 | 2 | 3,
  ) => {
    if (isClosed) return;

    if (selectedSlot) {
      if (
        selectedSlot.queueId === targetQueue.id &&
        selectedSlot.slotIndex === slotIdx
      ) {
        setSelectedSlot(null);
        return;
      }
      const fromQueue = queues.find((q) => q.id === selectedSlot.queueId);
      if (fromQueue) {
        swapWithRepeatCheck(
          fromQueue,
          selectedSlot.slotIndex,
          targetQueue,
          slotIdx,
        );
      } else {
        setSelectedSlot(null);
      }
      return;
    }

    const pid = targetQueue.slots[slotIdx];
    setActiveQueueId(targetQueue.id);
    if (pid) {
      setSelectedSlot({
        queueId: targetQueue.id,
        slotIndex: slotIdx,
        playerId: pid,
      });
    }
  };

  const handleDropOnTierLane = (
    e: DragEvent,
    targetTier: PlayerSkillTier,
  ) => {
    e.preventDefault();
    setDragOverTier(null);
    if (isClosed) return;
    const payload = readDragPayload(e);
    if (!payload) return;
    if (payload.source === "pool") {
      e.stopPropagation();
      const currentTier = playerInfoMap.get(payload.playerId)?.skillTier;
      if (currentTier && currentTier !== targetTier) {
        updateSkillTierMutation.mutate({
          playerId: payload.playerId,
          skillTier: targetTier,
        });
      }
    }
  };

  const handleDropOnSlot = (
    e: DragEvent,
    targetQueue: SessionQueueDto,
    slotIndex: 0 | 1 | 2 | 3,
  ) => {
    e.preventDefault();
    if (isClosed) return;
    const payload = readDragPayload(e);
    if (!payload) return;

    if (payload.source === "pool") {
      placeInSlot(targetQueue, slotIndex, payload.playerId);
    } else {
      const fromQueue = queues.find((q) => q.id === payload.queueId);
      if (fromQueue) {
        swapWithRepeatCheck(fromQueue, payload.slotIndex, targetQueue, slotIndex);
      } else {
        swapMutation.mutate({
          fromQueueId: payload.queueId,
          fromSlot: payload.slotIndex,
          toQueueId: targetQueue.id,
          toSlot: slotIndex,
        });
      }
    }
  };

  const handleDropOnPool = (e: DragEvent) => {
    e.preventDefault();
    if (isClosed) return;
    const payload = readDragPayload(e);
    if (!payload || payload.source !== "queue") return;
    const srcQueue = queues.find((q) => q.id === payload.queueId);
    if (!srcQueue) return;
    clearSlot(srcQueue, payload.slotIndex);
  };

  return (
    <div className="space-y-6">
      {/* Header Status Strip */}
      <TechBracketBox className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono-tech text-[10px] tracking-[0.16em] text-[#5c6370] uppercase">
              // MANUAL STAGING RACK · 6 READY QUEUES · FLEXIBLE PRE-QUEUEING
            </div>
            <div className="mt-1 text-sm font-semibold text-[#0b0c0f]">
              <span className="font-mono-tech text-cyan-700">
                {availablePool.length}
              </span>{" "}
              CHECKED-IN ·{" "}
              <span className="font-mono-tech text-violet-700">
                {queuedPlayerIds.size}
              </span>{" "}
              STAGED ·{" "}
              <span className="font-mono-tech text-emerald-700">
                {liveMatches.length}
              </span>{" "}
              LIVE COURTS ({freeEnabledCourts.length} FREE) ·{" "}
              <span className="font-mono-tech text-[#0b0c0f]">
                {statsData?.totalCompletedMatches ?? 0}
              </span>{" "}
              PLAYED ·{" "}
              <span className="font-mono-tech text-[#0b0c0f]">
                AVG {statsData?.averageMatchesPerPlayer ?? 0}
              </span>{" "}
              ·{" "}
              <span className="font-mono-tech text-amber-700">
                {statsData?.playersBelowTarget ?? 0} BELOW TARGET ({targetMatches})
              </span>
            </div>
          </div>

          <div className="font-mono-tech flex flex-wrap items-center gap-2 text-[11px] text-[#5c6370]">
            {selectedSlot ? (
              <>
                <span className="border border-cyan-500 bg-cyan-50 px-2 py-0.5 font-semibold text-cyan-900">
                  SWAP: {playerInfoMap.get(selectedSlot.playerId)?.fullName} —
                  TAP ANY SLOT
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedSlot(null)}
                  className="cursor-pointer text-[#5c6370] underline hover:text-[#0b0c0f]"
                >
                  CANCEL
                </button>
              </>
            ) : effectiveActiveQueue ? (
              <span>
                TAP ANY PLAYER CHIP BELOW TO ADD TO{" "}
                <strong className="text-cyan-700">
                  QUEUE {effectiveActiveQueue.queueNumber}
                </strong>{" "}
                (OR DRAG &amp; DROP)
              </span>
            ) : (
              "DRAG OR TAP PLAYERS INTO QUEUES"
            )}
          </div>
        </div>
      </TechBracketBox>

      {boardError ? (
        <div className="font-mono-tech border border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          {boardError}
        </div>
      ) : null}

      {/* Top Row: Live Courts Grid */}
      <div className="space-y-2.5">
        <div className="font-mono-tech text-xs font-semibold tracking-[0.14em] text-[#0b0c0f] uppercase">
          // LIVE COURTS ({courts.length})
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {courts.map((court) => {
            const activeMatch = liveMatchByCourt.get(court.id);
            const t1 = activeMatch
              ? activeMatch.players.filter((p) => p.teamNumber === 1)
              : [];
            const t2 = activeMatch
              ? activeMatch.players.filter((p) => p.teamNumber === 2)
              : [];
            const scoreVal = activeMatch
              ? inlineScores[activeMatch.id] ?? { t1: "", t2: "" }
              : { t1: "", t2: "" };

            return (
              <TechBracketBox
                key={court.id}
                className={`space-y-3 p-4 ${
                  activeMatch
                    ? "border-cyan-500/70 bg-white"
                    : "bg-white/75"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-[#0b0c0f]">
                      {court.name}
                    </div>
                    <div className="font-mono-tech text-[10px] text-[#5c6370]">
                      {court.availability
                        .map(
                          (a) =>
                            `${formatTimeShort(a.availableFrom)}–${formatTimeShort(a.availableUntil)}`,
                        )
                        .join(", ")}
                    </div>
                  </div>
                  {activeMatch ? (
                    <StatusBadge
                      status="in_progress"
                      label={`LIVE #${activeMatch.matchNumber}`}
                    />
                  ) : !court.isEnabled ? (
                    <StatusBadge status="closed" label="PAUSED" />
                  ) : (
                    <StatusBadge status="open" label="FREE" />
                  )}
                </div>

                {activeMatch ? (
                  <div className="space-y-3 border-t border-[#dde1e7] pt-3">
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                      <div>
                        <div className="font-mono-tech text-[9px] text-[#5c6370] uppercase">
                          TEAM 1
                        </div>
                        {t1.map((mp) => (
                          <div key={mp.id} className="truncate font-semibold">
                            {mp.fullName}
                          </div>
                        ))}
                      </div>
                      <span className="font-mono-tech text-[10px] font-bold text-[#5c6370]">
                        VS
                      </span>
                      <div className="text-right">
                        <div className="font-mono-tech text-[9px] text-[#5c6370] uppercase">
                          TEAM 2
                        </div>
                        {t2.map((mp) => (
                          <div key={mp.id} className="truncate font-semibold">
                            {mp.fullName}
                          </div>
                        ))}
                      </div>
                    </div>

                    {!isClosed ? (
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={0}
                          max={99}
                          placeholder="T1"
                          value={scoreVal.t1}
                          onChange={(e) =>
                            setInlineScores((prev) => ({
                              ...prev,
                              [activeMatch.id]: {
                                ...scoreVal,
                                t1: e.target.value,
                              },
                            }))
                          }
                          className="font-mono-tech w-14 border border-[#dde1e7] bg-[#f4f5f7] px-2 py-1 text-center text-xs"
                        />
                        <span className="font-mono-tech text-xs text-[#5c6370]">
                          :
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={99}
                          placeholder="T2"
                          value={scoreVal.t2}
                          onChange={(e) =>
                            setInlineScores((prev) => ({
                              ...prev,
                              [activeMatch.id]: {
                                ...scoreVal,
                                t2: e.target.value,
                              },
                            }))
                          }
                          className="font-mono-tech w-14 border border-[#dde1e7] bg-[#f4f5f7] px-2 py-1 text-center text-xs"
                        />
                        <TechButton
                          size="sm"
                          variant="solid"
                          className="flex-1"
                          disabled={finishMatchMutation.isPending}
                          onClick={() =>
                            finishMatchMutation.mutate(activeMatch)
                          }
                        >
                          <Check className="h-3.5 w-3.5" />
                          FINISH
                        </TechButton>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="font-mono-tech border-t border-[#dde1e7] pt-3 text-[11px] text-[#5c6370]">
                    {court.isEnabled
                      ? "Ready for next 4-player queue assignment."
                      : "Court paused in Courts tab."}
                  </div>
                )}
              </TechBracketBox>
            );
          })}
        </div>
      </div>

      {/* Middle Row: 6 Ready Staging Queues (3x2 grid) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-mono-tech text-xs font-semibold tracking-[0.14em] text-[#0b0c0f] uppercase">
            // 6 READY STAGING QUEUES (TAP A QUEUE TO SET TARGET)
          </div>
          {effectiveActiveQueue ? (
            <span className="font-mono-tech border border-cyan-300 bg-cyan-50 px-2 py-0.5 text-[10px] font-semibold text-cyan-900 uppercase">
              FILLING: QUEUE {effectiveActiveQueue.queueNumber} (
              {effectiveActiveQueue.slots.filter(Boolean).length}/4)
            </span>
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {queues.map((queue) => {
            const filledCount = queue.slots.filter(Boolean).length;
            const isFull = filledCount === 4;
            const isActiveTarget = effectiveActiveQueue?.id === queue.id;
            const liveCountInQueue = queue.slots.filter((pid) =>
              Boolean(pid && livePlayerIds.has(pid)),
            ).length;
            const chosenCourtId =
              selectedCourts[queue.id] ?? freeEnabledCourts[0]?.id ?? "";
            const repeatWarnings = findRepeatPartnersInSlots(
              queue.queueNumber,
              queue.slots,
              statsById,
            );
            const maxRepeatCount = repeatWarnings.reduce(
              (max, w) => Math.max(max, w.previousMatchCount),
              0,
            );

            return (
              <TechBracketBox
                key={queue.id}
                className={`space-y-3 p-3.5 transition ${
                  isActiveTarget
                    ? "border-cyan-600 bg-white ring-1 ring-cyan-500/40"
                    : isFull
                      ? "border-[#0b0c0f]/50 bg-white"
                      : "bg-white/80"
                }`}
              >
                <div
                  onClick={() => {
                    if (!isClosed) setActiveQueueId(queue.id);
                  }}
                  className={`flex items-center justify-between gap-2 border-b border-[#dde1e7] pb-2 ${
                    !isClosed ? "cursor-pointer" : ""
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono-tech text-xs font-bold text-[#0b0c0f]">
                      QUEUE {queue.queueNumber}
                    </span>
                    {isActiveTarget && !isClosed ? (
                      <span className="font-mono-tech border border-cyan-600 bg-cyan-600 px-1.5 py-0.5 text-[9px] font-semibold text-white uppercase">
                        TARGET
                      </span>
                    ) : null}
                    <span className="font-mono-tech text-[10px] text-[#5c6370]">
                      {filledCount}/4
                    </span>
                    {maxRepeatCount > 0 ? (
                      <span className="font-mono-tech inline-flex items-center gap-1 border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800 uppercase">
                        <AlertTriangle className="h-2.5 w-2.5" />
                        REPEAT ×{maxRepeatCount}
                      </span>
                    ) : null}
                  </div>

                  {!isClosed && filledCount > 0 ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        updateSlotsMutation.mutate({
                          queueId: queue.id,
                          version: queue.version,
                          slots: [null, null, null, null],
                        });
                      }}
                      className="font-mono-tech inline-flex cursor-pointer items-center gap-1 text-[10px] text-[#5c6370] uppercase hover:text-rose-600"
                    >
                      <Trash2 className="h-3 w-3" />
                      CLEAR
                    </button>
                  ) : null}
                </div>

                {/* 4 Slots: Team 1 vs Team 2 */}
                <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
                  {[
                    { label: "T1", indices: [0, 1] as const },
                    { label: "T2", indices: [2, 3] as const },
                  ].map((teamGroup, gIdx) => (
                    <div key={teamGroup.label} className="contents">
                      {gIdx === 1 ? (
                        <span className="font-mono-tech text-[10px] font-bold text-[#5c6370]">
                          VS
                        </span>
                      ) : null}
                      <div className="space-y-1.5">
                        {teamGroup.indices.map((slotIdx) => {
                          const pid = queue.slots[slotIdx];
                          const info = pid ? playerInfoMap.get(pid) : null;
                          const isSwapSelected =
                            selectedSlot?.queueId === queue.id &&
                            selectedSlot.slotIndex === slotIdx;

                          return (
                            <div
                              key={slotIdx}
                              draggable={Boolean(pid && !isClosed)}
                              onDragStart={(e) => {
                                if (!pid) return;
                                startDrag(e, {
                                  source: "queue",
                                  queueId: queue.id,
                                  slotIndex: slotIdx,
                                  playerId: pid,
                                });
                              }}
                              onDragOver={(e) => e.preventDefault()}
                              onDrop={(e) =>
                                handleDropOnSlot(e, queue, slotIdx)
                              }
                              onClick={() => handleSlotTap(queue, slotIdx)}
                              className={`flex min-h-[42px] items-center justify-between gap-1 border px-2 py-1 text-xs transition ${
                                isSwapSelected
                                  ? "cursor-pointer border-cyan-600 bg-cyan-50 ring-1 ring-cyan-500"
                                  : pid
                                    ? "cursor-pointer border-[#0b0c0f]/35 bg-[#f4f5f7] hover:border-[#0b0c0f]"
                                    : selectedSlot
                                      ? "cursor-pointer border-dashed border-cyan-500 bg-cyan-50/40"
                                      : isActiveTarget
                                        ? "cursor-pointer border-dashed border-cyan-500/70 bg-cyan-50/20"
                                        : "cursor-pointer border-dashed border-[#dde1e7] bg-white hover:border-[#0b0c0f]/40"
                              }`}
                            >
                              {info ? (
                                <>
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <PlayerAvatar
                                      avatarUrl={info.avatarUrl}
                                      fullName={info.fullName}
                                      sex={info.sex}
                                      size="sm"
                                    />
                                    <div className="min-w-0">
                                      <div className="truncate font-semibold text-[#0b0c0f]">
                                        {info.fullName}
                                      </div>
                                      <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                        <span className="font-mono-tech text-[9px] text-[#5c6370]">
                                          M:{info.matchesPlayed}
                                        </span>
                                        <SexBadge sex={info.sex} />
                                        <SkillTierBadge
                                          tier={info.skillTier}
                                          compact
                                        />
                                        {pid && livePlayerIds.has(pid) ? (
                                          <span className="font-mono-tech border border-emerald-300 bg-emerald-50 px-1 py-0.5 text-[8px] font-semibold text-emerald-800 uppercase">
                                            ON COURT
                                          </span>
                                        ) : null}
                                      </div>
                                    </div>
                                  </div>
                                  {!isClosed ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        clearSlot(queue, slotIdx);
                                      }}
                                      className="cursor-pointer p-0.5 text-[#5c6370] hover:text-rose-600"
                                      aria-label="Remove from queue"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  ) : null}
                                </>
                              ) : (
                                <span className="font-mono-tech text-[10px] text-[#5c6370]">
                                  {selectedSlot
                                    ? `SWAP (${teamGroup.label})`
                                    : isActiveTarget
                                      ? `+ TAP BELOW (${teamGroup.label})`
                                      : `${teamGroup.label}`}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Assign to Court Action */}
                {!isClosed ? (
                  <div className="space-y-2 border-t border-[#dde1e7] pt-2.5">
                    {isFull && liveCountInQueue > 0 ? (
                      <div className="font-mono-tech border border-amber-300 bg-amber-50 px-2 py-1 text-[10px] text-amber-800">
                        Waiting for {liveCountInQueue} player
                        {liveCountInQueue === 1 ? "" : "s"} to finish current
                        match
                      </div>
                    ) : null}
                    <div className="flex items-center gap-2">
                      <select
                        value={chosenCourtId}
                        disabled={!isFull || freeEnabledCourts.length === 0}
                        onChange={(e) =>
                          setSelectedCourts((prev) => ({
                            ...prev,
                            [queue.id]: e.target.value,
                          }))
                        }
                        className="font-mono-tech flex-1 border border-[#dde1e7] bg-white px-2 py-1.5 text-[11px] disabled:opacity-50"
                      >
                        {freeEnabledCourts.length === 0 ? (
                          <option value="">No free courts</option>
                        ) : (
                          freeEnabledCourts.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))
                        )}
                      </select>

                      <TechButton
                        size="sm"
                        variant="solid"
                        disabled={
                          !isFull ||
                          !chosenCourtId ||
                          liveCountInQueue > 0 ||
                          assignMutation.isPending
                        }
                        onClick={() =>
                          assignMutation.mutate({
                            queueId: queue.id,
                            version: queue.version,
                            courtId: chosenCourtId,
                          })
                        }
                      >
                        <Play className="h-3 w-3" />
                        ASSIGN
                      </TechButton>
                    </div>
                  </div>
                ) : null}
              </TechBracketBox>
            );
          })}
        </div>
      </div>

      {/* Bottom Row: Full-Width 3-Color Checked-In Player Board */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDropOnPool}
      >
        <TechBracketBox className="space-y-4 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#dde1e7] pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <Users className="h-4 w-4 text-cyan-600" />
              <span className="font-mono-tech text-xs font-semibold tracking-[0.14em] uppercase">
                CHECKED-IN PLAYERS ({filteredPool.length}
                {filteredPool.length !== availablePool.length
                  ? ` / ${availablePool.length}`
                  : ""}
                )
              </span>
              <span className="font-mono-tech text-[10px] text-[#5c6370]">
                {effectiveActiveQueue && !isClosed
                  ? `· TAP CHIP TO FILL Q${effectiveActiveQueue.queueNumber} · DRAG BETWEEN COLUMNS TO SET COLOR`
                  : ""}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Search Box */}
              <div className="flex items-center gap-1.5 border border-[#dde1e7] bg-white px-2.5 py-1">
                <Search className="h-3.5 w-3.5 shrink-0 text-[#5c6370]" />
                <input
                  type="text"
                  value={poolSearch}
                  onChange={(e) => setPoolSearch(e.target.value)}
                  placeholder="Search player name..."
                  className="font-mono-tech w-40 bg-transparent text-xs text-[#0b0c0f] placeholder:text-[#5c6370] focus:outline-none sm:w-48"
                />
                {poolSearch ? (
                  <button
                    type="button"
                    onClick={() => setPoolSearch("")}
                    aria-label="Clear search"
                    className="cursor-pointer text-[#5c6370] hover:text-[#0b0c0f]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>

              {/* Status Filter Pills */}
              <div className="inline-flex border border-[#dde1e7] bg-white">
                {(
                  [
                    { key: "all", label: "ALL" },
                    { key: "idle", label: "IDLE ONLY" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setStatusFilter(opt.key)}
                    className={`font-mono-tech cursor-pointer px-2.5 py-1 text-[10px] font-semibold uppercase transition ${
                      statusFilter === opt.key
                        ? "bg-[#0b0c0f] text-white"
                        : "text-[#5c6370] hover:bg-[#f4f5f7]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Sex Filter Pills */}
              <div className="inline-flex border border-[#dde1e7] bg-white">
                {(
                  [
                    { key: "all", label: "ALL" },
                    { key: "male", label: "M" },
                    { key: "female", label: "F" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSexFilter(opt.key)}
                    className={`font-mono-tech cursor-pointer px-2.5 py-1 text-[10px] font-semibold uppercase transition ${
                      sexFilter === opt.key
                        ? "bg-[#0b0c0f] text-white"
                        : "text-[#5c6370] hover:bg-[#f4f5f7]"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {availablePool.length === 0 ? (
            <div className="font-mono-tech py-8 text-center text-xs text-[#5c6370]">
              No checked-in players available. Check players in on the
              Attendance tab.
            </div>
          ) : filteredPool.length === 0 ? (
            <div className="font-mono-tech py-6 text-center text-xs text-[#5c6370]">
              No checked-in players match the current search / filters.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {SKILL_TIER_ORDER.map((tier) => {
                const meta = SKILL_TIER_META[tier];
                const lanePlayers = playersByTier[tier];
                const isDropOver = dragOverTier === tier;
                const dropHighlight = isDropOver
                  ? tier === "green"
                    ? "ring-2 ring-emerald-500 bg-emerald-50/50"
                    : tier === "red"
                      ? "ring-2 ring-rose-500 bg-rose-50/50"
                      : "ring-2 ring-orange-500 bg-orange-50/50"
                  : "bg-[#f8f9fb]";
                return (
                  <div
                    key={tier}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!isClosed) setDragOverTier(tier);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                        setDragOverTier((prev) => (prev === tier ? null : prev));
                      }
                    }}
                    onDrop={(e) => handleDropOnTierLane(e, tier)}
                    className={`flex flex-col border border-[#dde1e7] transition ${dropHighlight}`}
                  >
                    <div
                      className={`font-mono-tech flex items-center justify-between border-b border-[#dde1e7] px-3 py-2 text-[11px] font-semibold uppercase ${meta.pillClass}`}
                    >
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`inline-block h-2.5 w-2.5 rounded-full ${meta.dotClass}`}
                        />
                        {meta.label} ·{" "}
                        {tier === "green"
                          ? "LOWEST"
                          : tier === "red"
                            ? "MIDDLE"
                            : "BEST"}
                      </span>
                      <span>
                        {isDropOver ? `DROP → ${meta.label}` : lanePlayers.length}
                      </span>
                    </div>

                    <div className="min-h-[120px] flex-1 space-y-1.5 p-2">
                      {lanePlayers.length === 0 ? (
                        <div className="font-mono-tech py-8 text-center text-[10px] text-[#8a93a2]">
                          {isDropOver
                            ? `Release to move to ${meta.label}`
                            : `Drop here or no players in ${meta.label}`}
                        </div>
                      ) : (
                        lanePlayers.map((player) => {
                          const liveCourtName = liveCourtNameByPlayerId.get(
                            player.playerId,
                          );
                          const stagedQueues =
                            queueNumbersByPlayerId.get(player.playerId) ?? [];
                          const inActiveTarget = Boolean(
                            effectiveActiveQueue?.slots.includes(
                              player.playerId,
                            ),
                          );
                          const isBusy =
                            Boolean(liveCourtName) || stagedQueues.length > 0;
                          const matchPct = Math.min(
                            100,
                            Math.round(
                              (player.matchesPlayed / Math.max(1, targetMatches)) *
                                100,
                            ),
                          );
                          const partnerRepeatCount =
                            activeWaitingPartnerId && !inActiveTarget
                              ? (player.partnerCounts[activeWaitingPartnerId] ?? 0)
                              : 0;
                          const waitingPartnerName = activeWaitingPartnerId
                            ? playerInfoMap.get(activeWaitingPartnerId)?.fullName ??
                              null
                            : null;
                          const prevPartnerLabels = player.previousPartners.map(
                            (pid) => {
                              const name =
                                playerInfoMap.get(pid)?.fullName ?? "?";
                              const count = player.partnerCounts[pid] ?? 1;
                              return count > 1 ? `${name} (×${count})` : name;
                            },
                          );

                          return (
                            <div
                              key={player.playerId}
                              draggable={!isClosed}
                              onDragStart={(e) =>
                                startDrag(e, {
                                  source: "pool",
                                  playerId: player.playerId,
                                })
                              }
                              onDragEnd={() => setDragOverTier(null)}
                              onClick={() => handleQuickAddPlayer(player.playerId)}
                              className={`flex cursor-pointer items-start justify-between gap-2 border px-2.5 py-2 transition active:scale-[0.99] ${
                                inActiveTarget
                                  ? "border-cyan-600 bg-cyan-50/70"
                                  : isBusy
                                    ? "border-[#dde1e7] bg-[#f1f3f6] opacity-85 hover:border-[#0b0c0f] hover:opacity-100"
                                    : "border-[#cfd5df] bg-white hover:border-[#0b0c0f] hover:bg-white"
                              }`}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-2">
                                <PlayerAvatar
                                  avatarUrl={player.avatarUrl}
                                  fullName={player.fullName}
                                  sex={player.sex}
                                  size="sm"
                                  className="mt-0.5"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="truncate text-xs font-semibold text-[#0b0c0f]">
                                      {player.fullName}
                                    </span>
                                    <SexBadge sex={player.sex} />
                                    {player.isMember ? (
                                      <span className="font-mono-tech border border-cyan-300 bg-cyan-50 px-1 py-0.2 text-[8px] text-cyan-800 uppercase">
                                        MEMBER
                                      </span>
                                    ) : null}
                                    {liveCourtName ? (
                                      <span className="font-mono-tech border border-emerald-300 bg-emerald-50 px-1 py-0.2 text-[8px] font-semibold text-emerald-800 uppercase">
                                        ON {liveCourtName}
                                      </span>
                                    ) : null}
                                    {stagedQueues.length > 0 ? (
                                      <span className="font-mono-tech border border-violet-300 bg-violet-50 px-1 py-0.2 text-[8px] font-semibold text-violet-800 uppercase">
                                        IN Q{stagedQueues.join(", Q")}
                                      </span>
                                    ) : null}
                                    <NoShowBadge count={player.noShowCount} />
                                  </div>

                                  {/* Matches Played + Fairness Bar + Previous Partners */}
                                  <div className="mt-1 flex flex-wrap items-center gap-2">
                                    <div className="flex items-center gap-1.5">
                                      <span className="font-mono-tech text-[10px] font-semibold text-[#0b0c0f]">
                                        {player.matchesPlayed}/{targetMatches}
                                      </span>
                                      <div className="h-1.5 w-12 bg-[#dde1e7]">
                                        <div
                                          style={{ width: `${matchPct}%` }}
                                          className={`h-full ${
                                            player.matchesPlayed >= targetMatches
                                              ? "bg-emerald-500"
                                              : "bg-cyan-600"
                                          }`}
                                        />
                                      </div>
                                    </div>
                                    <span className="font-mono-tech truncate text-[10px] text-[#5c6370]">
                                      Prev:{" "}
                                      {prevPartnerLabels.length > 0
                                        ? prevPartnerLabels.join(", ")
                                        : "None"}
                                    </span>
                                  </div>

                                  {partnerRepeatCount > 0 &&
                                  waitingPartnerName &&
                                  effectiveActiveQueue ? (
                                    <div className="font-mono-tech mt-1 inline-flex items-center gap-1 border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800">
                                      <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                      Repeat partner w/ {waitingPartnerName} (×
                                      {partnerRepeatCount}) in Q
                                      {effectiveActiveQueue.queueNumber}
                                    </div>
                                  ) : null}
                                </div>
                              </div>

                              <SkillTierCycleButton
                                value={player.skillTier}
                                disabled={
                                  isClosed || updateSkillTierMutation.isPending
                                }
                                onChange={(nextTier) =>
                                  updateSkillTierMutation.mutate({
                                    playerId: player.playerId,
                                    skillTier: nextTier,
                                  })
                                }
                              />
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </TechBracketBox>
      </div>

      {/* Repeat Partner Heads-Up Confirmation Modal */}
      <Modal
        open={Boolean(pendingRepeatAction)}
        onClose={() => setPendingRepeatAction(null)}
        overline="REPEAT PARTNER HEADS-UP"
        title="Same Partner Already Paired"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              These players already teamed up together during this session. Do
              you still want to pair them in this queue?
            </div>
          </div>

          <div className="space-y-2">
            {(pendingRepeatAction?.warnings ?? []).map((w, idx) => {
              const p1 = playerInfoMap.get(w.playerId)?.fullName ?? w.playerId;
              const p2 =
                playerInfoMap.get(w.partnerId)?.fullName ?? w.partnerId;
              return (
                <div
                  key={`${w.queueNumber}-${w.teamNumber}-${w.playerId}-${w.partnerId}-${idx}`}
                  className="font-mono-tech flex items-center justify-between gap-2 border border-[#dde1e7] bg-[#f4f5f7] px-3 py-2 text-xs text-[#0b0c0f]"
                >
                  <span>
                    Queue {w.queueNumber} (Team {w.teamNumber}):{" "}
                    <strong>{p1}</strong> + <strong>{p2}</strong>
                  </span>
                  <span className="border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800 uppercase">
                    ×{w.previousMatchCount} PREVIOUS
                  </span>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <TechButton
              variant="ghost"
              onClick={() => setPendingRepeatAction(null)}
            >
              CANCEL
            </TechButton>
            <TechButton
              variant="solid"
              onClick={() => {
                const action = pendingRepeatAction;
                setPendingRepeatAction(null);
                action?.execute();
              }}
            >
              CONFIRM ANYWAY
            </TechButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
