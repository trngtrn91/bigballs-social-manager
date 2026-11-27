import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { ValidationError } from "@/server/http/errors";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { playerImportService } from "@/server/services/playerImportService";

const jsonSchema = z.object({
  csvText: z.string().min(1),
});

export async function POST(request: NextRequest) {
  try {
    await requireAuth(request);
    const contentType = request.headers.get("content-type") ?? "";
    let csvText = "";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const rawText = formData.get("csvText");
      if (file instanceof File) {
        csvText = await file.text();
      } else if (typeof rawText === "string") {
        csvText = rawText;
      } else {
        throw new ValidationError('Provide a CSV "file" or "csvText" field');
      }
    } else {
      const body = jsonSchema.parse(await request.json());
      csvText = body.csvText;
    }

    const preview = await playerImportService.previewImport(csvText);
    return jsonOk(preview);
  } catch (error) {
    return handleRouteError(error);
  }
}
