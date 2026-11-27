import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { playerService } from "@/server/services/playerService";

const updatePlayerSchema = z
  .object({
    fullName: z.string().min(1).max(255).optional(),
    reclubId: z.string().max(128).nullable().optional(),
    phone: z.string().max(64).nullable().optional(),
    sex: z.enum(["male", "female", "other"]).nullable().optional(),
    skillTier: z.enum(["green", "red", "orange"]).optional(),
    avatarUrl: z.string().url().max(1000).nullable().optional(),
    isMember: z.boolean().optional(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field must be updated",
  });

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    await requireAuth(request);
    const { id } = await context.params;
    const player = await playerService.getPlayer(id);
    return jsonOk({ player });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const body = updatePlayerSchema.parse(await request.json());
    const player = await playerService.updatePlayer(actor, id, body);
    return jsonOk({ player });
  } catch (error) {
    return handleRouteError(error);
  }
}
