import { sql } from "drizzle-orm";
import { db } from "@/server/db";
import { CURRENCY } from "@/server/http/currency";
import { handleRouteError, jsonOk } from "@/server/http/response";

export async function GET() {
  try {
    await db.execute(sql`SELECT 1`);
    return jsonOk({
      status: "ok",
      db: "connected",
      currency: CURRENCY,
    });
  } catch (error) {
    return handleRouteError(error);
  }
}
