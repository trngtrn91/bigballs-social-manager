"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { ReclubImportModal } from "@/components/reclub/ReclubImportModal";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { ClientApiError, apiFetch, formatTimeShort } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthContext";
import type { SelectableHostDto, SessionDetailDto, SessionTemplateDto } from "@/types/api";

const createSessionSchema = z.object({
  templateId: z.string().optional(),
  name: z.string().min(1, "Session name is required"),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  venue: z.string().min(1, "Venue is required"),
  ticketPrice: z.coerce.number().int().min(0),
  maxCapacity: z.coerce.number().int().min(4).max(200),
  targetMatchesPerPlayer: z.coerce.number().int().min(1).max(30),
  courtCount: z.coerce.number().int().min(1).max(32),
  status: z.enum(["draft", "open"]),
  mainHostId: z.string().min(1, "Main Host is required"),
});

type CreateSessionFormValues = z.infer<typeof createSessionSchema>;

interface SubHostSelection {
  userId: string;
  canManagePlayers: boolean;
  canManageCourts: boolean;
  canManageRotations: boolean;
  canRecordResults: boolean;
  canManagePayments: boolean;
}

function NewSessionInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialTemplateId = searchParams.get("templateId") ?? "";
  const { user } = useAuth();

  const [submitError, setSubmitError] = useState<string | null>(null);
  const [subHosts, setSubHosts] = useState<Record<string, SubHostSelection>>({});
  const [reclubOpen, setReclubOpen] = useState(false);

  const { data: templatesData } = useQuery({
    queryKey: ["templates"],
    queryFn: () =>
      apiFetch<{ templates: SessionTemplateDto[] }>("/api/templates"),
  });

  const { data: hostsData } = useQuery({
    queryKey: ["selectable-hosts"],
    queryFn: () => apiFetch<{ hosts: SelectableHostDto[] }>("/api/users/hosts"),
  });

  const todayStr = new Date().toISOString().slice(0, 10);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CreateSessionFormValues>({
    resolver: zodResolver(createSessionSchema),
    defaultValues: {
      templateId: initialTemplateId,
      name: "",
      sessionDate: todayStr,
      startTime: "18:00",
      endTime: "22:00",
      venue: "BigBalls Pickleball Club - District 2",
      ticketPrice: 150000,
      maxCapacity: 20,
      targetMatchesPerPlayer: 9,
      courtCount: 6,
      status: "open",
      mainHostId: user?.id ?? "",
    },
  });

  const selectedTemplateId = watch("templateId");
  const mainHostId = watch("mainHostId");

  useEffect(() => {
    if (user?.id && !mainHostId) {
      setValue("mainHostId", user.id);
    }
  }, [user, mainHostId, setValue]);

  useEffect(() => {
    if (!selectedTemplateId || !templatesData?.templates) return;
    const tpl = templatesData.templates.find((t) => t.id === selectedTemplateId);
    if (!tpl) return;
    setValue("name", tpl.name);
    setValue("venue", tpl.venue);
    setValue("startTime", formatTimeShort(tpl.defaultStartTime));
    setValue("endTime", formatTimeShort(tpl.defaultEndTime));
    setValue("ticketPrice", tpl.ticketPrice);
    setValue("maxCapacity", tpl.maxCapacity);
    setValue("courtCount", tpl.courtCount);
    setValue("targetMatchesPerPlayer", tpl.targetMatchesPerPlayer);
  }, [selectedTemplateId, templatesData, setValue]);

  const toggleSubHost = (hostId: string, enabled: boolean) => {
    setSubHosts((prev) => {
      const next = { ...prev };
      if (!enabled) {
        delete next[hostId];
      } else {
        next[hostId] = {
          userId: hostId,
          canManagePlayers: true,
          canManageCourts: false,
          canManageRotations: true,
          canRecordResults: true,
          canManagePayments: false,
        };
      }
      return next;
    });
  };

  const togglePerm = (
    hostId: string,
    key: keyof Omit<SubHostSelection, "userId">,
  ) => {
    setSubHosts((prev) => {
      const existing = prev[hostId];
      if (!existing) return prev;
      return {
        ...prev,
        [hostId]: {
          ...existing,
          [key]: !existing[key],
        },
      };
    });
  };

  const createMutation = useMutation({
    mutationFn: (values: CreateSessionFormValues) =>
      apiFetch<SessionDetailDto>("/api/sessions", {
        method: "POST",
        body: JSON.stringify({
          templateId: values.templateId || null,
          name: values.name,
          sessionDate: values.sessionDate,
          startTime: `${values.startTime}:00`,
          endTime: `${values.endTime}:00`,
          venue: values.venue,
          ticketPrice: values.ticketPrice,
          maxCapacity: values.maxCapacity,
          targetMatchesPerPlayer: values.targetMatchesPerPlayer,
          courtCount: values.courtCount,
          status: values.status,
          mainHostId: values.mainHostId,
          subHosts: Object.values(subHosts).filter(
            (s) => s.userId !== values.mainHostId,
          ),
        }),
      }),
    onSuccess: (detail) => {
      router.push(`/sessions/${detail.session.id}`);
    },
    onError: (err) => {
      setSubmitError(
        err instanceof ClientApiError
          ? err.message
          : "Failed to create session",
      );
    },
  });

  const hosts = hostsData?.hosts ?? [];
  const templates = templatesData?.templates ?? [];

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#dde1e7] pb-5">
        <div>
          <div className="font-mono-tech text-[10px] tracking-[0.2em] text-[#5c6370] uppercase">
            // SESSION INITIALIZATION
          </div>
          <h1 className="mt-1 text-3xl tracking-tight text-[#0b0c0f]">
            <span className="font-bold">Create </span>
            <span className="font-light">Social Session</span>
          </h1>
        </div>
        <TechButton variant="bracket" onClick={() => setReclubOpen(true)}>
          <Download className="h-3.5 w-3.5" />
          IMPORT FROM RECLUB
        </TechButton>
      </div>

      <form
        onSubmit={handleSubmit((v) => createMutation.mutate(v))}
        className="space-y-6"
      >
        <TechBracketBox className="space-y-4 p-6">
          <div>
            <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
              LOAD FROM TEMPLATE (OPTIONAL)
            </label>
            <select
              {...register("templateId")}
              className="font-mono-tech mt-1.5 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
            >
              <option value="">-- Blank Custom Session --</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.courtCount} courts · {t.ticketPrice.toLocaleString("vi-VN")} ₫)
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                SESSION NAME *
              </label>
              <input
                {...register("name")}
                placeholder="BigBalls Saturday Evening Social"
                className="mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-sm"
              />
              {errors.name ? (
                <p className="font-mono-tech mt-1 text-[11px] text-rose-600">
                  {errors.name.message}
                </p>
              ) : null}
            </div>

            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                VENUE *
              </label>
              <input
                {...register("venue")}
                className="mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                DATE
              </label>
              <input
                type="date"
                {...register("sessionDate")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                START
              </label>
              <input
                type="time"
                {...register("startTime")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                END
              </label>
              <input
                type="time"
                {...register("endTime")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                INITIAL STATUS
              </label>
              <select
                {...register("status")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
              >
                <option value="open">Open</option>
                <option value="draft">Draft</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                TICKET PRICE (VND)
              </label>
              <input
                type="number"
                {...register("ticketPrice")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                MAX CAPACITY
              </label>
              <input
                type="number"
                {...register("maxCapacity")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                COURTS
              </label>
              <input
                type="number"
                {...register("courtCount")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                TARGET MATCHES
              </label>
              <input
                type="number"
                {...register("targetMatchesPerPlayer")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
              />
            </div>
          </div>
        </TechBracketBox>

        {/* Host Assignments */}
        <TechBracketBox className="space-y-4 p-6">
          <div className="font-mono-tech text-[10px] tracking-[0.16em] text-[#5c6370] uppercase">
            // HOST ASSIGNMENT & PERMISSIONS
          </div>

          <div>
            <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
              MAIN HOST (FULL SESSION CONTROL)
            </label>
            <select
              {...register("mainHostId")}
              className="font-mono-tech mt-1 w-full border border-[#dde1e7] bg-white px-3 py-2 text-xs"
            >
              {hosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.fullName} ({h.email})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <div className="font-mono-tech text-[10px] text-[#5c6370] uppercase">
              SUB-HOSTS & GRANULAR PERMISSIONS
            </div>
            {hosts
              .filter((h) => h.id !== mainHostId)
              .map((h) => {
                const selected = subHosts[h.id];
                return (
                  <div
                    key={h.id}
                    className="border border-[#dde1e7] bg-white/80 p-3"
                  >
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={Boolean(selected)}
                        onChange={(e) => toggleSubHost(h.id, e.target.checked)}
                      />
                      <span>{h.fullName}</span>
                      <span className="font-mono-tech text-[11px] text-[#5c6370]">
                        ({h.email})
                      </span>
                    </label>

                    {selected ? (
                      <div className="font-mono-tech mt-2 flex flex-wrap gap-4 pl-5 text-[11px] text-[#5c6370]">
                        {(
                          [
                            ["canManagePlayers", "Players/Check-in"],
                            ["canManageCourts", "Courts"],
                            ["canManageRotations", "Rotations"],
                            ["canRecordResults", "Match Results"],
                            ["canManagePayments", "Payments"],
                          ] as const
                        ).map(([key, label]) => (
                          <label
                            key={key}
                            className="flex cursor-pointer items-center gap-1.5"
                          >
                            <input
                              type="checkbox"
                              checked={selected[key]}
                              onChange={() => togglePerm(h.id, key)}
                            />
                            {label}
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </div>
                );
              })}
          </div>
        </TechBracketBox>

        {submitError ? (
          <div className="font-mono-tech border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {submitError}
          </div>
        ) : null}

        <div className="flex justify-end gap-3">
          <TechButton variant="ghost" onClick={() => router.back()}>
            CANCEL
          </TechButton>
          <TechButton
            type="submit"
            variant="solid"
            disabled={isSubmitting || createMutation.isPending}
          >
            {createMutation.isPending ? "CREATING..." : "LAUNCH SESSION"}
          </TechButton>
        </div>
      </form>

      <ReclubImportModal open={reclubOpen} onClose={() => setReclubOpen(false)} />
    </div>
  );
}

export default function NewSessionPage() {
  return (
    <Suspense
      fallback={
        <div className="font-mono-tech py-12 text-center text-xs text-[#5c6370]">
          // LOADING...
        </div>
      }
    >
      <NewSessionInner />
    </Suspense>
  );
}
