import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { dbEnv } from "../env";
import * as schema from "./schema";

/**
 * The database connection (B1).
 *
 * `node-postgres` rather than a provider-specific driver, so the same code talks to the local
 * Docker container and to the Postgres container on the VPS over the standard protocol — one
 * driver, no environment-shaped differences in behaviour. That is also what made BD6 a
 * deployment-only change: `DATABASE_URL` points somewhere else and nothing here cares.
 *
 * The pool connects as the **application role**, which is not the schema owner and therefore
 * cannot bypass row-level security (BD5). Migrations use MIGRATION_DATABASE_URL instead.
 *
 * `casing: "snake_case"` maps `lastPositionSec` in TypeScript to `last_position_sec` in SQL,
 * so neither side has to adopt the other's naming conventions.
 */

declare global {
  // `var` is required here: only var declarations augment globalThis.
  var __continuumPool: Pool | undefined;
}

function createPool(): Pool {
  return new Pool({
    connectionString: dbEnv().DATABASE_URL,
    // One long-running Node process per environment under BD6, so this pool is the only one
    // against that database; 10 is comfortable for a few hundred users and well under the
    // container's default 100 connections.
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
}

/**
 * Reuse the pool across hot reloads. Without this, every edit in development opens a new
 * pool and the old one keeps its connections until Postgres drops them.
 */
const pool = globalThis.__continuumPool ?? createPool();
if (process.env.NODE_ENV !== "production") globalThis.__continuumPool = pool;

export const db = drizzle(pool, { schema, casing: "snake_case" });

export { schema };
export type Db = typeof db;
