"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { SexBadge } from "@/components/players/SkillTierPicker";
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
  ReclubBatchPreviewDto,
  ReclubClubPreviewDto,
  ReclubMeetPreviewDto,
  ReclubPreviewParticipantDto,
  SessionDetailDto,
  SessionTemplateDto,
} from "@/types/api";

const LAST_CLUB_URL_KEY = "bigballs_reclub_club_url";

interface RowResolution {
  selected: boolean;
  action: "create_new" | "link_existing" | "skip";
  existingPlayerId: string;
}

interface EditableMeetDraft {
  reclubMeetCode: string | null;
  reclubUrl: string | null;
  name: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  ticketPrice: number;
  maxCapacity: number;
  targetMatchesPerPlayer: number;
  courtCount: number;
  status: "draft" | "open";
  templateId: string;
  included: boolean;
  existingSessionId: string | null;
  participantKeys: string[];
  checkedInParticipantKeys?: string[];
  warnings: string[];
}

type ModalView = "input" | "club" | "meet" | "batch" | "done";

function buildInitialResolutions(
  rows: ReclubPreviewParticipantDto[],
): Record<string, RowResolution> {
  const map: Record<string, RowResolution> = {};
  for (const r of rows) {
    if (r.matchStatus === "exact_reclub_match" && r.matchedPlayer) {
      map[r.key] = {
        selected: true,
        action: "link_existing",
        existingPlayerId: r.matchedPlayer.id,
      };
    } else if (r.matchStatus === "possible_duplicate" && r.candidates[0]) {
      map[r.key] = {
        selected: true,
        action: "create_new",
        existingPlayerId: r.candidates[0].id,
      };
    } else if (r.matchStatus === "invalid") {
      map[r.key] = {
        selected: false,
        action: "skip",
        existingPlayerId: "",
      };
    } else {
      map[r.key] = {
        selected: true,
        action: "create_new",
        existingPlayerId: "",
      };
    }
  }
  return map;
}

