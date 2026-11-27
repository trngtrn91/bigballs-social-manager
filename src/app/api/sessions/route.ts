import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import type { SessionStatusValue } from "@/server/repositories/sessionRepo";
import { sessionService } from "@/server/services/sessionService";

const timeString = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);

const createSessionSchema = z.object({
  templateId: z.string().uuid().nullable().optional(),
  name: z.string().min(1).max(255).optional(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: timeString.optional(),
  endTime: timeString.optional(),
  venue: z.string().min(1).max(255).optional(),
  ticketPrice: z.number().int().min(0).optional(),
  maxCapacity: z.number().int().min(4).max(200).optional(),
  targetMatchesPerPlayer: z.number().int().min(1).max(30).optional(),
  status: z.enum(["draft", "open"]).optional(),
  mainHostId: z.string().uuid().optional(),
  subHosts: z
    .array(
      z.object({
        userId: z.string().uuid(),
        canManagePlayers: z.boolean().optional(),
        canManageCourts: z.boolean().optional(),
        canManageRotations: z.boolean().optional(),
        canRecordResults: z.boolean().optional(),
        canManagePayments: z.boolean().optional(),
      }),
    )
    .optional(),
  courtCount: z.number().int().min(1).max(32).optional(),
  courts: z
    .array(
      z.object({
        name: z.string().min(1).max(100),
        availableFrom: timeString,
        availableUntil: timeString,
      }),
    )
    .optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request);
    const statusParam = request.nextUrl.searchParams.get("status");
    const status =
      statusParam &&
      ["draft", "open", "in_progress", "closed"].includes(statusParam)
        ? (statusParam as SessionStatusValue)
        : undefined;
    const sessions = await sessionService.listSessions(status);
    return jsonOk({ sessions });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth(request);
    const body = createSessionSchema.parse(await request.json());
    const detail = await sessionService.createSession(actor, body);
    return jsonOk(detail, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
