import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { reclubImportService } from "@/server/services/reclubImportService";

const timeString = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);

const previewRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("url"),
    url: z.string().min(1).max(500),
  }),
  z.object({
    mode: z.literal("batch"),
    meetCodes: z.array(z.string().min(1).max(32)).min(1).max(15),
  }),
  z.object({
    mode: z.literal("fallback"),
    name: z.string().min(1).max(255),
    sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: timeString,
    endTime: timeString,
    venue: z.string().min(1).max(255),
    ticketPrice: z.coerce.number().int().min(0),
    maxCapacity: z.coerce.number().int().min(4).max(200),
    reclubUrl: z.string().max(500).nullable().optional(),
    rosterText: z.string(),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    await requireAuth(request);
    const body = previewRequestSchema.parse(await request.json());

    if (body.mode === "url") {
      const preview = await reclubImportService.previewUrl(body.url);
      return jsonOk(preview);
    }

    if (body.mode === "batch") {
      const preview = await reclubImportService.previewBatch(body.meetCodes);
      return jsonOk(preview);
    }

    const preview = await reclubImportService.previewFallback(body);
    return jsonOk(preview);
  } catch (error) {
    return handleRouteError(error);
  }
}
