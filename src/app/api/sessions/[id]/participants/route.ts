import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { sessionService } from "@/server/services/sessionService";

const registerSchema = z.object({
  playerId: z.string().uuid(),
  registrationStatus: z.enum(["registered", "walk_in"]).default("registered"),
  ticketPriceOverride: z.number().int().min(0).nullable().optional(),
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
