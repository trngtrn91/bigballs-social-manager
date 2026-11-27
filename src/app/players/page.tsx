"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Pencil, Plus, Search, Upload } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { PlayerAvatar } from "@/components/players/PlayerAvatar";
import { SexBadge, SkillTierPicker } from "@/components/players/SkillTierPicker";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { ClientApiError, apiFetch } from "@/lib/api/client";
import type {
  ImportPreviewRowDto,
  PlayerDto,
  PlayerSex,
  PlayerSkillTier,
  SessionDto,
} from "@/types/api";

const playerFormSchema = z.object({
  fullName: z.string().min(1, "Full name is required"),
  reclubId: z.string().optional(),
  phone: z.string().optional(),
  sex: z.enum(["", "male", "female", "other"]).optional(),
  skillTier: z.enum(["green", "red", "orange"]),
  isMember: z.boolean().optional(),
  notes: z.string().optional(),
});

type PlayerFormValues = z.infer<typeof playerFormSchema>;

interface ImportResolutionState {
  action: "create_new" | "link_existing" | "skip";
  existingPlayerId: string | null;
}

const SAMPLE_CSV = `full_name,reclub_id,phone,sex,skill_tier,notes
Minh Nguyen,RC-BB-001,0901000001,male,red,Returning regular
Mình Nguyễn,,0909888777,male,red,Possible duplicate without Reclub ID
Anh Thu Le,RC-BB-901,0908111222,female,green,New Reclub joiner`;

