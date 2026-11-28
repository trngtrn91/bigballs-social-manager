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
    max: process.env.NODE_ENV === "production" ? 5 : 10,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });

globalForDb.__bigballsPool = pool;

export const db = drizzle(pool, { schema });
export type Database = typeof db;
