import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { config } from "../config";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as {
  __bigballsPool?: Pool;
};

export const pool =
  globalForDb.__bigballsPool ??
  new Pool({
    connectionString: config.databaseUrl,
    max: 10,
  });

if (process.env.NODE_ENV !== "production") {
  globalForDb.__bigballsPool = pool;
}

export const db = drizzle(pool, { schema });
export type Database = typeof db;