export default function PlayersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [editingPlayer, setEditingPlayer] = useState<PlayerDto | null>(null);
  const [playerModalOpen, setPlayerModalOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // CSV Import Wizard state
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [targetSessionId, setTargetSessionId] = useState<string>("");
  const [previewRows, setPreviewRows] = useState<ImportPreviewRowDto[] | null>(
    null,
  );
  const [resolutions, setResolutions] = useState<
    Record<number, ImportResolutionState>
  >({});
  const [importError, setImportError] = useState<string | null>(null);
  const [importResultMsg, setImportResultMsg] = useState<string | null>(null);

  const { data: playersData, isLoading } = useQuery({
    queryKey: ["players", search],
    queryFn: () =>
      apiFetch<{ players: PlayerDto[]; total: number }>(
        `/api/players?q=${encodeURIComponent(search)}&limit=200`,
      ),
  });

  const { data: sessionsData } = useQuery({
    queryKey: ["sessions", "open-list"],
    queryFn: () => apiFetch<{ sessions: SessionDto[] }>("/api/sessions"),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<PlayerFormValues>({
    resolver: zodResolver(playerFormSchema),
  });

  const openCreateModal = () => {
    setEditingPlayer(null);
    setFormError(null);
    reset({
      fullName: "",
      reclubId: "",
      phone: "",
      sex: "",
      skillTier: "red",
      isMember: false,
      notes: "",
    });
    setPlayerModalOpen(true);
  };

  const openEditModal = (p: PlayerDto) => {
    setEditingPlayer(p);
    setFormError(null);
    reset({
      fullName: p.fullName,
      reclubId: p.reclubId ?? "",
      phone: p.phone ?? "",
      sex: p.sex ?? "",
      skillTier: p.skillTier ?? "red",
      isMember: p.isMember ?? false,
      notes: p.notes ?? "",
    });
    setPlayerModalOpen(true);
  };

  const savePlayerMutation = useMutation({
    mutationFn: async (values: PlayerFormValues) => {
      const payload = {
        fullName: values.fullName,
        reclubId: values.reclubId?.trim() || null,
        phone: values.phone?.trim() || null,
        sex: (values.sex ? values.sex : null) as PlayerSex | null,
        skillTier: values.skillTier,
        isMember: Boolean(values.isMember),
        notes: values.notes?.trim() || null,
      };
      if (editingPlayer) {
        return apiFetch(`/api/players/${editingPlayer.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
      }
      return apiFetch("/api/players", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["players"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      setPlayerModalOpen(false);
    },
    onError: (err) => {
      setFormError(
        err instanceof ClientApiError ? err.message : "Failed to save player",
      );
    },
  });

  const updateSkillTierMutation = useMutation({
    mutationFn: ({ id, skillTier }: { id: string; skillTier: PlayerSkillTier }) =>
      apiFetch(`/api/players/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ skillTier }),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["players"] });
    },
  });

  const previewMutation = useMutation({
    mutationFn: (text: string) =>
      apiFetch<{ rows: ImportPreviewRowDto[] }>("/api/players/import/preview", {
        method: "POST",
        body: JSON.stringify({ csvText: text }),
      }),
    onSuccess: (data) => {
      setImportError(null);
      setImportResultMsg(null);
      setPreviewRows(data.rows);
      const nextRes: Record<number, ImportResolutionState> = {};
      for (const r of data.rows) {
        if (r.matchStatus === "exact_reclub_match" && r.matchedPlayer) {
          nextRes[r.rowNumber] = {
            action: "link_existing",
            existingPlayerId: r.matchedPlayer.id,
          };
        } else if (r.matchStatus === "new_player") {
          nextRes[r.rowNumber] = {
            action: "create_new",
            existingPlayerId: null,
          };
        } else if (r.matchStatus === "possible_duplicate") {
          // Never auto-merge uncertain identities: default to skip/review until host picks
          nextRes[r.rowNumber] = {
            action: "skip",
            existingPlayerId: r.candidates[0]?.id ?? null,
          };
        } else {
          nextRes[r.rowNumber] = { action: "skip", existingPlayerId: null };
        }
      }
      setResolutions(nextRes);
    },
    onError: (err) => {
      setImportError(
        err instanceof ClientApiError ? err.message : "Failed to parse CSV",
      );
    },
  });

  const commitMutation = useMutation({
    mutationFn: () => {
      if (!previewRows) throw new Error("No preview");
      const rows = previewRows
        .filter((r) => r.matchStatus !== "invalid")
        .map((r) => {
          const res = resolutions[r.rowNumber] ?? {
            action: "skip" as const,
            existingPlayerId: null,
          };
          return {
            action: res.action,
            existingPlayerId:
              res.action === "link_existing" ? res.existingPlayerId : null,
            fullName: r.fullName,
            reclubId: r.reclubId,
            phone: r.phone,
            sex: r.sex,
            skillTier: r.skillTier,
            notes: r.notes,
          };
        });
      return apiFetch<{
        createdCount: number;
        linkedCount: number;
        skippedCount: number;
        enrolledCount: number;
      }>("/api/players/import/commit", {
        method: "POST",
        body: JSON.stringify({
          sessionId: targetSessionId || null,
          rows,
        }),
      });
    },
    onSuccess: (res) => {
      setImportError(null);
      setImportResultMsg(
        `Imported: ${res.createdCount} created, ${res.linkedCount} linked, ${res.skippedCount} skipped` +
          (targetSessionId ? `, ${res.enrolledCount} enrolled in session.` : "."),
      );
      void queryClient.invalidateQueries({ queryKey: ["players"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["session"] });
    },
    onError: (err) => {
      setImportError(
        err instanceof ClientApiError ? err.message : "Import commit failed",
      );
    },
  });

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
    setPreviewRows(null);
  };

  const players = playersData?.players ?? [];
  const activeSessions = (sessionsData?.sessions ?? []).filter(
    (s) => s.status !== "closed",
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[#dde1e7] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="font-mono-tech text-[10px] tracking-[0.2em] text-[#5c6370] uppercase">
            // CENTRAL PLAYER REGISTRY · {playersData?.total ?? 0} TOTAL
          </div>
          <h1 className="mt-1 text-3xl tracking-tight text-[#0b0c0f]">
            <span className="font-bold">Player </span>
            <span className="font-light">Database</span>
          </h1>
        </div>

        <div className="flex flex-wrap gap-3">
          <TechButton
            variant="bracket"
            onClick={() => {
              setImportOpen(true);
              setPreviewRows(null);
              setImportError(null);
              setImportResultMsg(null);
            }}
          >
            <Upload className="h-3.5 w-3.5" />
            RECLUB CSV IMPORT
          </TechButton>
          <TechButton variant="solid" onClick={openCreateModal}>
            <Plus className="h-3.5 w-3.5" />
            ADD PLAYER
          </TechButton>
        </div>
      </div>

      {/* Search Bar */}
      <TechBracketBox className="p-3">
        <div className="flex items-center gap-3">
          <Search className="h-4 w-4 text-[#5c6370]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by full name, Reclub ID, or phone..."
            className="font-mono-tech w-full bg-transparent text-xs text-[#0b0c0f] placeholder:text-[#5c6370] focus:outline-none"
          />
        </div>
      </TechBracketBox>

      {/* Player Table */}
      <TechBracketBox className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="font-mono-tech border-b border-[#dde1e7] bg-white/80 text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                <th className="px-4 py-3">FULL NAME</th>
                <th className="px-4 py-3">SEX</th>
                <th className="px-4 py-3">SKILL COLOR</th>
                <th className="px-4 py-3">RECLUB ID</th>
                <th className="px-4 py-3">PHONE</th>
                <th className="px-4 py-3">NOTES</th>
                <th className="px-4 py-3 text-right">ACTION</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#dde1e7] text-sm">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={7}
                    className="font-mono-tech px-4 py-8 text-center text-xs text-[#5c6370]"
                  >
                    // LOADING PLAYERS...
                  </td>
                </tr>
              ) : players.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="font-mono-tech px-4 py-8 text-center text-xs text-[#5c6370]"
                  >
                    No players match your search.
                  </td>
                </tr>
              ) : (
                players.map((p) => (
                  <tr key={p.id} className="hover:bg-white/60">
                    <td className="px-4 py-3 font-medium text-[#0b0c0f]">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <PlayerAvatar
                          avatarUrl={p.avatarUrl}
                          fullName={p.fullName}
                          sex={p.sex}
                          size="md"
                        />
                        <span>{p.fullName}</span>
                        {p.isMember ? (
                          <StatusBadge status="open" label="MEMBER" />
                        ) : null}
                      </div>
                      {(p.noShowCount ?? 0) > 0 ? (
                        <div className="mt-1">
                          <span
                            className={`font-mono-tech inline-block border px-1.5 py-0.5 text-[9px] uppercase ${
                              (p.noShowCount ?? 0) >= 3
                                ? "border-rose-300 bg-rose-50 text-rose-700"
                                : (p.noShowCount ?? 0) === 2
                                  ? "border-amber-300 bg-amber-50 text-amber-800"
                                  : "border-[#dde1e7] bg-[#f4f5f7] text-[#5c6370]"
                            }`}
                          >
                            NO-SHOWS: {p.noShowCount}
                          </span>
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <SexBadge sex={p.sex} showEmpty />
                    </td>
                    <td className="px-4 py-3">
                      <SkillTierPicker
                        value={p.skillTier}
                        disabled={updateSkillTierMutation.isPending}
                        compact
                        onChange={(nextTier) =>
                          updateSkillTierMutation.mutate({
                            id: p.id,
                            skillTier: nextTier,
                          })
                        }
                      />
                    </td>
                    <td className="font-mono-tech px-4 py-3 text-xs text-[#5c6370]">
                      {p.reclubId ?? "—"}
                    </td>
                    <td className="font-mono-tech px-4 py-3 text-xs text-[#5c6370]">
                      {p.phone ?? "—"}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-xs text-[#5c6370]">
                      {p.notes ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <TechButton
                        size="sm"
                        variant="ghost"
                        onClick={() => openEditModal(p)}
                      >
                        <Pencil className="h-3 w-3" />
                        EDIT
                      </TechButton>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </TechBracketBox>

      {/* Add / Edit Player Modal */}
      <Modal
        open={playerModalOpen}
        onClose={() => setPlayerModalOpen(false)}
        overline="PLAYER RECORD"
        title={editingPlayer ? `Edit ${editingPlayer.fullName}` : "Add New Player"}
      >
        <form
          onSubmit={handleSubmit((v) => savePlayerMutation.mutate(v))}
          className="space-y-4"
        >
          <div>
            <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
              FULL NAME *
            </label>
            <input
              {...register("fullName")}
              className="mt-1 w-full border border-[#dde1e7] px-3 py-2 text-sm focus:border-[#0b0c0f] focus:outline-none"
            />
            {errors.fullName ? (
              <p className="font-mono-tech mt-1 text-[11px] text-rose-600">
                {errors.fullName.message}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                RECLUB ID
              </label>
              <input
                {...register("reclubId")}
                placeholder="RC-BB-101"
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs focus:border-[#0b0c0f] focus:outline-none"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                PHONE
              </label>
              <input
                {...register("phone")}
                placeholder="0901234567"
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs focus:border-[#0b0c0f] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                SEX
              </label>
              <select
                {...register("sex")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs focus:border-[#0b0c0f] focus:outline-none"
              >
                <option value="">Not specified</option>
                <option value="male">Male (M)</option>
                <option value="female">Female (F)</option>
                <option value="other">Other (O)</option>
              </select>
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                SKILL COLOR
              </label>
              <select
                {...register("skillTier")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs focus:border-[#0b0c0f] focus:outline-none"
              >
                <option value="green">Green — Lowest / Beginner</option>
                <option value="red">Red — Average / Middle</option>
                <option value="orange">Orange — Best / Top</option>
              </select>
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 border border-[#dde1e7] bg-[#f4f5f7] px-3 py-2 text-xs">
            <input type="checkbox" {...register("isMember")} />
            <span className="font-mono-tech uppercase">
              CLUB MEMBER (EXEMPT FROM SESSION TICKET FEES)
            </span>
          </label>

          <div>
            <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
              NOTES
            </label>
            <textarea
              rows={2}
              {...register("notes")}
              className="mt-1 w-full border border-[#dde1e7] px-3 py-2 text-sm focus:border-[#0b0c0f] focus:outline-none"
            />
          </div>

          {formError ? (
            <div className="font-mono-tech border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <TechButton
              variant="ghost"
              onClick={() => setPlayerModalOpen(false)}
            >
              CANCEL
            </TechButton>
            <TechButton
              type="submit"
              variant="solid"
              disabled={isSubmitting || savePlayerMutation.isPending}
            >
              {editingPlayer ? "SAVE CHANGES" : "CREATE PLAYER"}
            </TechButton>
          </div>
        </form>
      </Modal>

      {/* Reclub CSV Import & Duplicate Resolution Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        overline="RECLUB EVENT IMPORT"
        title="CSV Import & Manual Duplicate Resolution"
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                UPLOAD .CSV FILE
              </label>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                className="font-mono-tech mt-1.5 w-full border border-[#dde1e7] bg-[#f4f5f7] px-3 py-2 text-xs"
              />
            </div>

            <div>
              <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
                OPTIONAL: ENROLL INTO SESSION
              </label>
              <select
                value={targetSessionId}
                onChange={(e) => setTargetSessionId(e.target.value)}
                className="font-mono-tech mt-1.5 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
              >
                <option value="">-- Database only (do not enroll) --</option>
                {activeSessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.sessionDate})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
              CSV DATA (EDIT OR PASTE DIRECTLY)
            </label>
            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => {
                setCsvText(e.target.value);
                setPreviewRows(null);
              }}
              className="font-mono-tech mt-1.5 w-full border border-[#dde1e7] bg-[#f4f5f7] p-3 text-xs focus:border-[#0b0c0f] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <TechButton
              variant="bracket"
              onClick={() => previewMutation.mutate(csvText)}
              disabled={previewMutation.isPending || !csvText.trim()}
            >
              {previewMutation.isPending
                ? "ANALYZING DUPLICATES..."
                : "1. PREVIEW & DETECT DUPLICATES"}
            </TechButton>

            {previewRows ? (
              <TechButton
                variant="solid"
                onClick={() => commitMutation.mutate()}
                disabled={commitMutation.isPending}
              >
                {commitMutation.isPending
                  ? "IMPORTING..."
                  : "2. COMMIT RESOLVED ROWS"}
              </TechButton>
            ) : null}
          </div>

          {importError ? (
            <div className="font-mono-tech border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {importError}
            </div>
          ) : null}

          {importResultMsg ? (
            <div className="font-mono-tech flex items-center gap-2 border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              <CheckCircle2 className="h-4 w-4" />
              {importResultMsg}
            </div>
          ) : null}

          {previewRows ? (
            <div className="max-h-80 overflow-y-auto border border-[#dde1e7]">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="font-mono-tech sticky top-0 border-b border-[#dde1e7] bg-[#f4f5f7] text-[10px] tracking-[0.12em] text-[#5c6370] uppercase">
                    <th className="px-3 py-2">ROW</th>
                    <th className="px-3 py-2">CSV PLAYER</th>
                    <th className="px-3 py-2">DETECTION</th>
                    <th className="px-3 py-2">HOST RESOLUTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#dde1e7] bg-white">
                  {previewRows.map((row) => {
                    const res = resolutions[row.rowNumber];
                    return (
                      <tr key={row.rowNumber}>
                        <td className="font-mono-tech px-3 py-2.5 text-[#5c6370]">
                          #{row.rowNumber}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-[#0b0c0f]">
                            {row.fullName || "(empty)"}
                          </div>
                          <div className="font-mono-tech text-[10px] text-[#5c6370]">
                            {row.reclubId ?? "no reclub"} · {row.phone ?? "no phone"} ·{" "}
                            {row.sex ?? "sex —"} · {row.skillTier.toUpperCase()}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <StatusBadge status={row.matchStatus} />
                          {row.matchedPlayer ? (
                            <div className="font-mono-tech mt-1 text-[10px] text-cyan-800">
                              Matched: {row.matchedPlayer.fullName} (
                              {row.matchedPlayer.reclubId})
                            </div>
                          ) : null}
                          {row.matchStatus === "possible_duplicate" ? (
                            <div className="font-mono-tech mt-1 flex items-center gap-1 text-[10px] text-amber-700">
                              <AlertTriangle className="h-3 w-3" />
                              Review manually — never auto-merged
                            </div>
                          ) : null}
                          {row.error ? (
                            <div className="font-mono-tech mt-1 text-[10px] text-rose-600">
                              {row.error}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5">
                          {row.matchStatus === "invalid" ? (
                            <span className="font-mono-tech text-[10px] text-rose-600">
                              SKIPPED (INVALID)
                            </span>
                          ) : (
                            <div className="space-y-1.5">
                              <select
                                value={res?.action ?? "skip"}
                                onChange={(e) => {
                                  const nextAction = e.target.value as
                                    | "create_new"
                                    | "link_existing"
                                    | "skip";
                                  setResolutions((prev) => ({
                                    ...prev,
                                    [row.rowNumber]: {
                                      action: nextAction,
                                      existingPlayerId:
                                        prev[row.rowNumber]?.existingPlayerId ??
                                        row.matchedPlayer?.id ??
                                        row.candidates[0]?.id ??
                                        null,
                                    },
                                  }));
                                }}
                                className="font-mono-tech w-full border border-[#dde1e7] px-2 py-1 text-[11px]"
                              >
                                <option value="create_new">
                                  Create New Player
                                </option>
                                {(row.matchedPlayer ||
                                  row.candidates.length > 0) ? (
                                  <option value="link_existing">
                                    Link Existing Player
                                  </option>
                                ) : null}
                                <option value="skip">Skip Row</option>
                              </select>

                              {res?.action === "link_existing" &&
                              row.candidates.length > 0 ? (
                                <select
                                  value={res.existingPlayerId ?? ""}
                                  onChange={(e) =>
                                    setResolutions((prev) => ({
                                      ...prev,
                                      [row.rowNumber]: {
                                        ...prev[row.rowNumber],
                                        existingPlayerId: e.target.value,
                                      },
                                    }))
                                  }
                                  className="font-mono-tech w-full border border-amber-300 bg-amber-50 px-2 py-1 text-[11px]"
                                >
                                  {row.candidates.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.fullName} ({c.reason})
                                    </option>
                                  ))}
                                </select>
                              ) : null}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
