"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  ExternalLink,
  GitMerge,
  Plus,
  RefreshCw,
  Shield,
  Sun,
  Users,
} from "lucide-react";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import { AttendancePanel } from "@/components/attendance/AttendancePanel";
import { CourtsPanel } from "@/components/courts/CourtsPanel";
import { MatchesAndStatsPanel } from "@/components/matches/MatchesAndStatsPanel";
import { SkillTierPicker } from "@/components/players/SkillTierPicker";
import { ReclubResyncModal } from "@/components/reclub/ReclubResyncModal";
import { QueueBoard } from "@/components/rotations/QueueBoard";
import { MergeSessionModal } from "@/components/sessions/MergeSessionModal";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { useWakeLock } from "@/hooks/useWakeLock";
import {
  ClientApiError,
  apiFetch,
  formatTimeShort,
  formatVnd,
} from "@/lib/api/client";
import type {
  PlayerDto,
  PlayerSex,
  PlayerSkillTier,
  SelectableHostDto,
  SessionDetailDto,
  SessionParticipantDto,
} from "@/types/api";

type TabKey = "overview" | "roster" | "courts" | "rotations" | "payments" | "close";

export default function SessionWorkspacePage() {
  const params = useParams<{ id: string }>();
  const sessionId = params.id;
  const queryClient = useQueryClient();
  const wakeLock = useWakeLock();

  const [tab, setTab] = useState<TabKey>("rotations");
  const [conflictMsg, setConflictMsg] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resyncOpen, setResyncOpen] = useState(false);

  // Edit Session Modal
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editVenue, setEditVenue] = useState("");
  const [editPrice, setEditPrice] = useState(150000);
  const [editCapacity, setEditCapacity] = useState(20);
  const [editTarget, setEditTarget] = useState(9);

  // Register / Walk-in Player Modal
  const [registerOpen, setRegisterOpen] = useState(false);
  const [registerMode, setRegisterMode] = useState<"new" | "existing">("new");
  const [existingSearch, setExistingSearch] = useState("");
  const [selectedPlayerId, setSelectedPlayerId] = useState("");
  const [regType, setRegType] = useState<"registered" | "walk_in">(
    "walk_in",
  );
  const [autoExpandCapacity, setAutoExpandCapacity] = useState(true);
  const [newPlayerName, setNewPlayerName] = useState("");
  const [newPlayerSex, setNewPlayerSex] = useState<PlayerSex | null>(null);
  const [newPlayerTier, setNewPlayerTier] = useState<PlayerSkillTier>("red");
  const [newPlayerPhone, setNewPlayerPhone] = useState("");
  const [mergeOpen, setMergeOpen] = useState(false);

  // Sub-host quick edit
  const [hostsOpen, setHostsOpen] = useState(false);
  const [mainHostId, setMainHostId] = useState("");
  const [subHostIds, setSubHostIds] = useState<
    Record<
      string,
      {
        canManagePlayers: boolean;
        canManageCourts: boolean;
        canManageRotations: boolean;
        canRecordResults: boolean;
        canManagePayments: boolean;
      }
    >
  >({});

  const { data: detail, isLoading } = useQuery({
    queryKey: ["session", sessionId],
    queryFn: () => apiFetch<SessionDetailDto>(`/api/sessions/${sessionId}`),
  });

  const { data: participantsData } = useQuery({
    queryKey: ["session", sessionId, "participants"],
    queryFn: () =>
      apiFetch<{ participants: SessionParticipantDto[] }>(
        `/api/sessions/${sessionId}/participants`,
      ),
  });

  const { data: allPlayersData } = useQuery({
    queryKey: ["players", "all-for-reg"],
    queryFn: () =>
      apiFetch<{ players: PlayerDto[] }>("/api/players?limit=500"),
    enabled: registerOpen,
  });

  const { data: allHostsData } = useQuery({
    queryKey: ["selectable-hosts"],
    queryFn: () => apiFetch<{ hosts: SelectableHostDto[] }>("/api/users/hosts"),
    enabled: hostsOpen,
  });

  const statusMutation = useMutation({
    mutationFn: (nextStatus: "draft" | "open" | "in_progress") =>
      apiFetch(`/api/sessions/${sessionId}/status`, {
        method: "POST",
        body: JSON.stringify({
          status: nextStatus,
          version: detail?.session.version ?? 1,
        }),
      }),
    onSuccess: () => {
      setConflictMsg(null);
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409) {
        setConflictMsg(err.message);
      } else {
        setActionError(
          err instanceof ClientApiError ? err.message : "Status update failed",
        );
      }
    },
  });

  const updateSessionMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/sessions/${sessionId}`, {
        method: "PATCH",
        body: JSON.stringify({
          version: detail?.session.version ?? 1,
          name: editName,
          venue: editVenue,
          ticketPrice: Number(editPrice),
          maxCapacity: Number(editCapacity),
          targetMatchesPerPlayer: Number(editTarget),
        }),
      }),
    onSuccess: () => {
      setConflictMsg(null);
      setEditOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409) {
        setEditOpen(false);
        setConflictMsg(err.message);
      } else {
        setActionError(
          err instanceof ClientApiError ? err.message : "Update failed",
        );
      }
    },
  });

  const replaceHostsMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/sessions/${sessionId}/hosts`, {
        method: "PUT",
        body: JSON.stringify({
          mainHostId,
          subHosts: Object.entries(subHostIds)
            .filter(([uid]) => uid !== mainHostId)
            .map(([userId, perms]) => ({ userId, ...perms })),
        }),
      }),
    onSuccess: () => {
      setHostsOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ClientApiError ? err.message : "Failed to update hosts",
      );
    },
  });

  const registerMutation = useMutation({
    mutationFn: () =>
      apiFetch(`/api/sessions/${sessionId}/participants`, {
        method: "POST",
        body: JSON.stringify(
          registerMode === "new"
            ? {
                newPlayer: {
                  fullName: newPlayerName.trim(),
                  sex: newPlayerSex,
                  skillTier: newPlayerTier,
                  phone: newPlayerPhone.trim() || null,
                },
                registrationStatus: regType,
                autoExpandCapacity,
              }
            : {
                playerId: selectedPlayerId,
                registrationStatus: regType,
                autoExpandCapacity,
              },
        ),
      }),
    onSuccess: () => {
      setRegisterOpen(false);
      setSelectedPlayerId("");
      setExistingSearch("");
      setNewPlayerName("");
      setNewPlayerSex(null);
      setNewPlayerTier("red");
      setNewPlayerPhone("");
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ["session", sessionId] });
      void queryClient.invalidateQueries({
        queryKey: ["session", sessionId, "participants"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["session", sessionId, "stats"],
      });
      void queryClient.invalidateQueries({ queryKey: ["players"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err) => {
      setActionError(
        err instanceof ClientApiError ? err.message : "Registration failed",
      );
    },
  });

  const participants = participantsData?.participants ?? [];
  const availablePlayers = useMemo(() => {
    const enrolledIds = new Set(participants.map((p) => p.playerId));
    return (allPlayersData?.players ?? []).filter(
      (p) => !enrolledIds.has(p.id),
    );
  }, [participants, allPlayersData]);

  const filteredAvailablePlayers = useMemo(() => {
    const q = existingSearch
      .replace(/đ/g, "d")
      .replace(/Đ/g, "d")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
    if (!q) return availablePlayers;
    return availablePlayers.filter((p) => {
      const norm = p.fullName
        .replace(/đ/g, "d")
        .replace(/Đ/g, "d")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase();
      return norm.includes(q) || (p.reclubId?.toLowerCase().includes(q) ?? false);
    });
  }, [availablePlayers, existingSearch]);

  if (isLoading || !detail) {
    return (
      <div className="font-mono-tech py-12 text-center text-xs text-[#5c6370]">
        // LOADING SESSION WORKSPACE...
      </div>
    );
  }

  const { session, hosts, courts, participantCount } = detail;

  const openEdit = () => {
    setEditName(session.name);
    setEditVenue(session.venue);
    setEditPrice(session.ticketPrice);
    setEditCapacity(session.maxCapacity);
    setEditTarget(session.targetMatchesPerPlayer);
    setEditOpen(true);
  };

  const openHostsEditor = () => {
    const mh = hosts.find((h) => h.hostRole === "main_host");
    setMainHostId(mh?.userId ?? hosts[0]?.userId ?? "");
    const map: typeof subHostIds = {};
    for (const h of hosts) {
      if (h.hostRole === "sub_host") {
        map[h.userId] = {
          canManagePlayers: h.canManagePlayers,
          canManageCourts: h.canManageCourts,
          canManageRotations: h.canManageRotations,
          canRecordResults: h.canRecordResults,
          canManagePayments: h.canManagePayments,
        };
      }
    }
    setSubHostIds(map);
    setHostsOpen(true);
  };

  return (
    <div className="space-y-6">
      {/* Optimistic Conflict Banner */}
      {conflictMsg ? (
        <div className="font-mono-tech flex flex-wrap items-center justify-between gap-3 border border-amber-400 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" />
            409 CONFLICT: {conflictMsg}
          </span>
          <TechButton
            size="sm"
            variant="solid"
            onClick={() => {
              setConflictMsg(null);
              void queryClient.invalidateQueries({
                queryKey: ["session", sessionId],
              });
            }}
          >
            <RefreshCw className="h-3 w-3" />
            RELOAD LATEST
          </TechButton>
        </div>
      ) : null}

      {actionError ? (
        <div className="font-mono-tech border border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          {actionError}
        </div>
      ) : null}

      {/* Header */}
      <div className="flex flex-col justify-between gap-4 border-b border-[#dde1e7] pb-5 lg:flex-row lg:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <StatusBadge status={session.status} />
            {session.reclubMeetCode ? (
              <a
                href={
                  session.reclubUrl ||
                  `https://reclub.co/m/${session.reclubMeetCode}`
                }
                target="_blank"
                rel="noreferrer"
                className="font-mono-tech inline-flex items-center gap-1 border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-medium tracking-[0.12em] text-amber-800 uppercase hover:border-amber-500"
              >
                RECLUB: {session.reclubMeetCode}
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            ) : null}
            <span className="font-mono-tech text-[10px] tracking-[0.16em] text-[#5c6370] uppercase">
              // v{session.version} · {session.sessionDate} ·{" "}
              {formatTimeShort(session.startTime)}–{formatTimeShort(session.endTime)}
            </span>
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#0b0c0f] sm:text-3xl">
            {session.name}
          </h1>
          <div className="font-mono-tech mt-1 text-xs text-[#5c6370]">
            {session.venue} · {formatVnd(session.ticketPrice)} ·{" "}
            {participantCount}/{session.maxCapacity} PLAYERS · {courts.length}{" "}
            COURTS
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {session.status === "draft" ? (
            <TechButton
              variant="solid"
              onClick={() => statusMutation.mutate("open")}
              disabled={statusMutation.isPending}
            >
              OPEN REGISTRATION
            </TechButton>
          ) : null}
          {session.status === "open" ? (
            <TechButton
              variant="solid"
              onClick={() => statusMutation.mutate("in_progress")}
              disabled={statusMutation.isPending}
            >
              START SESSION
            </TechButton>
          ) : null}
          {session.reclubMeetCode && session.status !== "closed" ? (
            <TechButton variant="bracket" onClick={() => setResyncOpen(true)}>
              <RefreshCw className="h-3.5 w-3.5" />
              RE-SYNC FROM RECLUB
            </TechButton>
          ) : null}
          {session.status !== "closed" ? (
            <TechButton variant="bracket" onClick={() => setMergeOpen(true)}>
              <GitMerge className="h-3.5 w-3.5" />
              MERGE SESSION
            </TechButton>
          ) : null}
          {session.status !== "closed" ? (
            <TechButton variant="bracket" onClick={openEdit}>
              EDIT SETTINGS
            </TechButton>
          ) : null}
          {wakeLock.isSupported ? (
            <TechButton
              variant={wakeLock.isActive ? "solid" : "bracket"}
              onClick={() => void wakeLock.toggle()}
              title="Prevent iPad screen from auto-locking during live matches"
            >
              <Sun className="h-3.5 w-3.5" />
              {wakeLock.isActive ? "AWAKE ON" : "KEEP AWAKE"}
            </TechButton>
          ) : null}
        </div>
      </div>

      {/* Tabs */}
      <div className="font-mono-tech flex gap-1 overflow-x-auto border-b border-[#dde1e7] whitespace-nowrap">
        {(
          [
            ["rotations", "// MATCHES & ROTATIONS"],
            ["overview", "// OVERVIEW & HOSTS"],
            ["roster", `// ATTENDANCE (${participantCount})`],
            ["courts", `// COURTS (${courts.length})`],
            ["payments", "// PAYMENTS"],
            ["close", "// CLOSE"],
          ] as Array<[TabKey, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`cursor-pointer px-3 py-2.5 text-[11px] tracking-[0.14em] uppercase transition ${
              tab === key
                ? "border-b-2 border-[#0b0c0f] font-semibold text-[#0b0c0f]"
                : "text-[#5c6370] hover:text-[#0b0c0f]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Content */}
      {tab === "overview" ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <TechBracketBox className="space-y-4 p-5">
            <div className="flex items-center justify-between border-b border-[#dde1e7] pb-3">
              <div className="font-mono-tech flex items-center gap-2 text-xs font-semibold tracking-[0.14em] uppercase">
                <Shield className="h-4 w-4 text-cyan-600" />
                ASSIGNED HOSTS & PERMISSIONS
              </div>
              {session.status !== "closed" ? (
                <TechButton size="sm" variant="bracket" onClick={openHostsEditor}>
                  MANAGE HOSTS
                </TechButton>
              ) : null}
            </div>

            <div className="space-y-3">
              {hosts.map((h) => (
                <div
                  key={h.id}
                  className="border border-[#dde1e7] bg-white/80 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">{h.fullName}</div>
                      <div className="font-mono-tech text-[11px] text-[#5c6370]">
                        {h.email}
                      </div>
                    </div>
                    <StatusBadge status={h.hostRole} />
                  </div>
                  <div className="font-mono-tech mt-2 flex flex-wrap gap-2 text-[10px] text-[#5c6370]">
                    {h.canManagePlayers ? <span>[PLAYERS]</span> : null}
                    {h.canManageCourts ? <span>[COURTS]</span> : null}
                    {h.canManageRotations ? <span>[ROTATIONS]</span> : null}
                    {h.canRecordResults ? <span>[RESULTS]</span> : null}
                    {h.canManagePayments ? <span>[PAYMENTS]</span> : null}
                  </div>
                </div>
              ))}
            </div>
          </TechBracketBox>

          <TechBracketBox className="space-y-4 p-5">
            <div className="font-mono-tech border-b border-[#dde1e7] pb-3 text-xs font-semibold tracking-[0.14em] uppercase">
              INITIAL COURTS & WINDOWS
            </div>
            <div className="space-y-2">
              {courts.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between border border-[#dde1e7] bg-white/80 px-3 py-2.5"
                >
                  <span className="text-sm font-semibold">{c.name}</span>
                  <span className="font-mono-tech text-xs text-[#5c6370]">
                    {c.availability
                      .map(
                        (a) =>
                          `${formatTimeShort(a.availableFrom)}–${formatTimeShort(a.availableUntil)}`,
                      )
                      .join(", ")}
                  </span>
                </div>
              ))}
            </div>
          </TechBracketBox>
        </div>
      ) : null}

      {tab === "roster" ? (
        <AttendancePanel
          session={session}
          participants={participants}
          onOpenRegister={() => {
            setRegisterMode("new");
            setRegType("walk_in");
            setRegisterOpen(true);
          }}
          onConflict={setConflictMsg}
        />
      ) : null}

      {tab === "courts" ? (
        <CourtsPanel
          session={session}
          courts={courts}
          onConflict={setConflictMsg}
        />
      ) : null}

      {tab === "rotations" ? (
        <div className="space-y-8">
          <QueueBoard
            session={session}
            courts={courts}
            participants={participants}
            onConflict={setConflictMsg}
            onOpenWalkIn={() => {
              setRegisterMode("new");
              setRegType("walk_in");
              setRegisterOpen(true);
            }}
            onOpenMerge={() => setMergeOpen(true)}
          />
          <MatchesAndStatsPanel
            session={session}
            courts={courts}
            participants={participants}
            onConflict={setConflictMsg}
          />
        </div>
      ) : null}

      {tab === "payments" || tab === "close" ? (
        <TechBracketBox className="p-8 text-center">
          <Users className="mx-auto h-6 w-6 text-[#5c6370]" />
          <div className="font-mono-tech mt-3 text-xs tracking-[0.16em] text-[#0b0c0f] uppercase">
            // SCHEDULED FOR UPCOMING MILESTONE
          </div>
          <p className="font-mono-tech mt-1 text-xs text-[#5c6370]">
            Payments &amp; expenses (M6) and Session Closing (M7) plug into this
            tab cleanly.
          </p>
        </TechBracketBox>
      ) : null}

      {/* Edit Session Modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        overline={`SESSION SETTINGS · v${session.version}`}
        title="Edit Session Details"
      >
        <div className="space-y-4">
          <div>
            <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
              NAME
            </label>
            <input
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="mt-1 w-full border border-[#dde1e7] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
              VENUE
            </label>
            <input
              value={editVenue}
              onChange={(e) => setEditVenue(e.target.value)}
              className="mt-1 w-full border border-[#dde1e7] px-3 py-2 text-sm"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                PRICE (VND)
              </label>
              <input
                type="number"
                value={editPrice}
                onChange={(e) => setEditPrice(Number(e.target.value))}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                CAPACITY
              </label>
              <input
                type="number"
                value={editCapacity}
                onChange={(e) => setEditCapacity(Number(e.target.value))}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                TARGET MATCHES
              </label>
              <input
                type="number"
                value={editTarget}
                onChange={(e) => setEditTarget(Number(e.target.value))}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <TechButton variant="ghost" onClick={() => setEditOpen(false)}>
              CANCEL
            </TechButton>
            <TechButton
              variant="solid"
              onClick={() => updateSessionMutation.mutate()}
              disabled={updateSessionMutation.isPending}
            >
              SAVE SETTINGS
            </TechButton>
          </div>
        </div>
      </Modal>

      {/* Register / New Walk-In Player Modal */}
      <Modal
        open={registerOpen}
        onClose={() => setRegisterOpen(false)}
        overline="SESSION ROSTER"
        title="Add Walk-In or Existing Player"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 border border-[#dde1e7] bg-[#f4f5f7]">
            <button
              type="button"
              onClick={() => setRegisterMode("new")}
              className={`font-mono-tech min-h-[38px] cursor-pointer px-3 py-2 text-[11px] font-semibold uppercase transition ${
                registerMode === "new"
                  ? "bg-[#0b0c0f] text-white"
                  : "text-[#5c6370] hover:text-[#0b0c0f]"
              }`}
            >
              + NEW WALK-IN
            </button>
            <button
              type="button"
              onClick={() => setRegisterMode("existing")}
              className={`font-mono-tech min-h-[38px] cursor-pointer px-3 py-2 text-[11px] font-semibold uppercase transition ${
                registerMode === "existing"
                  ? "bg-[#0b0c0f] text-white"
                  : "text-[#5c6370] hover:text-[#0b0c0f]"
              }`}
            >
              EXISTING PLAYER ({availablePlayers.length})
            </button>
          </div>

          {registerMode === "new" ? (
            <div className="space-y-3">
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  PLAYER FULL NAME *
                </label>
                <input
                  type="text"
                  value={newPlayerName}
                  onChange={(e) => setNewPlayerName(e.target.value)}
                  placeholder="e.g. Nguyễn Văn A"
                  className="mt-1 min-h-[40px] w-full border border-[#dde1e7] bg-white px-3 py-2 text-sm text-[#0b0c0f]"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                    SEX
                  </label>
                  <div className="mt-1 inline-flex w-full border border-[#dde1e7] bg-white">
                    {(
                      [
                        { value: "male", label: "M" },
                        { value: "female", label: "F" },
                        { value: "other", label: "OTHER" },
                        { value: null, label: "—" },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => setNewPlayerSex(opt.value)}
                        className={`font-mono-tech min-h-[36px] flex-1 cursor-pointer px-2 py-1 text-[10px] font-semibold uppercase transition ${
                          newPlayerSex === opt.value
                            ? "bg-[#0b0c0f] text-white"
                            : "text-[#5c6370] hover:bg-[#f4f5f7]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                    SKILL COLOR
                  </label>
                  <div className="mt-1">
                    <SkillTierPicker
                      value={newPlayerTier}
                      onChange={setNewPlayerTier}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  PHONE (OPTIONAL)
                </label>
                <input
                  type="text"
                  value={newPlayerPhone}
                  onChange={(e) => setNewPlayerPhone(e.target.value)}
                  placeholder="09xx..."
                  className="font-mono-tech mt-1 min-h-[40px] w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs text-[#0b0c0f]"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  SEARCH EXISTING PLAYER
                </label>
                <input
                  type="text"
                  value={existingSearch}
                  onChange={(e) => setExistingSearch(e.target.value)}
                  placeholder="Type name or Reclub ID..."
                  className="font-mono-tech mt-1 min-h-[40px] w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs text-[#0b0c0f]"
                />
              </div>
              <div className="max-h-48 space-y-1 overflow-y-auto border border-[#dde1e7] bg-[#f8f9fb] p-1.5">
                {filteredAvailablePlayers.length === 0 ? (
                  <div className="font-mono-tech py-4 text-center text-xs text-[#5c6370]">
                    No matching unenrolled players. Switch to &quot;+ NEW
                    WALK-IN&quot; to create them.
                  </div>
                ) : (
                  filteredAvailablePlayers.slice(0, 60).map((p) => {
                    const selected = selectedPlayerId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSelectedPlayerId(p.id)}
                        className={`flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2 border px-2.5 py-1.5 text-left text-xs transition ${
                          selected
                            ? "border-cyan-600 bg-cyan-50 font-semibold text-[#0b0c0f]"
                            : "border-transparent bg-white text-[#0b0c0f] hover:border-[#dde1e7]"
                        }`}
                      >
                        <span className="truncate">{p.fullName}</span>
                        <span className="font-mono-tech shrink-0 text-[10px] text-[#5c6370]">
                          {p.reclubId ?? p.skillTier.toUpperCase()}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <div>
            <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
              REGISTRATION TYPE
            </label>
            <select
              value={regType}
              onChange={(e) =>
                setRegType(e.target.value as "registered" | "walk_in")
              }
              className="font-mono-tech mt-1 min-h-[40px] w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
            >
              <option value="walk_in">Walk-in (Auto checked-in)</option>
              <option value="registered">Registered (Pending check-in)</option>
            </select>
          </div>

          <label className="flex min-h-[34px] cursor-pointer items-center gap-2 text-xs text-[#0b0c0f]">
            <input
              type="checkbox"
              checked={autoExpandCapacity}
              onChange={(e) => setAutoExpandCapacity(e.target.checked)}
            />
            <span>Auto-expand session capacity if already full</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <TechButton variant="ghost" onClick={() => setRegisterOpen(false)}>
              CANCEL
            </TechButton>
            <TechButton
              variant="solid"
              disabled={
                registerMutation.isPending ||
                (registerMode === "new"
                  ? !newPlayerName.trim()
                  : !selectedPlayerId)
              }
              onClick={() => registerMutation.mutate()}
            >
              <Plus className="h-3.5 w-3.5" />
              {registerMode === "new" ? "CREATE & ADD PLAYER" : "REGISTER PLAYER"}
            </TechButton>
          </div>
        </div>
      </Modal>

      {/* Manage Hosts Modal */}
      <Modal
        open={hostsOpen}
        onClose={() => setHostsOpen(false)}
        overline="HOST PERMISSIONS"
        title="Assign Main Host & Sub-hosts"
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          <div>
            <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
              MAIN HOST
            </label>
            <select
              value={mainHostId}
              onChange={(e) => setMainHostId(e.target.value)}
              className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
            >
              {(allHostsData?.hosts ?? []).map((h) => (
                <option key={h.id} value={h.id}>
                  {h.fullName} ({h.email})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <div className="font-mono-tech text-[10px] text-[#5c6370] uppercase">
              SUB-HOSTS
            </div>
            {(allHostsData?.hosts ?? [])
              .filter((h) => h.id !== mainHostId)
              .map((h) => {
                const perms = subHostIds[h.id];
                return (
                  <div key={h.id} className="border border-[#dde1e7] p-3">
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={Boolean(perms)}
                        onChange={(e) => {
                          setSubHostIds((prev) => {
                            const next = { ...prev };
                            if (!e.target.checked) {
                              delete next[h.id];
                            } else {
                              next[h.id] = {
                                canManagePlayers: true,
                                canManageCourts: false,
                                canManageRotations: true,
                                canRecordResults: true,
                                canManagePayments: false,
                              };
                            }
                            return next;
                          });
                        }}
                      />
                      <span>{h.fullName}</span>
                    </label>
                    {perms ? (
                      <div className="font-mono-tech mt-2 flex flex-wrap gap-3 pl-5 text-[11px]">
                        {(
                          [
                            ["canManagePlayers", "Players"],
                            ["canManageCourts", "Courts"],
                            ["canManageRotations", "Rotations"],
                            ["canRecordResults", "Results"],
                            ["canManagePayments", "Payments"],
                          ] as const
                        ).map(([k, lbl]) => (
                          <label key={k} className="flex items-center gap-1">
                            <input
                              type="checkbox"
                              checked={perms[k]}
                              onChange={() =>
                                setSubHostIds((prev) => ({
                                  ...prev,
                                  [h.id]: {
                                    ...prev[h.id],
                                    [k]: !prev[h.id][k],
                                  },
                                }))
                              }
                            />
                            {lbl}
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <TechButton variant="ghost" onClick={() => setHostsOpen(false)}>
              CANCEL
            </TechButton>
            <TechButton
              variant="solid"
              disabled={replaceHostsMutation.isPending}
              onClick={() => replaceHostsMutation.mutate()}
            >
              SAVE HOSTS
            </TechButton>
          </div>
        </div>
      </Modal>

      <ReclubResyncModal
        open={resyncOpen}
        onClose={() => setResyncOpen(false)}
        sessionId={sessionId}
        sessionVersion={session.version}
        onConflict={setConflictMsg}
      />

      <MergeSessionModal
        open={mergeOpen}
        onClose={() => setMergeOpen(false)}
        targetSession={session}
      />
    </div>
  );
}
