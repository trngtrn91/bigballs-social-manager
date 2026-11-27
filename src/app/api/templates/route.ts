import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { templateService } from "@/server/services/templateService";

const timeString = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);

const courtConfigSchema = z.object({
  name: z.string().min(1).max(100),
  availableFrom: timeString,
  availableUntil: timeString,
});

const createTemplateSchema = z.object({
  name: z.string().min(1).max(255),
  venue: z.string().min(1).max(255),
  defaultStartTime: timeString,
  defaultEndTime: timeString,
  ticketPrice: z.number().int().min(0),
  maxCapacity: z.number().int().min(4).max(200),
  courtCount: z.number().int().min(1).max(32),
  targetMatchesPerPlayer: z.number().int().min(1).max(30).default(9),
  courtConfigs: z.array(courtConfigSchema).default([]),
});

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request);
    const templates = await templateService.listTemplates();
    return jsonOk({ templates });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth(request);
    const body = createTemplateSchema.parse(await request.json());
    const template = await templateService.createTemplate(actor, body);
    return jsonOk({ template }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
