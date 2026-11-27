import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { templateService } from "@/server/services/templateService";

const timeString = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);

const updateTemplateSchema = z
  .object({
    name: z.string().min(1).max(255).optional(),
    venue: z.string().min(1).max(255).optional(),
    defaultStartTime: timeString.optional(),
    defaultEndTime: timeString.optional(),
    ticketPrice: z.number().int().min(0).optional(),
    maxCapacity: z.number().int().min(4).max(200).optional(),
    courtCount: z.number().int().min(1).max(32).optional(),
    targetMatchesPerPlayer: z.number().int().min(1).max(30).optional(),
    courtConfigs: z
      .array(
        z.object({
          name: z.string().min(1).max(100),
          availableFrom: timeString,
          availableUntil: timeString,
        }),
      )
      .optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field must be updated",
  });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const body = updateTemplateSchema.parse(await request.json());
    const template = await templateService.updateTemplate(actor, id, body);
    return jsonOk({ template });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const result = await templateService.deleteTemplate(actor, id);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
