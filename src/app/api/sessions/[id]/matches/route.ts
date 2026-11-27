import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { matchService } from "@/server/services/matchService";

const createMatchSchema = z.object({
  courtId: z.string().uuid(),
  team1: z.tuple([z.string().uuid(), z.string().uuid()]),
  team2: z.tuple([z.string().uuid(), z.string().uuid()]),
  status: z.enum(["scheduled", "in_progress", "completed"]).default("completed"),
  team1Score: z.number().int().min(0).max(99).nullable().optional(),
  team2Score: z.number().int().min(0).max(99).nullable().optional(),
  winnerTeam: z.union([z.literal(1), z.literal(2)]).nullable().optional(),
  startedAt: z.string().datetime().nullable().optional(),
  endedAt: z.string().datetime().nullable().optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const matches = await matchService.listMatches(actor, id);
    return jsonOk({ matches });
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
    const body = createMatchSchema.parse(await request.json());
    const match = await matchService.createMatch(actor, id, body);
    return jsonOk({ match }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
