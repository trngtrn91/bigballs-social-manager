import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { courtService } from "@/server/services/courtService";

const timeString = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);

const createCourtSchema = z.object({
  name: z.string().min(1).max(100),
  sortOrder: z.number().int().min(0).max(100).optional(),
  isEnabled: z.boolean().optional(),
  availability: z
    .array(
      z.object({
        availableFrom: timeString,
        availableUntil: timeString,
      }),
    )
    .optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const rawAtTime = request.nextUrl.searchParams.get("atTime");
    const atTime = rawAtTime ? timeString.parse(rawAtTime) : undefined;
    const result = await courtService.listCourts(actor, id, atTime);
    return jsonOk(result);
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
    const body = createCourtSchema.parse(await request.json());
    const court = await courtService.createCourt(actor, id, body);
    return jsonOk({ court }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
