"use client";

import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type TouchSensorOptions,
} from "@dnd-kit/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Check,
  GitMerge,
  GripVertical,
  Pause,
  Play,
  Plus,
  Search,
  Trash2,
  UserCheck,
  UserX,
  Users,
  X,
} from "lucide-react";
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type TouchEvent as ReactTouchEvent,
} from "react";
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

function normalizeSearchText(raw: string): string {
  return raw
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

type DragPayload =
  | { source: "pool"; playerId: string }
  | {
      source: "queue";
      queueId: string;
      slotIndex: 0 | 1 | 2 | 3;
      playerId: string;
    };

type DropData =
  | { kind: "slot"; queue: SessionQueueDto; slotIndex: 0 | 1 | 2 | 3 }
  | { kind: "tier"; tier: PlayerSkillTier }
  | { kind: "pool" };

interface PlayerBoardInfo {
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

class HandleTouchSensor extends TouchSensor {
  static activators = [
    {
      eventName: "onTouchStart" as const,
      handler: (
        reactEvent: ReactTouchEvent,
        options: TouchSensorOptions,
      ) => {
        const native = reactEvent.nativeEvent;
        if (native.touches.length > 1) return false;
        const target = native.target as HTMLElement | null;
        if (!target?.closest("[data-drag-handle]")) {
          return false;
        }
        return TouchSensor.activators[0].handler(reactEvent, options);
      },
    },
  ];
}

class CardTouchSensor extends TouchSensor {
  static activators = [
    {
      eventName: "onTouchStart" as const,
      handler: (
        reactEvent: ReactTouchEvent,
        options: TouchSensorOptions,
      ) => {
        const native = reactEvent.nativeEvent;
        if (native.touches.length > 1) return false;
        const target = native.target as HTMLElement | null;
        if (target?.closest("[data-drag-handle]")) {
          return false;
        }
        return TouchSensor.activators[0].handler(reactEvent, options);
      },
    },
  ];
}

const queueBoardCollision: CollisionDetection = (args) => {
  const source = (args.active.data.current as DragPayload | undefined)?.source;
  const filteredContainers = args.droppableContainers.filter((container) => {
    const id = String(container.id);
    if (source === "pool") {
      return id.startsWith("qdrop:") || id.startsWith("tier:");
    }
    if (source === "queue") {
      return id.startsWith("qdrop:") || id === "pool-zone";
    }
    return true;
  });

  const scopedArgs = { ...args, droppableContainers: filteredContainers };
  const pointerHits = pointerWithin(scopedArgs);
  if (pointerHits.length > 0) {
    const slotHit = pointerHits.filter((c) => String(c.id).startsWith("qdrop:"));
    if (slotHit.length > 0) return slotHit;
    const tierHit = pointerHits.filter((c) => String(c.id).startsWith("tier:"));
    if (tierHit.length > 0) return tierHit;
    return pointerHits;
  }

  const rectHits = rectIntersection(scopedArgs);
  const slotRect = rectHits.filter((c) => String(c.id).startsWith("qdrop:"));
  if (slotRect.length > 0) return slotRect;
  const tierRect = rectHits.filter((c) => String(c.id).startsWith("tier:"));
  if (tierRect.length > 0) return tierRect;
  return rectHits;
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

function DroppablePoolZone({
  children,
}: {
  children: ReactNode;
}) {
  const { setNodeRef } = useDroppable({
    id: "pool-zone",
    data: { kind: "pool" } satisfies DropData,
  });

  return <div ref={setNodeRef}>{children}</div>;
}

function DroppableTierLane({
  tier,
  isClosed,
  isPoolDragging,
  children,
}: {
  tier: PlayerSkillTier;
  isClosed: boolean;
  isPoolDragging: boolean;
  children: (isDropOver: boolean) => ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `tier:${tier}`,
    disabled: isClosed,
    data: { kind: "tier", tier } satisfies DropData,
  });

  const isDropOver = isOver && isPoolDragging && !isClosed;
  const dropHighlight = isDropOver
    ? tier === "green"
      ? "ring-2 ring-emerald-500 bg-emerald-50/50"
      : tier === "red"
        ? "ring-2 ring-rose-500 bg-rose-50/50"
        : "ring-2 ring-orange-500 bg-orange-50/50"
    : "bg-[#f8f9fb]";

  return (
    <div
      ref={setNodeRef}
      className={`flex flex-col border border-[#dde1e7] transition-colors ${dropHighlight}`}
    >
      {children(isDropOver)}
    </div>
  );
}

interface DraggablePoolCardProps {
  player: PlayerBoardInfo;
  isClosed: boolean;
  inActiveTarget: boolean;
  liveCourtName?: string;
  stagedQueuesLabel: string;
  targetMatches: number;
  prevPartnersLabel: string;
  partnerRepeatCount: number;
  waitingPartnerName: string | null;
  activeQueueNumber: number | null;
  onQuickAdd: (playerId: string) => void;
  onChangeSkillTier: (playerId: string, nextTier: PlayerSkillTier) => void;
}

const DraggablePoolCard = memo(function DraggablePoolCard({
  player,
  isClosed,
  inActiveTarget,
  liveCourtName,
  stagedQueuesLabel,
  targetMatches,
  prevPartnersLabel,
  partnerRepeatCount,
  waitingPartnerName,
  activeQueueNumber,
  onQuickAdd,
  onChangeSkillTier,
}: DraggablePoolCardProps) {
  const dragData = useMemo<DragPayload>(
    () => ({ source: "pool", playerId: player.playerId }),
    [player.playerId],
  );
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `pool:${player.playerId}`,
    disabled: isClosed,
    data: dragData,
  });

  const isBusy = Boolean(liveCourtName) || stagedQueuesLabel.length > 0;
  const matchPct = Math.min(
    100,
    Math.round((player.matchesPlayed / Math.max(1, targetMatches)) * 100),
  );

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => onQuickAdd(player.playerId)}
      className={`no-touch-callout flex cursor-pointer items-start justify-between gap-2 border px-2 py-2 transition-colors lg:px-2.5 ${
        isDragging ? "opacity-40" : ""
      } ${
        inActiveTarget
          ? "border-cyan-600 bg-cyan-50/70"
          : isBusy
            ? "border-[#dde1e7] bg-[#f1f3f6] opacity-85 hover:border-[#0b0c0f] hover:opacity-100"
            : "border-[#cfd5df] bg-white hover:border-[#0b0c0f] hover:bg-white"
      }`}
    >
      <div className="flex min-w-0 flex-1 items-start gap-2">
        {!isClosed ? (
          <span
            data-drag-handle
            onClick={(e) => e.stopPropagation()}
            aria-label="Drag player"
            className="touch-none -ml-0.5 mt-0.5 flex shrink-0 cursor-grab items-center py-1 text-[#8a93a2] hover:text-[#0b0c0f] active:cursor-grabbing"
          >
            <GripVertical className="h-4 w-4" />
          </span>
        ) : null}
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
            {stagedQueuesLabel ? (
              <span className="font-mono-tech border border-violet-300 bg-violet-50 px-1 py-0.2 text-[8px] font-semibold text-violet-800 uppercase">
                IN Q{stagedQueuesLabel}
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
              Prev: {prevPartnersLabel}
            </span>
          </div>

          {partnerRepeatCount > 0 &&
          waitingPartnerName &&
          activeQueueNumber !== null ? (
            <div className="font-mono-tech mt-1 inline-flex items-center gap-1 border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[9px] font-semibold text-amber-800">
              <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
              Repeat partner w/ {waitingPartnerName} (×{partnerRepeatCount}) in
              Q{activeQueueNumber}
            </div>
          ) : null}
        </div>
      </div>

      <SkillTierCycleButton
        value={player.skillTier}
        disabled={isClosed}
        onChange={(nextTier) => onChangeSkillTier(player.playerId, nextTier)}
      />
    </div>
  );
});