export function ReclubImportModal({
  open,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported?: (sessionIds: string[]) => void;
}) {
  const queryClient = useQueryClient();

  const [view, setView] = useState<ModalView>("input");
  const [inputMode, setInputMode] = useState<"url" | "fallback">("url");
  const [urlInput, setUrlInput] = useState("https://reclub.co/clubs/@bigballs");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Fallback fields
  const todayStr = new Date().toISOString().slice(0, 10);
  const [fbName, setFbName] = useState("");
  const [fbVenue, setFbVenue] = useState("Bảo Hưng Pickleball Station");
  const [fbDate, setFbDate] = useState(todayStr);
  const [fbStart, setFbStart] = useState("19:00");
  const [fbEnd, setFbEnd] = useState("22:00");
  const [fbPrice, setFbPrice] = useState(130000);
  const [fbCap, setFbCap] = useState(24);
  const [fbReclubUrl, setFbReclubUrl] = useState("");
  const [fbRosterText, setFbRosterText] = useState("");

  // Club state
  const [clubPreview, setClubPreview] = useState<ReclubClubPreviewDto | null>(null);
  const [selectedClubCodes, setSelectedClubCodes] = useState<Record<string, boolean>>({});

  // Single-meet state
  const [meetPreview, setMeetPreview] = useState<ReclubMeetPreviewDto | null>(null);
  const [meetDraft, setMeetDraft] = useState<EditableMeetDraft | null>(null);

  // Batch state
  const [batchPreview, setBatchPreview] = useState<ReclubBatchPreviewDto | null>(null);
  const [batchDrafts, setBatchDrafts] = useState<EditableMeetDraft[]>([]);

  // Shared player resolutions (keyed by ReclubPreviewParticipantDto.key)
  const [resolutions, setResolutions] = useState<Record<string, RowResolution>>({});
  const [playerFilter, setPlayerFilter] = useState<"all" | "needs_review">("all");

  // Commit result
  const [importedResult, setImportedResult] = useState<{
    sessions: SessionDetailDto[];
    summary: {
      createdSessions: number;
      totalEnrolled: number;
      createdPlayersCount: number;
      linkedPlayersCount: number;
    };
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    try {
      const saved = window.localStorage.getItem(LAST_CLUB_URL_KEY);
      if (saved) setUrlInput(saved);
    } catch {
      // ignore storage errors
    }
  }, [open]);

  const resetToInput = () => {
    setView("input");
    setErrorMsg(null);
    setClubPreview(null);
    setMeetPreview(null);
    setMeetDraft(null);
    setBatchPreview(null);
    setBatchDrafts([]);
    setImportedResult(null);
  };

  const handleClose = () => {
    resetToInput();
    onClose();
  };

  const applyMeetPreview = (data: ReclubMeetPreviewDto) => {
    setMeetPreview(data);
    setMeetDraft({
      reclubMeetCode: data.meet.reclubMeetCode,
      reclubUrl: data.meet.reclubUrl,
      name: data.meet.name,
      sessionDate: data.meet.sessionDate,
      startTime: formatTimeShort(data.meet.startTime),
      endTime: formatTimeShort(data.meet.endTime),
      venue: data.meet.venue,
      ticketPrice: data.meet.ticketPrice,
      maxCapacity: data.meet.maxCapacity,
      targetMatchesPerPlayer: data.meet.targetMatchesPerPlayer,
      courtCount: data.meet.courtCount,
      status: data.meet.status,
      templateId: data.suggestedTemplateId ?? "",
      included: true,
      existingSessionId: data.existingSessionId,
      participantKeys: data.participants.map((p) => p.key),
      warnings: data.warnings,
    });
    setResolutions(buildInitialResolutions(data.participants));
    setPlayerFilter("all");
    setView("meet");
  };

  const fetchUrlMutation = useMutation({
    mutationFn: (targetUrl: string) =>
      apiFetch<ReclubClubPreviewDto | ReclubMeetPreviewDto>("/api/reclub/preview", {
        method: "POST",
        body: JSON.stringify({ mode: "url", url: targetUrl }),
      }),
    onSuccess: (data) => {
      setErrorMsg(null);
      if (data.kind === "club") {
        try {
          window.localStorage.setItem(LAST_CLUB_URL_KEY, data.club.canonicalUrl);
        } catch {
          // ignore
        }
        setClubPreview(data);
        const initialSel: Record<string, boolean> = {};
        for (const m of data.meets) {
          if (!m.existingSessionId) initialSel[m.reclubMeetCode] = false;
        }
        setSelectedClubCodes(initialSel);
        setView("club");
        return;
      }
      applyMeetPreview(data);
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ClientApiError ? err.message : "Failed to fetch from Reclub",
      );
    },
  });

  const batchPreviewMutation = useMutation({
    mutationFn: (meetCodes: string[]) =>
      apiFetch<ReclubBatchPreviewDto>("/api/reclub/preview", {
        method: "POST",
        body: JSON.stringify({ mode: "batch", meetCodes }),
      }),
    onSuccess: (data) => {
      setErrorMsg(null);
      setBatchPreview(data);
      setBatchDrafts(
        data.meets.map((item) => ({
          reclubMeetCode: item.meet.reclubMeetCode,
          reclubUrl: item.meet.reclubUrl,
          name: item.meet.name,
          sessionDate: item.meet.sessionDate,
          startTime: formatTimeShort(item.meet.startTime),
          endTime: formatTimeShort(item.meet.endTime),
          venue: item.meet.venue,
          ticketPrice: item.meet.ticketPrice,
          maxCapacity: item.meet.maxCapacity,
          targetMatchesPerPlayer: item.meet.targetMatchesPerPlayer,
          courtCount: item.meet.courtCount,
          status: item.meet.status,
          templateId: item.suggestedTemplateId ?? "",
          included: !item.existingSessionId,
          existingSessionId: item.existingSessionId,
          participantKeys: item.participantKeys,
          checkedInParticipantKeys: item.checkedInParticipantKeys ?? [],
          warnings: item.warnings,
        })),
      );
      setResolutions(buildInitialResolutions(data.players));
      setPlayerFilter("all");
      setView("batch");
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ClientApiError ? err.message : "Failed to preview selected meets",
      );
    },
  });

  const fallbackPreviewMutation = useMutation({
    mutationFn: () =>
      apiFetch<ReclubMeetPreviewDto>("/api/reclub/preview", {
        method: "POST",
        body: JSON.stringify({
          mode: "fallback",
          name: fbName,
          sessionDate: fbDate,
          startTime: fbStart,
          endTime: fbEnd,
          venue: fbVenue,
          ticketPrice: Number(fbPrice),
          maxCapacity: Number(fbCap),
          reclubUrl: fbReclubUrl.trim() || null,
          rosterText: fbRosterText,
        }),
      }),
    onSuccess: (data) => {
      setErrorMsg(null);
      applyMeetPreview(data);
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ClientApiError ? err.message : "Fallback preview failed",
      );
    },
  });

  const commitMutation = useMutation({
    mutationFn: (payload: {
      players: Array<{
        key: string;
        action: "create_new" | "link_existing" | "skip";
        existingPlayerId: string | null;
        fullName: string;
        reclubId: string | null;
        sex?: "male" | "female" | "other" | null;
        avatarUrl?: string | null;
        notes: string | null;
      }>;
      meets: Array<{
        reclubMeetCode: string | null;
        reclubUrl: string | null;
        name: string;
        sessionDate: string;
        startTime: string;
        endTime: string;
        venue: string;
        ticketPrice: number;
        maxCapacity: number;
        targetMatchesPerPlayer: number;
        status: "draft" | "open";
        templateId: string | null;
        courtCount: number;
        participantKeys: string[];
        checkedInParticipantKeys?: string[];
      }>;
    }) =>
      apiFetch<{
        sessions: SessionDetailDto[];
        summary: {
          createdSessions: number;
          totalEnrolled: number;
          createdPlayersCount: number;
          linkedPlayersCount: number;
        };
      }>("/api/reclub/import", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (res) => {
      setErrorMsg(null);
      setImportedResult(res);
      setView("done");
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["sessions"] });
      void queryClient.invalidateQueries({ queryKey: ["players"] });
      onImported?.(res.sessions.map((s) => s.session.id));
    },
    onError: (err) => {
      setErrorMsg(
        err instanceof ClientApiError ? err.message : "Import failed",
      );
    },
  });

  const activePlayersList = useMemo(() => {
    if (view === "meet" && meetPreview) return meetPreview.participants;
    if (view === "batch" && batchPreview) return batchPreview.players;
    return [];
  }, [view, meetPreview, batchPreview]);

  const templatesList: SessionTemplateDto[] = useMemo(() => {
    if (view === "meet" && meetPreview) return meetPreview.templates;
    if (view === "batch" && batchPreview) return batchPreview.templates;
    return [];
  }, [view, meetPreview, batchPreview]);

  const filteredPlayers = useMemo(() => {
    if (playerFilter === "needs_review") {
      return activePlayersList.filter((p) => p.matchStatus === "possible_duplicate");
    }
    return activePlayersList;
  }, [activePlayersList, playerFilter]);

  const selectedClubCodeList = useMemo(
    () =>
      Object.entries(selectedClubCodes)
        .filter(([, checked]) => checked)
        .map(([code]) => code),
    [selectedClubCodes],
  );

  const toggleAllHosts = (checked: boolean) => {
    setResolutions((prev) => {
      const next = { ...prev };
      for (const p of activePlayersList) {
        if (p.isHost && next[p.key]) {
          next[p.key] = { ...next[p.key], selected: checked };
        }
      }
      return next;
    });
  };

  const buildCommitPlayers = (rows: ReclubPreviewParticipantDto[]) =>
    rows.map((p) => {
      const res = resolutions[p.key];
      const action =
        !res || !res.selected ? "skip" : res.action;
      return {
        key: p.key,
        action,
        existingPlayerId:
          action === "link_existing" ? res?.existingPlayerId || null : null,
        fullName: p.fullName,
        reclubId: p.reclubId,
        sex: p.sex,
        avatarUrl: p.avatarUrl,
        notes: p.notes,
      };
    });

  const handleCommitSingle = () => {
    if (!meetPreview || !meetDraft) return;
    const selectedRows = meetPreview.participants.filter(
      (p) => resolutions[p.key]?.selected && resolutions[p.key]?.action !== "skip",
    );
    const selectedKeys = selectedRows.map((p) => p.key);
    const checkedInKeys = selectedRows
      .filter((p) => p.reclubTags.some((t) => t.trim().toLowerCase() === "checked_in"))
      .map((p) => p.key);

    commitMutation.mutate({
      players: buildCommitPlayers(meetPreview.participants),
      meets: [
        {
          reclubMeetCode: meetDraft.reclubMeetCode,
          reclubUrl: meetDraft.reclubUrl,
          name: meetDraft.name,
          sessionDate: meetDraft.sessionDate,
          startTime: `${meetDraft.startTime}:00`,
          endTime: `${meetDraft.endTime}:00`,
          venue: meetDraft.venue,
          ticketPrice: Number(meetDraft.ticketPrice),
          maxCapacity: Math.max(Number(meetDraft.maxCapacity), selectedKeys.length, 4),
          targetMatchesPerPlayer: Number(meetDraft.targetMatchesPerPlayer),
          status: meetDraft.status,
          templateId: meetDraft.templateId || null,
          courtCount: Number(meetDraft.courtCount),
          participantKeys: selectedKeys,
          checkedInParticipantKeys: checkedInKeys,
        },
      ],
    });
  };

  const handleCommitBatch = () => {
    if (!batchPreview) return;
    const includedMeets = batchDrafts.filter(
      (m) => m.included && !m.existingSessionId,
    );
    if (includedMeets.length === 0) {
      setErrorMsg("Select at least one new meet to import");
      return;
    }

    commitMutation.mutate({
      players: buildCommitPlayers(batchPreview.players),
      meets: includedMeets.map((m) => {
        const selectedKeys = m.participantKeys.filter(
          (k) => resolutions[k]?.selected && resolutions[k]?.action !== "skip",
        );
        const selectedSet = new Set(selectedKeys);
        const checkedInKeys = (m.checkedInParticipantKeys ?? []).filter((k) =>
          selectedSet.has(k),
        );
        return {
          reclubMeetCode: m.reclubMeetCode,
          reclubUrl: m.reclubUrl,
          name: m.name,
          sessionDate: m.sessionDate,
          startTime: `${m.startTime}:00`,
          endTime: `${m.endTime}:00`,
          venue: m.venue,
          ticketPrice: Number(m.ticketPrice),
          maxCapacity: Math.max(Number(m.maxCapacity), selectedKeys.length, 4),
          targetMatchesPerPlayer: Number(m.targetMatchesPerPlayer),
          status: m.status,
          templateId: m.templateId || null,
          courtCount: Number(m.courtCount),
          participantKeys: selectedKeys,
          checkedInParticipantKeys: checkedInKeys,
        };
      }),
    });
  };

  const renderPlayerReviewTable = (showMeetCodes: boolean) => {
    const hostCount = activePlayersList.filter((p) => p.isHost).length;
    const dupCount = activePlayersList.filter(
      (p) => p.matchStatus === "possible_duplicate",
    ).length;

    return (
      <TechBracketBox className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dde1e7] bg-[#f4f5f7] px-4 py-2.5">
          <div className="font-mono-tech text-[11px] font-semibold tracking-[0.12em] uppercase">
            PLAYER DEDUPLICATION ({activePlayersList.length} CONFIRMED
            {dupCount > 0 ? ` · ${dupCount} NEEDS REVIEW` : ""})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {dupCount > 0 ? (
              <TechButton
                size="sm"
                variant={playerFilter === "needs_review" ? "solid" : "bracket"}
                onClick={() =>
                  setPlayerFilter((f) =>
                    f === "needs_review" ? "all" : "needs_review",
                  )
                }
              >
                {playerFilter === "needs_review"
                  ? "SHOW ALL"
                  : `NEEDS REVIEW (${dupCount})`}
              </TechButton>
            ) : null}
            {hostCount > 0 ? (
              <TechButton
                size="sm"
                variant="ghost"
                onClick={() => toggleAllHosts(false)}
              >
                UNCHECK HOSTS ({hostCount})
              </TechButton>
            ) : null}
          </div>
        </div>

        <div className="max-h-72 overflow-y-auto">
          <table className="w-full border-collapse text-left">
            <thead className="sticky top-0 bg-white">
              <tr className="font-mono-tech border-b border-[#dde1e7] text-[10px] tracking-[0.12em] text-[#5c6370] uppercase">
                <th className="w-8 px-3 py-2">INC</th>
                <th className="px-3 py-2">PLAYER</th>
                <th className="px-3 py-2">MATCH</th>
                <th className="px-3 py-2">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dde1e7] text-xs">
              {filteredPlayers.map((p) => {
                const res = resolutions[p.key] ?? {
                  selected: true,
                  action: "create_new",
                  existingPlayerId: "",
                };
                const candidatePool = p.matchedPlayer
                  ? [p.matchedPlayer]
                  : p.candidates;

                return (
                  <tr
                    key={p.key}
                    className={!res.selected ? "bg-slate-50 opacity-60" : ""}
                  >
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={res.selected}
                        disabled={p.matchStatus === "invalid"}
                        onChange={(e) =>
                          setResolutions((prev) => ({
                            ...prev,
                            [p.key]: { ...res, selected: e.target.checked },
                          }))
                        }
                      />
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5 font-medium text-[#0b0c0f]">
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
                      </div>
                      <div className="font-mono-tech text-[10px] text-[#5c6370]">
                        {p.reclubId ?? "No Reclub ID"}
                        {p.notes ? ` · ${p.notes}` : ""}
                        {showMeetCodes && p.meetCodes?.length
                          ? ` · Meets: ${p.meetCodes.join(", ")}`
                          : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={p.matchStatus} />
                      {p.error ? (
                        <div className="font-mono-tech mt-0.5 text-[10px] text-amber-700">
                          {p.error}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-col gap-1">
                        <select
                          disabled={!res.selected}
                          value={res.action}
                          onChange={(e) => {
                            const nextAction = e.target.value as RowResolution["action"];
                            setResolutions((prev) => ({
                              ...prev,
                              [p.key]: {
                                ...res,
                                action: nextAction,
                                existingPlayerId:
                                  nextAction === "link_existing" &&
                                  !res.existingPlayerId
                                    ? (candidatePool[0]?.id ?? "")
                                    : res.existingPlayerId,
                              },
                            }));
                          }}
                          className="font-mono-tech border border-[#dde1e7] bg-white px-2 py-1 text-[11px]"
                        >
                          <option value="create_new">Create New Player</option>
                          {candidatePool.length > 0 ? (
                            <option value="link_existing">Link Existing</option>
                          ) : null}
                          <option value="skip">Skip</option>
                        </select>

                        {res.selected &&
                        res.action === "link_existing" &&
                        candidatePool.length > 0 ? (
                          <select
                            value={res.existingPlayerId}
                            onChange={(e) =>
                              setResolutions((prev) => ({
                                ...prev,
                                [p.key]: {
                                  ...res,
                                  existingPlayerId: e.target.value,
                                },
                              }))
                            }
                            className="font-mono-tech border border-cyan-300 bg-cyan-50/50 px-2 py-1 text-[10px]"
                          >
                            {candidatePool.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.fullName} ({c.reason})
                              </option>
                            ))}
                          </select>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </TechBracketBox>
    );
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      overline="RECLUB SYNC ENGINE"
      title="Import Social Sessions from Reclub"
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        {errorMsg ? (
          <div className="font-mono-tech flex flex-wrap items-center justify-between gap-2 border border-rose-300 bg-rose-50 px-3 py-2.5 text-xs text-rose-700">
            <span>{errorMsg}</span>
            {view === "input" && inputMode === "url" ? (
              <TechButton
                size="sm"
                variant="bracket"
                onClick={() => {
                  setInputMode("fallback");
                  setFbReclubUrl(urlInput);
                  setErrorMsg(null);
                }}
              >
                USE PASTE / CSV FALLBACK
              </TechButton>
            ) : null}
          </div>
        ) : null}

        {/* VIEW 1: INPUT */}
        {view === "input" ? (
          <div className="space-y-4">
            <div className="font-mono-tech flex gap-2 border-b border-[#dde1e7]">
              <button
                type="button"
                onClick={() => setInputMode("url")}
                className={`cursor-pointer px-3 py-2 text-[11px] tracking-[0.14em] uppercase ${
                  inputMode === "url"
                    ? "border-b-2 border-[#0b0c0f] font-semibold text-[#0b0c0f]"
                    : "text-[#5c6370]"
                }`}
              >
                // FETCH BY RECLUB LINK
              </button>
              <button
                type="button"
                onClick={() => setInputMode("fallback")}
                className={`cursor-pointer px-3 py-2 text-[11px] tracking-[0.14em] uppercase ${
                  inputMode === "fallback"
                    ? "border-b-2 border-[#0b0c0f] font-semibold text-[#0b0c0f]"
                    : "text-[#5c6370]"
                }`}
              >
                // PASTE / CSV FALLBACK
              </button>
            </div>

            {inputMode === "url" ? (
              <div className="space-y-3">
                <div>
                  <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                    RECLUB MEET OR CLUB LINK
                  </label>
                  <input
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="https://reclub.co/clubs/@bigballs or https://reclub.co/vi/m/LKUM3F"
                    className="font-mono-tech mt-1.5 w-full border border-[#dde1e7] bg-white px-3 py-2.5 text-xs"
                  />
                  <p className="font-mono-tech mt-1.5 text-[11px] text-[#5c6370]">
                    Paste a club URL (<code>reclub.co/clubs/@bigballs</code>) to load all
                    upcoming meets, or a single meet URL (<code>reclub.co/vi/m/LKUM3F</code>).
                  </p>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <TechButton variant="ghost" onClick={handleClose}>
                    CANCEL
                  </TechButton>
                  <TechButton
                    variant="solid"
                    disabled={!urlInput.trim() || fetchUrlMutation.isPending}
                    onClick={() => fetchUrlMutation.mutate(urlInput)}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {fetchUrlMutation.isPending ? "FETCHING..." : "FETCH FROM RECLUB"}
                  </TechButton>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                      SESSION NAME *
                    </label>
                    <input
                      value={fbName}
                      onChange={(e) => setFbName(e.target.value)}
                      placeholder="BB Social Thursday"
                      className="mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                      VENUE *
                    </label>
                    <input
                      value={fbVenue}
                      onChange={(e) => setFbVenue(e.target.value)}
                      className="mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div>
                    <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                      DATE
                    </label>
                    <input
                      type="date"
                      value={fbDate}
                      onChange={(e) => setFbDate(e.target.value)}
                      className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                      START
                    </label>
                    <input
                      type="time"
                      value={fbStart}
                      onChange={(e) => setFbStart(e.target.value)}
                      className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                      END
                    </label>
                    <input
                      type="time"
                      value={fbEnd}
                      onChange={(e) => setFbEnd(e.target.value)}
                      className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                      PRICE (VND)
                    </label>
                    <input
                      type="number"
                      value={fbPrice}
                      onChange={(e) => setFbPrice(Number(e.target.value))}
                      className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                      CAPACITY
                    </label>
                    <input
                      type="number"
                      value={fbCap}
                      onChange={(e) => setFbCap(Number(e.target.value))}
                      className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                    RECLUB LINK (OPTIONAL REFERENCE)
                  </label>
                  <input
                    value={fbReclubUrl}
                    onChange={(e) => setFbReclubUrl(e.target.value)}
                    placeholder="https://reclub.co/vi/m/..."
                    className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-1.5 text-xs"
                  />
                </div>

                <div>
                  <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                    PASTE PLAYER NAMES (ONE PER LINE) OR CSV
                  </label>
                  <textarea
                    rows={5}
                    value={fbRosterText}
                    onChange={(e) => setFbRosterText(e.target.value)}
                    placeholder={"Cee Tran\nPhát Tăng\nAnh Sa"}
                    className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <TechButton variant="ghost" onClick={handleClose}>
                    CANCEL
                  </TechButton>
                  <TechButton
                    variant="solid"
                    disabled={!fbName.trim() || !fbVenue.trim() || fallbackPreviewMutation.isPending}
                    onClick={() => fallbackPreviewMutation.mutate()}
                  >
                    {fallbackPreviewMutation.isPending ? "PARSING..." : "PREVIEW IMPORT"}
                  </TechButton>
                </div>
              </div>
            )}
          </div>
        ) : null}

        {/* VIEW 2: CLUB UPCOMING MEETS LIST */}
        {view === "club" && clubPreview ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dde1e7] pb-3">
              <div>
                <div className="font-mono-tech text-[10px] text-[#5c6370] uppercase">
                  CLUB · {clubPreview.club.slug}
                </div>
                <div className="text-base font-bold text-[#0b0c0f]">
                  {clubPreview.club.name} ({clubPreview.meets.length} upcoming meets)
                </div>
              </div>
              <TechButton size="sm" variant="ghost" onClick={resetToInput}>
                <ArrowLeft className="h-3.5 w-3.5" />
                CHANGE URL
              </TechButton>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                <TechButton
                  size="sm"
                  variant="bracket"
                  onClick={() => {
                    const next: Record<string, boolean> = {};
                    for (const m of clubPreview.meets) {
                      if (!m.existingSessionId) next[m.reclubMeetCode] = true;
                    }
                    setSelectedClubCodes(next);
                  }}
                >
                  SELECT ALL NEW
                </TechButton>
                <TechButton
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedClubCodes({})}
                >
                  CLEAR
                </TechButton>
              </div>
              <TechButton
                variant="solid"
                disabled={
                  selectedClubCodeList.length === 0 || batchPreviewMutation.isPending
                }
                onClick={() => batchPreviewMutation.mutate(selectedClubCodeList)}
              >
                {batchPreviewMutation.isPending
                  ? "LOADING ROSTERS..."
                  : `BATCH IMPORT SELECTED (${selectedClubCodeList.length})`}
              </TechButton>
            </div>

            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {clubPreview.meets.map((m) => {
                const isImported = Boolean(m.existingSessionId);
                return (
                  <TechBracketBox
                    key={m.reclubMeetCode}
                    className="flex flex-wrap items-center justify-between gap-3 p-3.5"
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        className="mt-1"
                        disabled={isImported}
                        checked={Boolean(selectedClubCodes[m.reclubMeetCode])}
                        onChange={(e) =>
                          setSelectedClubCodes((prev) => ({
                            ...prev,
                            [m.reclubMeetCode]: e.target.checked,
                          }))
                        }
                      />
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <StatusBadge
                            status={isImported ? "imported" : "reclub"}
                            label={
                              isImported
                                ? `IMPORTED · ${m.reclubMeetCode}`
                                : `NEW · ${m.reclubMeetCode}`
                            }
                          />
                          <span className="text-sm font-semibold text-[#0b0c0f]">
                            {m.name}
                          </span>
                        </div>
                        <div className="font-mono-tech mt-1 text-[11px] text-[#5c6370]">
                          {m.sessionDate} · {formatTimeShort(m.startTime)}–
                          {formatTimeShort(m.endTime)} · {m.venue} ·{" "}
                          {formatVnd(m.ticketPrice)} · {m.confirmedCount}/
                          {m.maxCapacity} players
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isImported && m.existingSessionId ? (
                        <Link
                          href={`/sessions/${m.existingSessionId}`}
                          onClick={handleClose}
                        >
                          <TechButton size="sm" variant="bracket">
                            OPEN SESSION
                          </TechButton>
                        </Link>
                      ) : (
                        <TechButton
                          size="sm"
                          variant="bracket"
                          disabled={fetchUrlMutation.isPending}
                          onClick={() => fetchUrlMutation.mutate(m.reclubUrl)}
                        >
                          PREVIEW &amp; IMPORT
                        </TechButton>
                      )}
                    </div>
                  </TechBracketBox>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* VIEW 3: SINGLE MEET PREVIEW */}
        {view === "meet" && meetPreview && meetDraft ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dde1e7] pb-3">
              <div className="flex items-center gap-2">
                {meetDraft.reclubMeetCode ? (
                  <StatusBadge
                    status="reclub"
                    label={`RECLUB · ${meetDraft.reclubMeetCode}`}
                  />
                ) : null}
                <span className="font-mono-tech text-xs text-[#5c6370]">
                  REVIEW SESSION DETAILS &amp; ROSTER
                </span>
              </div>
              <TechButton
                size="sm"
                variant="ghost"
                onClick={() => setView(clubPreview ? "club" : "input")}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                BACK
              </TechButton>
            </div>

            {meetPreview.existingSessionId ? (
              <div className="font-mono-tech flex flex-wrap items-center justify-between gap-2 border border-amber-400 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
                <span>
                  This Reclub meet ({meetDraft.reclubMeetCode}) is already imported.
                  Open the existing session to Re-sync new players instead.
                </span>
                <Link
                  href={`/sessions/${meetPreview.existingSessionId}`}
                  onClick={handleClose}
                >
                  <TechButton size="sm" variant="solid">
                    OPEN EXISTING SESSION
                  </TechButton>
                </Link>
              </div>
            ) : null}

            {meetPreview.warnings.length > 0 ? (
              <div className="font-mono-tech flex items-start gap-2 border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>{meetPreview.warnings.join(" ")}</div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  SESSION NAME
                </label>
                <input
                  value={meetDraft.name}
                  onChange={(e) =>
                    setMeetDraft({ ...meetDraft, name: e.target.value })
                  }
                  className="mt-1 w-full border border-[#dde1e7] px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  VENUE
                </label>
                <input
                  value={meetDraft.venue}
                  onChange={(e) =>
                    setMeetDraft({ ...meetDraft, venue: e.target.value })
                  }
                  className="mt-1 w-full border border-[#dde1e7] px-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  DATE
                </label>
                <input
                  type="date"
                  value={meetDraft.sessionDate}
                  onChange={(e) =>
                    setMeetDraft({ ...meetDraft, sessionDate: e.target.value })
                  }
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  START
                </label>
                <input
                  type="time"
                  value={meetDraft.startTime}
                  onChange={(e) =>
                    setMeetDraft({ ...meetDraft, startTime: e.target.value })
                  }
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  END
                </label>
                <input
                  type="time"
                  value={meetDraft.endTime}
                  onChange={(e) =>
                    setMeetDraft({ ...meetDraft, endTime: e.target.value })
                  }
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  PRICE (VND)
                </label>
                <input
                  type="number"
                  value={meetDraft.ticketPrice}
                  onChange={(e) =>
                    setMeetDraft({
                      ...meetDraft,
                      ticketPrice: Number(e.target.value),
                    })
                  }
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  CAPACITY
                </label>
                <input
                  type="number"
                  value={meetDraft.maxCapacity}
                  onChange={(e) =>
                    setMeetDraft({
                      ...meetDraft,
                      maxCapacity: Number(e.target.value),
                    })
                  }
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="sm:col-span-2">
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  COURT TEMPLATE (OPTIONAL)
                </label>
                <select
                  value={meetDraft.templateId}
                  onChange={(e) => {
                    const tid = e.target.value;
                    const tpl = templatesList.find((t) => t.id === tid);
                    setMeetDraft({
                      ...meetDraft,
                      templateId: tid,
                      courtCount: tpl ? tpl.courtCount : meetDraft.courtCount,
                      targetMatchesPerPlayer: tpl
                        ? tpl.targetMatchesPerPlayer
                        : meetDraft.targetMatchesPerPlayer,
                    });
                  }}
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">-- Default 4 Courts (Full Window) --</option>
                  {templatesList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.courtCount} courts · {t.venue})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  COURTS
                </label>
                <input
                  type="number"
                  value={meetDraft.courtCount}
                  onChange={(e) =>
                    setMeetDraft({
                      ...meetDraft,
                      courtCount: Number(e.target.value),
                    })
                  }
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-2 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                  INITIAL STATUS
                </label>
                <select
                  value={meetDraft.status}
                  onChange={(e) =>
                    setMeetDraft({
                      ...meetDraft,
                      status: e.target.value as "draft" | "open",
                    })
                  }
                  className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-2 py-1.5 text-xs"
                >
                  <option value="open">Open</option>
                  <option value="draft">Draft</option>
                </select>
              </div>
            </div>

            {renderPlayerReviewTable(false)}

            <div className="flex justify-end gap-2 pt-2">
              <TechButton variant="ghost" onClick={handleClose}>
                CANCEL
              </TechButton>
              <TechButton
                variant="solid"
                disabled={
                  Boolean(meetPreview.existingSessionId) ||
                  commitMutation.isPending
                }
                onClick={handleCommitSingle}
              >
                {commitMutation.isPending ? "IMPORTING..." : "IMPORT SESSION"}
              </TechButton>
            </div>
          </div>
        ) : null}

        {/* VIEW 4: BATCH PREVIEW */}
        {view === "batch" && batchPreview ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#dde1e7] pb-3">
              <div className="font-mono-tech text-xs text-[#5c6370]">
                BATCH IMPORT · {batchDrafts.filter((m) => m.included && !m.existingSessionId).length}{" "}
                SESSIONS · {batchPreview.summary.totalUniquePlayers} UNIQUE PLAYERS
              </div>
              <TechButton
                size="sm"
                variant="ghost"
                onClick={() => setView(clubPreview ? "club" : "input")}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                BACK TO CLUB MEETS
              </TechButton>
            </div>

            <div className="space-y-2">
              {batchDrafts.map((m, idx) => (
                <TechBracketBox
                  key={m.reclubMeetCode ?? idx}
                  className="grid grid-cols-1 items-center gap-2 p-3 sm:grid-cols-12"
                >
                  <div className="flex items-start gap-2 sm:col-span-5">
                    <input
                      type="checkbox"
                      className="mt-1"
                      disabled={Boolean(m.existingSessionId)}
                      checked={m.included && !m.existingSessionId}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setBatchDrafts((prev) =>
                          prev.map((d, i) =>
                            i === idx ? { ...d, included: checked } : d,
                          ),
                        );
                      }}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[#0b0c0f]">
                        {m.name}
                      </div>
                      <div className="font-mono-tech text-[10px] text-[#5c6370]">
                        {m.reclubMeetCode} · {m.sessionDate} {m.startTime}–{m.endTime} ·{" "}
                        {formatVnd(m.ticketPrice)} · {m.participantKeys.length} players
                      </div>
                    </div>
                  </div>

                  <div className="sm:col-span-4">
                    <select
                      disabled={!m.included || Boolean(m.existingSessionId)}
                      value={m.templateId}
                      onChange={(e) => {
                        const tid = e.target.value;
                        const tpl = templatesList.find((t) => t.id === tid);
                        setBatchDrafts((prev) =>
                          prev.map((d, i) =>
                            i === idx
                              ? {
                                  ...d,
                                  templateId: tid,
                                  courtCount: tpl ? tpl.courtCount : d.courtCount,
                                  targetMatchesPerPlayer: tpl
                                    ? tpl.targetMatchesPerPlayer
                                    : d.targetMatchesPerPlayer,
                                }
                              : d,
                          ),
                        );
                      }}
                      className="font-mono-tech w-full border border-[#dde1e7] bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="">Default 4 Courts</option>
                      {templatesList.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-2 sm:col-span-3">
                    <input
                      type="number"
                      min={1}
                      max={32}
                      title="Courts"
                      disabled={!m.included || Boolean(m.existingSessionId)}
                      value={m.courtCount}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setBatchDrafts((prev) =>
                          prev.map((d, i) =>
                            i === idx ? { ...d, courtCount: val } : d,
                          ),
                        );
                      }}
                      className="font-mono-tech w-16 border border-[#dde1e7] px-2 py-1 text-[11px]"
                    />
                    <select
                      disabled={!m.included || Boolean(m.existingSessionId)}
                      value={m.status}
                      onChange={(e) => {
                        const st = e.target.value as "draft" | "open";
                        setBatchDrafts((prev) =>
                          prev.map((d, i) =>
                            i === idx ? { ...d, status: st } : d,
                          ),
                        );
                      }}
                      className="font-mono-tech flex-1 border border-[#dde1e7] bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="open">Open</option>
                      <option value="draft">Draft</option>
                    </select>
                  </div>
                </TechBracketBox>
              ))}
            </div>

            {renderPlayerReviewTable(true)}

            <div className="flex justify-end gap-2 pt-2">
              <TechButton variant="ghost" onClick={handleClose}>
                CANCEL
              </TechButton>
              <TechButton
                variant="solid"
                disabled={
                  batchDrafts.filter((m) => m.included && !m.existingSessionId)
                    .length === 0 || commitMutation.isPending
                }
                onClick={handleCommitBatch}
              >
                {commitMutation.isPending
                  ? "IMPORTING..."
                  : `IMPORT ${batchDrafts.filter((m) => m.included && !m.existingSessionId).length} SESSIONS`}
              </TechButton>
            </div>
          </div>
        ) : null}

        {/* VIEW 5: DONE */}
        {view === "done" && importedResult ? (
          <div className="space-y-4 py-2">
            <div className="flex items-center gap-3 border border-emerald-300 bg-emerald-50 p-4 text-emerald-900">
              <CheckCircle2 className="h-5 w-5 shrink-0" />
              <div className="font-mono-tech text-xs">
                IMPORTED {importedResult.summary.createdSessions} SESSION(S) ·{" "}
                {importedResult.summary.totalEnrolled} ENROLLED ·{" "}
                {importedResult.summary.createdPlayersCount} NEW PLAYERS ·{" "}
                {importedResult.summary.linkedPlayersCount} LINKED
              </div>
            </div>

            <div className="space-y-2">
              {importedResult.sessions.map((s) => (
                <TechBracketBox
                  key={s.session.id}
                  className="flex items-center justify-between gap-3 p-3.5"
                >
                  <div>
                    <div className="text-sm font-semibold">{s.session.name}</div>
                    <div className="font-mono-tech text-[11px] text-[#5c6370]">
                      {s.session.sessionDate} · {formatTimeShort(s.session.startTime)}–
                      {formatTimeShort(s.session.endTime)} · {s.participantCount} players
                    </div>
                  </div>
                  <Link href={`/sessions/${s.session.id}`} onClick={handleClose}>
                    <TechButton size="sm" variant="solid">
                      OPEN WORKSPACE
                      <ExternalLink className="h-3 w-3" />
                    </TechButton>
                  </Link>
                </TechBracketBox>
              ))}
            </div>

            <div className="flex justify-end gap-2">
              <TechButton variant="bracket" onClick={resetToInput}>
                <RefreshCw className="h-3.5 w-3.5" />
                IMPORT MORE
              </TechButton>
              <TechButton variant="solid" onClick={handleClose}>
                DONE
              </TechButton>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}
