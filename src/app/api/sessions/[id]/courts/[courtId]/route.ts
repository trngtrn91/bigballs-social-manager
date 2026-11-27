import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { courtService } from "@/server/services/courtService";

const timeString = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);

const updateCourtSchema = z
  .object({
    version: z.number().int().min(1),
    name: z.string().min(1).max(100).optional(),
    sortOrder: z.number().int().min(0).max(100).optional(),
    isEnabled: z.boolean().optional(),
    availability: z
      .array(
        z.object({
          availableFrom: timeString,
          availableUntil: timeString,
        }),
      )
      .min(1)
      .optional(),
  })
  .refine(
    (v) =>
      v.name !== undefined ||
      v.sortOrder !== undefined ||
      v.isEnabled !== undefined ||
      v.availability !== undefined,
    { message: "At least one field must be updated" },
  );

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; courtId: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id, courtId } = await context.params;
    const body = updateCourtSchema.parse(await request.json());
    const court = await courtService.updateCourt(actor, id, courtId, body);
    return jsonOk({ court });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; courtId: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id, courtId } = await context.params;
    const result = await courtService.deleteCourt(actor, id, courtId);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
