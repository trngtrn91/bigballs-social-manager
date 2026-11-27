import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { reclubImportService } from "@/server/services/reclubImportService";

const timeString = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);

const commitPlayerSchema = z.object({
  key: z.string().min(1).max(255),
  action: z.enum(["create_new", "link_existing", "skip"]),
  existingPlayerId: z.string().uuid().nullable().optional(),
  fullName: z.string().max(255),
  reclubId: z.string().max(128).nullable().optional(),
  phone: z.string().max(64).nullable().optional(),
  sex: z.enum(["male", "female", "other"]).nullable().optional(),
  skillTier: z.enum(["green", "red", "orange"]).optional(),
  avatarUrl: z.string().max(1000).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

const commitMeetSchema = z.object({
  reclubMeetCode: z.string().max(32).nullable().optional(),
  reclubUrl: z.string().max(500).nullable().optional(),
  name: z.string().min(1).max(255),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: timeString,
  endTime: timeString,
  venue: z.string().min(1).max(255),
  ticketPrice: z.number().int().min(0),
  maxCapacity: z.number().int().min(4).max(200),
  targetMatchesPerPlayer: z.number().int().min(1).max(30).optional(),
  status: z.enum(["draft", "open"]).optional(),
  templateId: z.string().uuid().nullable().optional(),
  courtCount: z.number().int().min(1).max(32).optional(),
  mainHostId: z.string().uuid().optional(),
  participantKeys: z.array(z.string().min(1)),
  checkedInParticipantKeys: z.array(z.string().min(1)).optional(),
});

const commitImportSchema = z.object({
  players: z.array(commitPlayerSchema),
  meets: z.array(commitMeetSchema).min(1).max(15),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth(request);
    const body = commitImportSchema.parse(await request.json());
    const result = await reclubImportService.commitImport(actor, body);
    return jsonOk(result, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
