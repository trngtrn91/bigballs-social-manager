"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock, Pause, Play, Plus, Settings2, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { ClientApiError, apiFetch, formatTimeShort } from "@/lib/api/client";
import type { CourtDto, SessionDto } from "@/types/api";

interface WindowDraft {
  availableFrom: string;
  availableUntil: string;
}

function toMinutes(timeStr: string): number {
  const [h, m] = timeStr.slice(0, 5).split(":").map(Number);
  return h * 60 + m;
}

function fromMinutes(mins: number): string {
  const h = String(Math.floor(mins / 60)).padStart(2, "0");
  const m = String(mins % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function isAvailableAt(court: CourtDto, atTime: string): boolean {
  if (!court.isEnabled) return false;
  const target = toMinutes(atTime);
  return court.availability.some(
    (w) =>
      toMinutes(w.availableFrom) <= target &&
      target < toMinutes(w.availableUntil),
  );
}

export function CourtsPanel({
  session,
  courts,
  onConflict,
}: {
  session: SessionDto;
  courts: CourtDto[];
  onConflict: (msg: string) => void;
}) {
  const queryClient = useQueryClient();
  const isClosed = session.status === "closed";
  const sessStartMin = toMinutes(session.startTime);
  const sessEndMin = toMinutes(session.endTime);
  const totalSpan = Math.max(1, sessEndMin - sessStartMin);

  const [inspectTime, setInspectTime] = useState<string>(
    formatTimeShort(session.startTime),
  );
  const [panelError, setPanelError] = useState<string | null>(null);

  // Add / Edit Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCourt, setEditingCourt] = useState<CourtDto | null>(null);
  const [courtName, setCourtName] = useState("");
  const [sortOrder, setSortOrder] = useState(1);
  const [windows, setWindows] = useState<WindowDraft[]>([]);
  const [modalError, setModalError] = useState<string | null>(null);

  const hourlyChips = useMemo(() => {
    const chips: string[] = [];
    for (let m = sessStartMin; m < sessEndMin; m += 60) {
      chips.push(fromMinutes(m));
    }
    return chips;
  }, [sessStartMin, sessEndMin]);

  const availableCount = useMemo(
    () => courts.filter((c) => isAvailableAt(c, inspectTime)).length,
    [courts, inspectTime],
  );

  const invalidateSession = () => {
    void queryClient.invalidateQueries({ queryKey: ["session", session.id] });
  };

  const toggleMutation = useMutation({
    mutationFn: (court: CourtDto) =>
      apiFetch(`/api/sessions/${session.id}/courts/${court.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          version: court.version,
          isEnabled: !court.isEnabled,
        }),
      }),
    onSuccess: () => {
      setPanelError(null);
      invalidateSession();
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409) {
        onConflict(err.message);
      } else {
        setPanelError(
          err instanceof ClientApiError ? err.message : "Toggle failed",
        );
      }
    },
  });

  const saveMutation = useMutation({
    mutationFn: () => {
      const payloadWindows = windows.map((w) => ({
        availableFrom: `${w.availableFrom}:00`,
        availableUntil: `${w.availableUntil}:00`,
      }));
      if (editingCourt) {
        return apiFetch(
          `/api/sessions/${session.id}/courts/${editingCourt.id}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              version: editingCourt.version,
              name: courtName,
              sortOrder: Number(sortOrder),
              availability: payloadWindows,
            }),
          },
        );
      }
      return apiFetch(`/api/sessions/${session.id}/courts`, {
        method: "POST",
        body: JSON.stringify({
          name: courtName,
          sortOrder: Number(sortOrder),
          availability: payloadWindows,
        }),
      });
    },
    onSuccess: () => {
      setModalError(null);
      setModalOpen(false);
      invalidateSession();
    },
    onError: (err) => {
      if (err instanceof ClientApiError && err.status === 409 && editingCourt) {
        setModalOpen(false);
        onConflict(err.message);
      } else {
        setModalError(
          err instanceof ClientApiError ? err.message : "Failed to save court",
        );
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (courtId: string) =>
      apiFetch(`/api/sessions/${session.id}/courts/${courtId}`, {
        method: "DELETE",
      }),
    onSuccess: () => {
      setPanelError(null);
      invalidateSession();
    },
    onError: (err) => {
      setPanelError(
        err instanceof ClientApiError ? err.message : "Failed to delete court",
      );
    },
  });

  const openAddModal = () => {
    setEditingCourt(null);
    setCourtName(`Court ${courts.length + 1}`);
    setSortOrder(courts.length + 1);
    setWindows([
      {
        availableFrom: formatTimeShort(session.startTime),
        availableUntil: formatTimeShort(session.endTime),
      },
    ]);
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (court: CourtDto) => {
    setEditingCourt(court);
    setCourtName(court.name);
    setSortOrder(court.sortOrder);
    setWindows(
      court.availability.map((w) => ({
        availableFrom: formatTimeShort(w.availableFrom),
        availableUntil: formatTimeShort(w.availableUntil),
      })),
    );
    setModalError(null);
    setModalOpen(true);
  };

  const inspectPct = Math.max(
    0,
    Math.min(100, ((toMinutes(inspectTime) - sessStartMin) / totalSpan) * 100),
  );

  return (
    <div className="space-y-5">
      {/* Time-Slot Availability Inspector */}
      <TechBracketBox className="p-4">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
          <div>
            <div className="font-mono-tech flex items-center gap-2 text-[10px] tracking-[0.16em] text-[#5c6370] uppercase">
              <Clock className="h-3.5 w-3.5 text-cyan-600" />
              TIME-SLOT AVAILABILITY INSPECTOR
            </div>
            <div className="mt-1 text-sm font-semibold text-[#0b0c0f]">
              <span className="font-mono-tech text-cyan-700">
                {availableCount} / {courts.length}
              </span>{" "}
              COURTS AVAILABLE AT{" "}
              <span className="font-mono-tech">{inspectTime}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hourlyChips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => setInspectTime(chip)}
                className={`font-mono-tech cursor-pointer border px-2.5 py-1 text-[11px] transition ${
                  inspectTime === chip
                    ? "border-[#0b0c0f] bg-[#0b0c0f] text-white"
                    : "border-[#dde1e7] bg-white text-[#5c6370] hover:border-[#0b0c0f] hover:text-[#0b0c0f]"
                }`}
              >
                {chip}
              </button>
            ))}
            <input
              type="time"
              value={inspectTime}
              onChange={(e) => setInspectTime(e.target.value)}
              className="font-mono-tech border border-[#dde1e7] bg-white px-2 py-1 text-xs"
            />
            {!isClosed ? (
              <TechButton size="sm" variant="solid" onClick={openAddModal}>
                <Plus className="h-3.5 w-3.5" />
                ADD COURT
              </TechButton>
            ) : null}
          </div>
        </div>
      </TechBracketBox>

      {panelError ? (
        <div className="font-mono-tech border border-rose-300 bg-rose-50 px-4 py-2 text-xs text-rose-700">
          {panelError}
        </div>
      ) : null}

      {/* Courts Grid */}
      {courts.length === 0 ? (
        <TechBracketBox className="p-8 text-center">
          <p className="font-mono-tech text-xs text-[#5c6370]">
            No courts configured for this session yet.
          </p>
        </TechBracketBox>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {courts.map((court) => {
            const availNow = isAvailableAt(court, inspectTime);
            const badgeStatus = !court.isEnabled
              ? "paused"
              : availNow
                ? "open"
                : "closed";
            const badgeLabel = !court.isEnabled
              ? "PAUSED"
              : availNow
                ? `AVAILABLE @ ${inspectTime}`
                : `OFF WINDOW @ ${inspectTime}`;

            return (
              <TechBracketBox key={court.id} className="space-y-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-lg font-bold tracking-tight text-[#0b0c0f]">
                        {court.name}
                      </h3>
                      <span className="font-mono-tech text-[10px] text-[#5c6370]">
                        v{court.version}
                      </span>
                    </div>
                    <div className="font-mono-tech mt-1 text-xs text-[#5c6370]">
                      {court.availability
                        .map(
                          (w) =>
                            `${formatTimeShort(w.availableFrom)}–${formatTimeShort(w.availableUntil)}`,
                        )
                        .join(" · ")}
                    </div>
                  </div>
                  <StatusBadge status={badgeStatus} label={badgeLabel} />
                </div>

                {/* Procedural Session Window Timeline Bar */}
                <div>
                  <div className="font-mono-tech mb-1 flex justify-between text-[10px] text-[#5c6370]">
                    <span>{formatTimeShort(session.startTime)}</span>
                    <span>{formatTimeShort(session.endTime)}</span>
                  </div>
                  <div className="relative h-3 w-full border border-[#dde1e7] bg-[#f4f5f7]">
                    {court.availability.map((w) => {
                      const left = Math.max(
                        0,
                        ((toMinutes(w.availableFrom) - sessStartMin) /
                          totalSpan) *
                          100,
                      );
                      const width = Math.max(
                        1,
                        ((toMinutes(w.availableUntil) -
                          toMinutes(w.availableFrom)) /
                          totalSpan) *
                          100,
                      );
                      return (
                        <div
                          key={w.id}
                          style={{ left: `${left}%`, width: `${width}%` }}
                          className={`absolute inset-y-0 ${
                            court.isEnabled ? "bg-cyan-500/80" : "bg-zinc-400/50"
                          }`}
                        />
                      );
                    })}
                    {/* Current inspected time cursor */}
                    <div
                      style={{ left: `${inspectPct}%` }}
                      className="absolute -top-1 -bottom-1 w-0.5 bg-[#0b0c0f]"
                    />
                  </div>
                </div>

                {!isClosed ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#dde1e7] pt-3">
                    <div className="flex gap-2">
                      <TechButton
                        size="sm"
                        variant={court.isEnabled ? "bracket" : "solid"}
                        disabled={toggleMutation.isPending}
                        onClick={() => toggleMutation.mutate(court)}
                      >
                        {court.isEnabled ? (
                          <>
                            <Pause className="h-3 w-3" /> PAUSE
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3" /> ENABLE
                          </>
                        )}
                      </TechButton>
                      <TechButton
                        size="sm"
                        variant="bracket"
                        onClick={() => openEditModal(court)}
                      >
                        <Settings2 className="h-3 w-3" />
                        EDIT WINDOWS
                      </TechButton>
                    </div>

                    <button
                      type="button"
                      onClick={() => deleteMutation.mutate(court.id)}
                      disabled={deleteMutation.isPending}
                      className="font-mono-tech inline-flex cursor-pointer items-center gap-1 px-2 py-1 text-[10px] text-[#5c6370] uppercase hover:text-rose-600"
                      title="Delete court"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      DELETE
                    </button>
                  </div>
                ) : null}
              </TechBracketBox>
            );
          })}
        </div>
      )}

      {/* Add / Edit Court Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        overline="COURT CONFIGURATION"
        title={
          editingCourt
            ? `Edit ${editingCourt.name} (v${editingCourt.version})`
            : "Add Court"
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                COURT NAME *
              </label>
              <input
                value={courtName}
                onChange={(e) => setCourtName(e.target.value)}
                className="mt-1 w-full border border-[#dde1e7] px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                ORDER
              </label>
              <input
                type="number"
                value={sortOrder}
                onChange={(e) => setSortOrder(Number(e.target.value))}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono-tech text-[10px] text-[#5c6370] uppercase">
                AVAILABILITY WINDOWS ({formatTimeShort(session.startTime)}–
                {formatTimeShort(session.endTime)})
              </span>
              <TechButton
                size="sm"
                variant="bracket"
                onClick={() =>
                  setWindows((prev) => [
                    ...prev,
                    {
                      availableFrom: formatTimeShort(session.startTime),
                      availableUntil: formatTimeShort(session.endTime),
                    },
                  ])
                }
              >
                <Plus className="h-3 w-3" />
                ADD WINDOW
              </TechButton>
            </div>

            {windows.map((win, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="time"
                  value={win.availableFrom}
                  onChange={(e) =>
                    setWindows((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? { ...item, availableFrom: e.target.value }
                          : item,
                      ),
                    )
                  }
                  className="font-mono-tech flex-1 border border-[#dde1e7] px-2.5 py-1.5 text-xs"
                />
                <span className="font-mono-tech text-xs text-[#5c6370]">→</span>
                <input
                  type="time"
                  value={win.availableUntil}
                  onChange={(e) =>
                    setWindows((prev) =>
                      prev.map((item, i) =>
                        i === idx
                          ? { ...item, availableUntil: e.target.value }
                          : item,
                      ),
                    )
                  }
                  className="font-mono-tech flex-1 border border-[#dde1e7] px-2.5 py-1.5 text-xs"
                />
                {windows.length > 1 ? (
                  <button
                    type="button"
                    onClick={() =>
                      setWindows((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="cursor-pointer p-1.5 text-[#5c6370] hover:text-rose-600"
                    aria-label="Remove window"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            ))}
          </div>

          {modalError ? (
            <div className="font-mono-tech border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {modalError}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <TechButton variant="ghost" onClick={() => setModalOpen(false)}>
              CANCEL
            </TechButton>
            <TechButton
              variant="solid"
              disabled={!courtName.trim() || saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              {editingCourt ? "SAVE COURT" : "CREATE COURT"}
            </TechButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}