const QueueSlotTile = memo(function QueueSlotTile({
  queue,
  slotIdx,
  teamLabel,
  pid,
  info,
  isClosed,
  isSwapSelected,
  hasSelectedSlot,
  isActiveTarget,
  isLive,
  onTap,
  onClear,
}: {
  queue: SessionQueueDto;
  slotIdx: 0 | 1 | 2 | 3;
  teamLabel: string;
  pid: string | null;
  info: PlayerBoardInfo | null;
  isClosed: boolean;
  isSwapSelected: boolean;
  hasSelectedSlot: boolean;
  isActiveTarget: boolean;
  isLive: boolean;
  onTap: (queue: SessionQueueDto, slotIdx: 0 | 1 | 2 | 3) => void;
  onClear: (queue: SessionQueueDto, slotIdx: 0 | 1 | 2 | 3) => void;
}) {
  const dropData = useMemo<DropData>(
    () => ({ kind: "slot", queue, slotIndex: slotIdx }),
    [queue, slotIdx],
  );
  const dragData = useMemo<DragPayload>(
    () => ({
      source: "queue",
      queueId: queue.id,
      slotIndex: slotIdx,
      playerId: pid ?? "",
    }),
    [queue.id, slotIdx, pid],
  );

  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `qdrop:${queue.id}:${slotIdx}`,
    disabled: isClosed,
    data: dropData,
  });

  const {
    attributes,
    listeners,
    setNodeRef: setDragRef,
    isDragging,
  } = useDraggable({
    id: `qdrag:${queue.id}:${slotIdx}`,
    disabled: !pid || isClosed,
    data: dragData,
  });

  const setNodeRef = useCallback(
    (node: HTMLElement | null) => {
      setDropRef(node);
      setDragRef(node);
    },
    [setDropRef, setDragRef],
  );

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => onTap(queue, slotIdx)}
      className={`no-touch-callout flex min-h-[44px] min-w-0 items-center justify-between gap-1 overflow-hidden border px-1.5 py-1 text-xs transition-colors ${
        isDragging ? "opacity-40" : ""
      } ${
        isOver && !isClosed
          ? "border-cyan-600 bg-cyan-50 ring-2 ring-cyan-500/60"
          : isSwapSelected
            ? "cursor-pointer border-cyan-600 bg-cyan-50 ring-1 ring-cyan-500"
            : pid
              ? "cursor-pointer border-[#0b0c0f]/35 bg-[#f4f5f7] hover:border-[#0b0c0f]"
              : hasSelectedSlot
                ? "cursor-pointer border-dashed border-cyan-500 bg-cyan-50/40"
                : isActiveTarget
                  ? "cursor-pointer border-dashed border-cyan-500/70 bg-cyan-50/20"
                  : "cursor-pointer border-dashed border-[#dde1e7] bg-white hover:border-[#0b0c0f]/40"
      }`}
    >
      {info ? (
        <>
          <div className="flex min-w-0 flex-1 items-center gap-1">
            {!isClosed ? (
              <span
                data-drag-handle
                onClick={(e) => e.stopPropagation()}
                aria-label="Drag slot player"
                className="touch-none -ml-0.5 flex shrink-0 cursor-grab items-center py-1 text-[#8a93a2] hover:text-[#0b0c0f] active:cursor-grabbing"
              >
                <GripVertical className="h-3.5 w-3.5" />
              </span>
            ) : null}
            <PlayerAvatar
              avatarUrl={info.avatarUrl}
              fullName={info.fullName}
              sex={info.sex}
              size="sm"
            />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold text-[#0b0c0f]">
                {info.fullName}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1">
                <span className="font-mono-tech text-[9px] text-[#5c6370]">
                  M:{info.matchesPlayed}
                </span>
                <SexBadge sex={info.sex} />
                <SkillTierBadge tier={info.skillTier} compact />
                {isLive ? (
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
                onClear(queue, slotIdx);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              className="-mr-0.5 flex min-h-[34px] min-w-[26px] shrink-0 cursor-pointer items-center justify-center text-[#5c6370] hover:text-rose-600"
              aria-label="Remove from queue"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </>
      ) : (
        <span className="font-mono-tech text-[10px] text-[#5c6370]">
          {hasSelectedSlot
            ? `SWAP (${teamLabel})`
            : isActiveTarget
              ? `+ TAP BELOW (${teamLabel})`
              : teamLabel}
        </span>
      )}
    </div>
  );
});

