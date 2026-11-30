import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { sessionService } from "@/server/services/sessionService";

const newPlayerSchema = z.object({
  fullName: z.string().trim().min(1).max(255),
  sex: z.enum(["male", "female", "other"]).nullable().optional(),
  skillTier: z.enum(["green", "red", "orange"]).optional(),
  phone: z.string().max(64).nullable().optional(),
  isMember: z.boolean().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

const registerSchema = z
  .object({
    playerId: z.string().uuid().optional(),
    newPlayer: newPlayerSchema.optional(),
    registrationStatus: z.enum(["registered", "walk_in"]).default("registered"),
    ticketPriceOverride: z.number().int().min(0).nullable().optional(),
    autoExpandCapacity: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.playerId || v.newPlayer), {
    message: "Either playerId or newPlayer is required",
  });

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const participants = await sessionService.listParticipants(actor, id);
    return jsonOk({ participants });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const body = registerSchema.parse(await request.json());
    const participant = await sessionService.registerParticipant(
      actor,
      id,
      body,
    );
    return jsonOk({ participant }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
