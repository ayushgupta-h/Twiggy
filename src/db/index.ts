import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres, { type Sql } from "postgres";
import * as schema from "./schema";

type DbInstance = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __twiggySql?: Sql;
  __twiggyDb?: DbInstance;
};

function getSqlClient(): Sql {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Add it to .env.local or your environment before querying Postgres.",
    );
  }
  if (!globalForDb.__twiggySql) {
    // prepare: false is required for PgBouncer / transaction-mode pooling
    globalForDb.__twiggySql = postgres(url, {
      prepare: false,
      ssl:
        url.includes("render.com") || url.includes("sslmode=require")
          ? "require"
          : undefined,
      max: 10,
      idle_timeout: 20,
      connect_timeout: 15,
    });
  }
  return globalForDb.__twiggySql;
}

export function getDb(): DbInstance {
  if (!globalForDb.__twiggyDb) {
    globalForDb.__twiggyDb = drizzle(getSqlClient(), { schema });
  }
  return globalForDb.__twiggyDb;
}

export async function closeDb(): Promise<void> {
  if (globalForDb.__twiggySql) {
    await globalForDb.__twiggySql.end({ timeout: 5 });
    globalForDb.__twiggySql = undefined;
    globalForDb.__twiggyDb = undefined;
  }
}

export type Database = DbInstance;
export { schema };