export function QueueBoard({
  session,
  courts,
  participants,
  onConflict,
  onOpenWalkIn,
  onOpenMerge,
}: {
  session: SessionDto;
  courts: CourtDto[];
  participants: SessionParticipantDto[];
  onConflict: (msg: string) => void;
  onOpenWalkIn?: () => void;
  onOpenMerge?: () => void;
}) {
  const queryClient = useQueryClient();
  const isClosed = session.status === "closed";

  const [boardError, setBoardError] = useState<string | null>(null);
  const [poolSearch, setPoolSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "idle">("all");
  const [sexFilter, setSexFilter] = useState<"all" | "male" | "female">("all");
  const [activeDrag, setActiveDrag] = useState<DragPayload | null>(null);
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
  const [showCheckInDrawer, setShowCheckInDrawer] = useState(false);
  const [addCourtOpen, setAddCourtOpen] = useState(false);
  const [newCourtName, setNewCourtName] = useState("");
  const [newCourtFrom, setNewCourtFrom] = useState(
    formatTimeShort(session.startTime),
  );
  const [newCourtUntil, setNewCourtUntil] = useState(
    formatTimeShort(session.endTime),
  );
  const [courtModalError, setCourtModalError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 5 },
    }),
    useSensor(HandleTouchSensor, {
      activationConstraint: { distance: 4 },
    }),
    useSensor(CardTouchSensor, {
      activationConstraint: { delay: 160, tolerance: 8 },
    }),
  );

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
    const map = new Map<string, PlayerBoardInfo>();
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

  const notCheckedInPool = useMemo(() => {
    const order = { pending: 0, absent: 1, checked_in: 2 } as const;
    return participants
      .filter((p) => p.attendanceStatus !== "checked_in")
      .sort((a, b) => {
        const diff =
          order[a.attendanceStatus] - order[b.attendanceStatus];
        if (diff !== 0) return diff;
        return a.player.fullName.localeCompare(b.player.fullName);
      });
  }, [participants]);

  const filteredNotCheckedIn = useMemo(() => {
    const q = normalizeSearchText(poolSearch);
    if (!q) return notCheckedInPool;
    return notCheckedInPool.filter((p) =>
      normalizeSearchText(p.player.fullName).includes(q),
    );
  }, [notCheckedInPool, poolSearch]);

  const availablePool = useMemo(() => {
    return participants
      .filter(
        (p) =>
          p.attendanceStatus === "checked_in" && !p.pausedForRotation,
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
  }, [
    availablePool,
    poolSearch,
    statusFilter,
    sexFilter,
    livePlayerIds,
    queuedPlayerIds,
  ]);

  const playersByTier = useMemo(() => {
    const grouped: Record<PlayerSkillTier, PlayerBoardInfo[]> = {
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

  const queueMutationKey = useMemo(
    () => ["session-queues", session.id] as const,
    [session.id],
  );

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
    onMutate: async ({ playerId, skillTier }) => {
      setBoardError(null);
      const partKey = ["session", session.id, "participants"] as const;
      await queryClient.cancelQueries({ queryKey: partKey });
      const prevParticipants = queryClient.getQueryData<{
        participants: SessionParticipantDto[];
      }>(partKey);
      if (prevParticipants) {
        queryClient.setQueryData<{ participants: SessionParticipantDto[] }>(
          partKey,
          {
            participants: prevParticipants.participants.map((p) =>
              p.playerId === playerId
                ? { ...p, player: { ...p.player, skillTier } }
                : p,
            ),
          },
        );
      }
      return { prevParticipants };
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["players"],
        refetchType: "inactive",
      });
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prevParticipants) {
        queryClient.setQueryData(
          ["session", session.id, "participants"],
          ctx.prevParticipants,
        );
      }
      handleMutationError(err, "Failed to update player skill color");
    },
  });

  const updateSlotsMutation = useMutation({
    mutationKey: queueMutationKey,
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
    onMutate: async (vars) => {
      setBoardError(null);
      setSelectedSlot(null);
      const queuesKey = ["session", session.id, "queues"] as const;
      await queryClient.cancelQueries({ queryKey: queuesKey });
      const prevQueues = queryClient.getQueryData<{
        queues: SessionQueueDto[];
      }>(queuesKey);

      if (prevQueues) {
        const nextQueues = prevQueues.queues.map((q) =>
          q.id === vars.queueId
            ? { ...q, slots: vars.slots, version: q.version + 1 }
            : q,
        );
        queryClient.setQueryData<{ queues: SessionQueueDto[] }>(queuesKey, {
          queues: nextQueues,
        });
        if (vars.slots.every(Boolean)) {
          const nextOpen = nextQueues.find((q) =>
            q.slots.some((s) => s === null),
          );
          if (nextOpen) {
            setActiveQueueId(nextOpen.id);
          }
        }
      }

      return { prevQueues };
    },
    onSuccess: (res, vars) => {
      setBoardError(null);
      setSelectedSlot(null);
      if (queryClient.isMutating({ mutationKey: queueMutationKey }) <= 1) {
        queryClient.setQueryData(["session", session.id, "queues"], res);
      }
      const updated = res.queues.find((q) => q.id === vars.queueId);
      if (updated && updated.slots.every(Boolean)) {
        const nextOpen = res.queues.find((q) => q.slots.some((s) => s === null));
        if (nextOpen) {
          setActiveQueueId(nextOpen.id);
        }
      }
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prevQueues) {
        queryClient.setQueryData(
          ["session", session.id, "queues"],
          ctx.prevQueues,
        );
      }
      void queryClient.invalidateQueries({
        queryKey: ["session", session.id, "queues"],
      });
      handleMutationError(err, "Failed to update queue");
    },
  });

  const swapMutation = useMutation({
    mutationKey: queueMutationKey,
    mutationFn: (payload: {
      fromQueueId: string;
      fromSlot: 0 | 1 | 2 | 3;
      toQueueId: string;
      toSlot: 0 | 1 | 2 | 3;
    }) =>
      apiFetch<{ queues: SessionQueueDto[] }>(
        `/api/sessions/${session.id}/queues/swap`,
        {
          method: "POST",
          body: JSON.stringify(payload),
        },
      ),
    onMutate: async (vars) => {
      setBoardError(null);
      setSelectedSlot(null);
      const queuesKey = ["session", session.id, "queues"] as const;
      await queryClient.cancelQueries({ queryKey: queuesKey });
      const prevQueues = queryClient.getQueryData<{
        queues: SessionQueueDto[];
      }>(queuesKey);

      if (prevQueues) {
        const srcQueue = prevQueues.queues.find(
          (q) => q.id === vars.fromQueueId,
        );
        const dstQueue = prevQueues.queues.find((q) => q.id === vars.toQueueId);
        if (srcQueue && dstQueue) {
          const srcPid = srcQueue.slots[vars.fromSlot];
          const dstPid = dstQueue.slots[vars.toSlot];
          const nextQueues = prevQueues.queues.map((q) => {
            if (vars.fromQueueId === vars.toQueueId && q.id === vars.fromQueueId) {
              const nextSlots = [...q.slots] as [
                string | null,
                string | null,
                string | null,
                string | null,
              ];
              nextSlots[vars.fromSlot] = dstPid;
              nextSlots[vars.toSlot] = srcPid;
              return { ...q, slots: nextSlots, version: q.version + 1 };
            }
            if (q.id === vars.fromQueueId) {
              const nextSlots = [...q.slots] as [
                string | null,
                string | null,
                string | null,
                string | null,
              ];
              nextSlots[vars.fromSlot] = dstPid;
              return { ...q, slots: nextSlots, version: q.version + 1 };
            }
            if (q.id === vars.toQueueId) {
              const nextSlots = [...q.slots] as [
                string | null,
                string | null,
                string | null,
                string | null,
              ];
              nextSlots[vars.toSlot] = srcPid;
              return { ...q, slots: nextSlots, version: q.version + 1 };
            }
            return q;
          });
          queryClient.setQueryData<{ queues: SessionQueueDto[] }>(queuesKey, {
            queues: nextQueues,
          });
        }
      }

      return { prevQueues };
    },
    onSuccess: (res) => {
      setBoardError(null);
      setSelectedSlot(null);
      if (queryClient.isMutating({ mutationKey: queueMutationKey }) <= 1) {
        queryClient.setQueryData(["session", session.id, "queues"], res);
      }
    },
    onError: (err, _vars, ctx) => {
      if (ctx?.prevQueues) {
        queryClient.setQueryData(
          ["session", session.id, "queues"],
          ctx.prevQueues,
        );
      }
      void queryClient.invalidateQueries({
        queryKey: ["session", session.id, "queues"],
      });
      handleMutationError(err, "Failed to swap queue slots");
    },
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

  const checkInMutation = useMutation({
    mutationFn: (payload: {
      participantId: string;
      version: number;
      attendanceStatus: "checked_in" | "absent" | "pending";
    }) =>
      apiFetch(
        `/api/sessions/${session.id}/participants/${payload.participantId}`,
        {
          method: "PATCH",
          body: JSON.stringify({
            version: payload.version,
            attendanceStatus: payload.attendanceStatus,
          }),
        },
      ),
    onSuccess: () => {
      setBoardError(null);
      void queryClient.invalidateQueries({
        queryKey: ["session", session.id, "participants"],
      });
      invalidateAll();
    },
    onError: (err) => handleMutationError(err, "Failed to update check-in"),
  });

  const createCourtMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/sessions/${session.id}/courts`, {
        method: "POST",
        body: JSON.stringify({
          name: newCourtName.trim(),
          sortOrder: courts.length + 1,
          availability: [
            {
              availableFrom: `${newCourtFrom}:00`,
              availableUntil: `${newCourtUntil}:00`,
            },
          ],
        }),
      }),
    onSuccess: () => {
      setCourtModalError(null);
      setAddCourtOpen(false);
      invalidateAll();
    },
    onError: (err) => {
      setCourtModalError(
        err instanceof ClientApiError ? err.message : "Failed to add court",
      );
    },
  });

  const toggleCourtMutation = useMutation({
    mutationFn: (court: CourtDto) =>
      apiFetch(`/api/sessions/${session.id}/courts/${court.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          version: court.version,
          isEnabled: !court.isEnabled,
        }),
      }),
    onSuccess: () => {
      setBoardError(null);
      invalidateAll();
    },
    onError: (err) => handleMutationError(err, "Failed to toggle court"),
  });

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

  const handleDragStart = (event: DragStartEvent) => {
    const payload = event.active.data.current as DragPayload | undefined;
    if (payload) {
      setActiveDrag(payload);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDrag(null);
    if (isClosed) return;

    const payload = event.active.data.current as DragPayload | undefined;
    const over = event.over;
    if (!payload || !over) return;

    const overData = over.data.current as DropData | undefined;
    if (!overData) return;

    if (overData.kind === "slot") {
      if (payload.source === "pool") {
        placeInSlot(overData.queue, overData.slotIndex, payload.playerId);
      } else {
        if (
          payload.queueId === overData.queue.id &&
          payload.slotIndex === overData.slotIndex
        ) {
          return;
        }
        const fromQueue = queues.find((q) => q.id === payload.queueId);
        if (fromQueue) {
          swapWithRepeatCheck(
            fromQueue,
            payload.slotIndex,
            overData.queue,
            overData.slotIndex,
          );
        } else {
          swapMutation.mutate({
            fromQueueId: payload.queueId,
            fromSlot: payload.slotIndex,
            toQueueId: overData.queue.id,
            toSlot: overData.slotIndex,
          });
        }
      }
      return;
    }

    if (overData.kind === "tier") {
      if (payload.source === "pool") {
        const currentTier = playerInfoMap.get(payload.playerId)?.skillTier;
        if (currentTier && currentTier !== overData.tier) {
          updateSkillTierMutation.mutate({
            playerId: payload.playerId,
            skillTier: overData.tier,
          });
        }
      } else {
        const srcQueue = queues.find((q) => q.id === payload.queueId);
        if (srcQueue) {
          clearSlot(srcQueue, payload.slotIndex);
        }
      }
      return;
    }

    if (overData.kind === "pool" && payload.source === "queue") {
      const srcQueue = queues.find((q) => q.id === payload.queueId);
      if (srcQueue) {
        clearSlot(srcQueue, payload.slotIndex);
      }
    }
  };

  const draggedInfo = activeDrag
    ? playerInfoMap.get(activeDrag.playerId) ?? null
    : null;

  const handlersRef = useRef({
    handleQuickAddPlayer,
    updateSkillTier: (playerId: string, skillTier: PlayerSkillTier) =>
      updateSkillTierMutation.mutate({ playerId, skillTier }),
    handleSlotTap,
    clearSlot,
  });

  useEffect(() => {
    handlersRef.current = {
      handleQuickAddPlayer,
      updateSkillTier: (playerId: string, skillTier: PlayerSkillTier) =>
        updateSkillTierMutation.mutate({ playerId, skillTier }),
      handleSlotTap,
      clearSlot,
    };
  });

  const onQuickAddPlayer = useCallback((playerId: string) => {
    handlersRef.current.handleQuickAddPlayer(playerId);
  }, []);

  const onChangePlayerSkillTier = useCallback(
    (playerId: string, skillTier: PlayerSkillTier) => {
      handlersRef.current.updateSkillTier(playerId, skillTier);
    },
    [],
  );

  const onSlotTap = useCallback(
    (targetQueue: SessionQueueDto, slotIdx: 0 | 1 | 2 | 3) => {
      handlersRef.current.handleSlotTap(targetQueue, slotIdx);
    },
    [],
  );

  const onClearSlot = useCallback(
    (queue: SessionQueueDto, slotIdx: 0 | 1 | 2 | 3) => {
      handlersRef.current.clearSlot(queue, slotIdx);
    },
    [],
  );

  const handleDragCancel = useCallback(() => setActiveDrag(null), []);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={queueBoardCollision}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div className="space-y-6">
        {/* Header Status Strip */}
        <TechBracketBox solid className="p-4">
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
                  {statsData?.playersBelowTarget ?? 0} BELOW TARGET (
                  {targetMatches})
                </span>
              </div>
            </div>

            <div className="font-mono-tech flex flex-wrap items-center gap-2 text-[11px] text-[#5c6370]">
              {selectedSlot ? (
                <>
                  <span className="border border-cyan-500 bg-cyan-50 px-2 py-0.5 font-semibold text-cyan-900">
                    SWAP: {playerInfoMap.get(selectedSlot.playerId)?.fullName}{" "}
                    — TAP ANY SLOT
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedSlot(null)}
                    className="min-h-[32px] cursor-pointer px-2 text-[#5c6370] underline hover:text-[#0b0c0f]"
                  >
                    CANCEL
                  </button>
                </>
              ) : effectiveActiveQueue ? (
                <span>
                  TAP ANY PLAYER BELOW TO ADD TO{" "}
                  <strong className="text-cyan-700">
                    QUEUE {effectiveActiveQueue.queueNumber}
                  </strong>{" "}
                  · HOLD &amp; DRAG TO MOVE/COLOR
                </span>
              ) : (
                "TAP OR HOLD & DRAG PLAYERS INTO QUEUES"
              )}
            </div>
          </div>
        </TechBracketBox>

        {boardError ? (
          <div className="font-mono-tech border border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-700">
            {boardError}
          </div>
        ) : null}

        {/* Top Row: Full-Width 3-Color Checked-In Player Board */}
        <DroppablePoolZone>
          <TechBracketBox solid className="space-y-4 p-4">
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
                    ? `· TAP CHIP TO FILL Q${effectiveActiveQueue.queueNumber} · HOLD & DRAG BETWEEN COLUMNS FOR COLOR`
                    : ""}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {!isClosed ? (
                  <TechButton
                    size="sm"
                    variant={showCheckInDrawer ? "solid" : "bracket"}
                    onClick={() => setShowCheckInDrawer((v) => !v)}
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    CHECK-IN ({notCheckedInPool.length})
                  </TechButton>
                ) : null}
                {!isClosed && onOpenWalkIn ? (
                  <TechButton size="sm" variant="solid" onClick={onOpenWalkIn}>
                    <Plus className="h-3.5 w-3.5" />
                    WALK-IN
                  </TechButton>
                ) : null}
                {!isClosed && onOpenMerge ? (
                  <TechButton size="sm" variant="bracket" onClick={onOpenMerge}>
                    <GitMerge className="h-3.5 w-3.5" />
                    MERGE SESSION
                  </TechButton>
                ) : null}
                {/* Search Box */}
                <div className="flex min-h-[38px] items-center gap-1.5 border border-[#dde1e7] bg-white px-2.5 py-1">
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
                      className="flex min-h-[30px] min-w-[30px] cursor-pointer items-center justify-center text-[#5c6370] hover:text-[#0b0c0f]"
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
                      className={`font-mono-tech min-h-[36px] cursor-pointer px-3 py-1 text-[10px] font-semibold uppercase transition ${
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
                      className={`font-mono-tech min-h-[36px] cursor-pointer px-3 py-1 text-[10px] font-semibold uppercase transition ${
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

            {!isClosed &&
            (showCheckInDrawer ||
              (poolSearch.trim().length > 0 &&
                filteredNotCheckedIn.length > 0)) ? (
              <div className="space-y-2.5 border border-cyan-300/80 bg-cyan-50/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-mono-tech text-[10px] font-semibold tracking-[0.14em] text-cyan-900 uppercase">
                    // AWAITING CHECK-IN ({filteredNotCheckedIn.length}
                    {filteredNotCheckedIn.length !== notCheckedInPool.length
                      ? ` / ${notCheckedInPool.length}`
                      : ""}
                    ) — TAP TO CHECK IN WITHOUT LEAVING QUEUES
                  </div>
                  {showCheckInDrawer ? (
                    <button
                      type="button"
                      onClick={() => setShowCheckInDrawer(false)}
                      className="font-mono-tech cursor-pointer text-[10px] text-[#5c6370] uppercase underline hover:text-[#0b0c0f]"
                    >
                      HIDE
                    </button>
                  ) : null}
                </div>

                {filteredNotCheckedIn.length === 0 ? (
                  <div className="font-mono-tech py-2 text-xs text-[#5c6370]">
                    {notCheckedInPool.length === 0
                      ? "All registered players are checked in!"
                      : "No pending/absent players match the search."}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-3">
                    {filteredNotCheckedIn.map((p) => (
                      <div
                        key={p.id}
                        className="flex min-w-0 items-center justify-between gap-2 border border-[#dde1e7] bg-white px-2.5 py-2"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <PlayerAvatar
                            avatarUrl={p.player.avatarUrl}
                            fullName={p.player.fullName}
                            sex={p.player.sex}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1">
                              <span className="truncate text-xs font-semibold text-[#0b0c0f]">
                                {p.player.fullName}
                              </span>
                              <SexBadge sex={p.player.sex} />
                            </div>
                            <div className="font-mono-tech mt-0.5 text-[9px] uppercase">
                              <span
                                className={
                                  p.attendanceStatus === "absent"
                                    ? "text-rose-700"
                                    : "text-amber-700"
                                }
                              >
                                {p.attendanceStatus}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <TechButton
                            size="sm"
                            variant="solid"
                            className="min-h-[36px]"
                            disabled={checkInMutation.isPending}
                            onClick={() =>
                              checkInMutation.mutate({
                                participantId: p.id,
                                version: p.version,
                                attendanceStatus: "checked_in",
                              })
                            }
                          >
                            <Check className="h-3.5 w-3.5" />
                            CHECK IN
                          </TechButton>
                          {p.attendanceStatus !== "absent" ? (
                            <button
                              type="button"
                              disabled={checkInMutation.isPending}
                              onClick={() =>
                                checkInMutation.mutate({
                                  participantId: p.id,
                                  version: p.version,
                                  attendanceStatus: "absent",
                                })
                              }
                              title="Mark absent"
                              className="inline-flex min-h-[36px] min-w-[36px] cursor-pointer items-center justify-center border border-[#dde1e7] bg-white text-[#5c6370] hover:border-rose-300 hover:text-rose-600 disabled:opacity-50"
                            >
                              <UserX className="h-3.5 w-3.5" />
                            </button>
                          ) : null}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}

            {availablePool.length === 0 ? (
              <div className="font-mono-tech py-8 text-center text-xs text-[#5c6370]">
                No checked-in players available. Tap CHECK-IN above or +
                WALK-IN to add players.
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

                  return (
                    <DroppableTierLane
                      key={tier}
                      tier={tier}
                      isClosed={isClosed}
                      isPoolDragging={activeDrag?.source === "pool"}
                    >
                      {(isDropOver) => (
                        <>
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
                              {isDropOver
                                ? `DROP → ${meta.label}`
                                : lanePlayers.length}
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
                                const liveCourtName =
                                  liveCourtNameByPlayerId.get(player.playerId);
                                const stagedQueues =
                                  queueNumbersByPlayerId.get(player.playerId) ??
                                  [];
                                const stagedQueuesLabel =
                                  stagedQueues.length > 0
                                    ? stagedQueues.join(", Q")
                                    : "";
                                const inActiveTarget = Boolean(
                                  effectiveActiveQueue?.slots.includes(
                                    player.playerId,
                                  ),
                                );
                                const partnerRepeatCount =
                                  activeWaitingPartnerId && !inActiveTarget
                                    ? (player.partnerCounts[
                                        activeWaitingPartnerId
                                      ] ?? 0)
                                    : 0;
                                const waitingPartnerName =
                                  activeWaitingPartnerId
                                    ? playerInfoMap.get(activeWaitingPartnerId)
                                        ?.fullName ?? null
                                    : null;
                                const prevPartnersLabel =
                                  player.previousPartners.length > 0
                                    ? player.previousPartners
                                        .map((pid) => {
                                          const name =
                                            playerInfoMap.get(pid)?.fullName ??
                                            "?";
                                          const count =
                                            player.partnerCounts[pid] ?? 1;
                                          return count > 1
                                            ? `${name} (×${count})`
                                            : name;
                                        })
                                        .join(", ")
                                    : "None";

                                return (
                                  <DraggablePoolCard
                                    key={player.playerId}
                                    player={player}
                                    isClosed={isClosed}
                                    inActiveTarget={inActiveTarget}
                                    liveCourtName={liveCourtName}
                                    stagedQueuesLabel={stagedQueuesLabel}
                                    targetMatches={targetMatches}
                                    prevPartnersLabel={prevPartnersLabel}
                                    partnerRepeatCount={partnerRepeatCount}
                                    waitingPartnerName={waitingPartnerName}
                                    activeQueueNumber={
                                      effectiveActiveQueue?.queueNumber ?? null
                                    }
                                    onQuickAdd={onQuickAddPlayer}
                                    onChangeSkillTier={onChangePlayerSkillTier}
                                  />
                                );
                              })
                            )}
                          </div>
                        </>
                      )}
                    </DroppableTierLane>
                  );
                })}
              </div>
            )}
          </TechBracketBox>
        </DroppablePoolZone>

        {/* Middle Row: 6 Ready Staging Queues (3x2 grid on iPad Landscape lg+) */}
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

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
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
                  solid
                  className={`min-w-0 space-y-3 p-3 transition-colors xl:p-3.5 ${
                    isActiveTarget
                      ? "border-cyan-600 bg-white ring-1 ring-cyan-500/40"
                      : isFull
                        ? "border-[#0b0c0f]/50 bg-white"
                        : "bg-white/90"
                  }`}
                >
                  <div
                    onClick={() => {
                      if (!isClosed) setActiveQueueId(queue.id);
                    }}
                    className={`flex min-h-[34px] items-center justify-between gap-2 border-b border-[#dde1e7] pb-2 ${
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
                        className="font-mono-tech inline-flex min-h-[32px] cursor-pointer items-center gap-1 px-2 text-[10px] text-[#5c6370] uppercase hover:text-rose-600"
                      >
                        <Trash2 className="h-3 w-3" />
                        CLEAR
                      </button>
                    ) : null}
                  </div>

                  {/* 4 Slots: Team 1 vs Team 2 */}
                  <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 xl:gap-2">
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
                        <div className="min-w-0 space-y-1.5">
                          {teamGroup.indices.map((slotIdx) => {
                            const pid = queue.slots[slotIdx];
                            const info = pid
                              ? playerInfoMap.get(pid) ?? null
                              : null;
                            const isSwapSelected =
                              selectedSlot?.queueId === queue.id &&
                              selectedSlot.slotIndex === slotIdx;

                            return (
                              <QueueSlotTile
                                key={slotIdx}
                                queue={queue}
                                slotIdx={slotIdx}
                                teamLabel={teamGroup.label}
                                pid={pid}
                                info={info}
                                isClosed={isClosed}
                                isSwapSelected={isSwapSelected}
                                hasSelectedSlot={Boolean(selectedSlot)}
                                isActiveTarget={isActiveTarget}
                                isLive={Boolean(pid && livePlayerIds.has(pid))}
                                onTap={onSlotTap}
                                onClear={onClearSlot}
                              />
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
                          className="font-mono-tech min-h-[38px] min-w-0 flex-1 border border-[#dde1e7] bg-white px-2 py-1.5 text-[11px] disabled:opacity-50"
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
                          className="min-h-[38px]"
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

        {/* Bottom Row: Live Courts Grid (3x2 on iPad Landscape lg+) */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono-tech text-xs font-semibold tracking-[0.14em] text-[#0b0c0f] uppercase">
              // LIVE COURTS ({courts.length})
            </div>
            {!isClosed ? (
              <TechButton
                size="sm"
                variant="bracket"
                onClick={() => {
                  setNewCourtName(`Court ${courts.length + 1}`);
                  setNewCourtFrom(formatTimeShort(session.startTime));
                  setNewCourtUntil(formatTimeShort(session.endTime));
                  setCourtModalError(null);
                  setAddCourtOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                ADD COURT
              </TechButton>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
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
                  solid
                  className={`space-y-3 p-4 ${
                    activeMatch
                      ? "border-cyan-500/70 bg-white"
                      : "bg-white/90"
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
                    <div className="flex items-center gap-1.5">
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
                      {!isClosed && !activeMatch ? (
                        <button
                          type="button"
                          disabled={toggleCourtMutation.isPending}
                          onClick={() => toggleCourtMutation.mutate(court)}
                          title={court.isEnabled ? "Pause court" : "Enable court"}
                          className="font-mono-tech inline-flex min-h-[32px] cursor-pointer items-center gap-1 border border-[#dde1e7] bg-white px-2 py-1 text-[10px] text-[#5c6370] uppercase hover:border-[#0b0c0f] hover:text-[#0b0c0f] disabled:opacity-50"
                        >
                          {court.isEnabled ? (
                            <>
                              <Pause className="h-3 w-3" />
                              PAUSE
                            </>
                          ) : (
                            <>
                              <Play className="h-3 w-3" />
                              ENABLE
                            </>
                          )}
                        </button>
                      ) : null}
                    </div>
                  </div>

                  {activeMatch ? (
                    <div className="space-y-3 border-t border-[#dde1e7] pt-3">
                      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-xs">
                        <div className="min-w-0">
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
                        <div className="min-w-0 text-right">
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
                            inputMode="numeric"
                            pattern="[0-9]*"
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
                            className="font-mono-tech min-h-[38px] w-14 border border-[#dde1e7] bg-[#f4f5f7] px-2 py-1 text-center text-xs"
                          />
                          <span className="font-mono-tech text-xs text-[#5c6370]">
                            :
                          </span>
                          <input
                            type="number"
                            inputMode="numeric"
                            pattern="[0-9]*"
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
                            className="font-mono-tech min-h-[38px] w-14 border border-[#dde1e7] bg-[#f4f5f7] px-2 py-1 text-center text-xs"
                          />
                          <TechButton
                            size="sm"
                            variant="solid"
                            className="min-h-[38px] flex-1"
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
                        : "Court paused — tap ENABLE above to resume."}
                    </div>
                  )}
                </TechBracketBox>
              );
            })}
          </div>
        </div>

        {/* Add Court Modal */}
        <Modal
          open={addCourtOpen}
          onClose={() => setAddCourtOpen(false)}
          overline="COURT OPERATIONS"
          title="Add Court to Session"
        >
          <div className="space-y-4">
            {courtModalError ? (
              <div className="font-mono-tech border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {courtModalError}
              </div>
            ) : null}

            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                COURT NAME *
              </label>
              <input
                type="text"
                value={newCourtName}
                onChange={(e) => setNewCourtName(e.target.value)}
                placeholder={`Court ${courts.length + 1}`}
                className="mt-1 min-h-[40px] w-full border border-[#dde1e7] bg-white px-3 py-2 text-sm text-[#0b0c0f]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  AVAILABLE FROM
                </label>
                <input
                  type="time"
                  value={newCourtFrom}
                  onChange={(e) => setNewCourtFrom(e.target.value)}
                  className="font-mono-tech mt-1 min-h-[40px] w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  AVAILABLE UNTIL
                </label>
                <input
                  type="time"
                  value={newCourtUntil}
                  onChange={(e) => setNewCourtUntil(e.target.value)}
                  className="font-mono-tech mt-1 min-h-[40px] w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <TechButton variant="ghost" onClick={() => setAddCourtOpen(false)}>
                CANCEL
              </TechButton>
              <TechButton
                variant="solid"
                disabled={!newCourtName.trim() || createCourtMutation.isPending}
                onClick={() => createCourtMutation.mutate()}
              >
                <Plus className="h-3.5 w-3.5" />
                {createCourtMutation.isPending ? "ADDING..." : "ADD COURT"}
              </TechButton>
            </div>
          </div>
        </Modal>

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
                These players already teamed up together during this session.
                Do you still want to pair them in this queue?
              </div>
            </div>

            <div className="space-y-2">
              {(pendingRepeatAction?.warnings ?? []).map((w, idx) => {
                const p1 =
                  playerInfoMap.get(w.playerId)?.fullName ?? w.playerId;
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

      {/* Floating Drag Preview for Touch & Mouse Dragging */}
      <DragOverlay dropAnimation={null}>
        {draggedInfo ? (
          <div className="no-touch-callout pointer-events-none will-change-transform inline-flex items-center gap-2 border-2 border-cyan-600 bg-white px-3 py-2 shadow-xl">
            <PlayerAvatar
              avatarUrl={draggedInfo.avatarUrl}
              fullName={draggedInfo.fullName}
              sex={draggedInfo.sex}
              size="sm"
            />
            <span className="text-xs font-bold text-[#0b0c0f]">
              {draggedInfo.fullName}
            </span>
            <SkillTierBadge tier={draggedInfo.skillTier} compact />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
