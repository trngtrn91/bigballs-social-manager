"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Modal } from "@/components/ui/Modal";
import { TechBracketBox } from "@/components/ui/TechBracketBox";
import { TechButton } from "@/components/ui/TechButton";
import { ClientApiError, apiFetch, formatTimeShort, formatVnd } from "@/lib/api/client";
import type { SessionTemplateDto } from "@/types/api";

const templateSchema = z.object({
  name: z.string().min(1, "Template name required"),
  venue: z.string().min(1, "Venue required"),
  defaultStartTime: z.string().regex(/^\d{2}:\d{2}$/),
  defaultEndTime: z.string().regex(/^\d{2}:\d{2}$/),
  ticketPrice: z.coerce.number().int().min(0),
  maxCapacity: z.coerce.number().int().min(4).max(200),
  courtCount: z.coerce.number().int().min(1).max(32),
  targetMatchesPerPlayer: z.coerce.number().int().min(1).max(30),
});

type TemplateFormValues = z.infer<typeof templateSchema>;

export default function TemplatesPage() {
  const queryClient = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["templates"],
    queryFn: () =>
      apiFetch<{ templates: SessionTemplateDto[] }>("/api/templates"),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<TemplateFormValues>({
    resolver: zodResolver(templateSchema),
    defaultValues: {
      name: "",
      venue: "BigBalls Pickleball Club - District 2",
      defaultStartTime: "18:00",
      defaultEndTime: "22:00",
      ticketPrice: 150000,
      maxCapacity: 20,
      courtCount: 6,
      targetMatchesPerPlayer: 9,
    },
  });

  const createMutation = useMutation({
    mutationFn: (values: TemplateFormValues) => {
      const courtConfigs = Array.from({ length: values.courtCount }, (_, i) => ({
        name: `Court ${i + 1}`,
        availableFrom: `${values.defaultStartTime}:00`,
        availableUntil: `${values.defaultEndTime}:00`,
      }));
      return apiFetch("/api/templates", {
        method: "POST",
        body: JSON.stringify({
          ...values,
          defaultStartTime: `${values.defaultStartTime}:00`,
          defaultEndTime: `${values.defaultEndTime}:00`,
          courtConfigs,
        }),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["templates"] });
      setModalOpen(false);
      reset();
    },
    onError: (err) => {
      setFormError(
        err instanceof ClientApiError ? err.message : "Failed to save template",
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/templates/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["templates"] });
    },
  });

  const templates = data?.templates ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[#dde1e7] pb-5 sm:flex-row sm:items-end">
        <div>
          <div className="font-mono-tech text-[10px] tracking-[0.2em] text-[#5c6370] uppercase">
            // REUSABLE BLUEPRINTS · VND
          </div>
          <h1 className="mt-1 text-3xl tracking-tight text-[#0b0c0f]">
            <span className="font-bold">Session </span>
            <span className="font-light">Templates</span>
          </h1>
        </div>
        <TechButton
          variant="solid"
          onClick={() => {
            setFormError(null);
            setModalOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          NEW TEMPLATE
        </TechButton>
      </div>

      {isLoading ? (
        <div className="font-mono-tech py-12 text-center text-xs text-[#5c6370]">
          // LOADING TEMPLATES...
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {templates.map((tpl) => (
            <TechBracketBox
              key={tpl.id}
              className="flex flex-col justify-between p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h2 className="text-lg font-bold tracking-tight text-[#0b0c0f]">
                    {tpl.name}
                  </h2>
                  <button
                    type="button"
                    onClick={() => deleteMutation.mutate(tpl.id)}
                    className="cursor-pointer p-1 text-[#5c6370] hover:text-rose-600"
                    title="Delete template"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                <div className="font-mono-tech mt-3 space-y-1.5 text-xs text-[#5c6370]">
                  <div>
                    VENUE: <span className="text-[#0b0c0f]">{tpl.venue}</span>
                  </div>
                  <div>
                    HOURS:{" "}
                    <span className="text-[#0b0c0f]">
                      {formatTimeShort(tpl.defaultStartTime)}–
                      {formatTimeShort(tpl.defaultEndTime)}
                    </span>
                  </div>
                  <div>
                    PRICE:{" "}
                    <span className="font-semibold text-[#0b0c0f]">
                      {formatVnd(tpl.ticketPrice)}
                    </span>
                  </div>
                  <div>
                    COURTS: <span className="text-[#0b0c0f]">{tpl.courtCount}</span> ·
                    CAP: <span className="text-[#0b0c0f]">{tpl.maxCapacity}</span> ·
                    TARGET:{" "}
                    <span className="text-[#0b0c0f]">
                      {tpl.targetMatchesPerPlayer}
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-5 border-t border-[#dde1e7] pt-3">
                <Link href={`/sessions/new?templateId=${tpl.id}`}>
                  <TechButton variant="bracket" size="sm" className="w-full">
                    USE TEMPLATE <ArrowRight className="h-3 w-3" />
                  </TechButton>
                </Link>
              </div>
            </TechBracketBox>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        overline="SESSION TEMPLATE"
        title="Create Reusable Template"
      >
        <form
          onSubmit={handleSubmit((v) => createMutation.mutate(v))}
          className="space-y-4"
        >
          <div>
            <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
              TEMPLATE NAME *
            </label>
            <input
              {...register("name")}
              placeholder="Friday Night Social"
              className="mt-1 w-full border border-[#dde1e7] px-3 py-2 text-sm"
            />
            {errors.name ? (
              <p className="font-mono-tech mt-1 text-[11px] text-rose-600">
                {errors.name.message}
              </p>
            ) : null}
          </div>

          <div>
            <label className="font-mono-tech block text-[10px] tracking-[0.14em] text-[#5c6370] uppercase">
              VENUE *
            </label>
            <input
              {...register("venue")}
              className="mt-1 w-full border border-[#dde1e7] px-3 py-2 text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                START TIME
              </label>
              <input
                type="time"
                {...register("defaultStartTime")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                END TIME
              </label>
              <input
                type="time"
                {...register("defaultEndTime")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                TICKET PRICE (VND)
              </label>
              <input
                type="number"
                {...register("ticketPrice")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                MAX CAPACITY
              </label>
              <input
                type="number"
                {...register("maxCapacity")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                COURTS
              </label>
              <input
                type="number"
                {...register("courtCount")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="font-mono-tech block text-[10px] text-[#5c6370] uppercase">
                TARGET MATCHES
              </label>
              <input
                type="number"
                {...register("targetMatchesPerPlayer")}
                className="font-mono-tech mt-1 w-full border border-[#dde1e7] px-3 py-2 text-xs"
              />
            </div>
          </div>

          {formError ? (
            <div className="font-mono-tech border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {formError}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <TechButton variant="ghost" onClick={() => setModalOpen(false)}>
              CANCEL
            </TechButton>
            <TechButton
              type="submit"
              variant="solid"
              disabled={isSubmitting || createMutation.isPending}
            >
              SAVE TEMPLATE
            </TechButton>
          </div>
        </form>
      </Modal>
    </div>
  );
}
