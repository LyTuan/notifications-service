import { Pool } from "pg"

let shared: Pool | undefined

export function database(): Pool {
  if (!shared) {
    const url = process.env.DATABASE_URL
    if (!url) throw new Error("Missing DATABASE_URL")
    shared = new Pool({
      connectionString: url,
      max: 2,
      connectionTimeoutMillis: 2000,
      statement_timeout: 3500,
      idleTimeoutMillis: 15000,
      keepAlive: true,
      allowExitOnIdle: true,
    })
    shared.on("error", error => {
      console.error({ event: "idle_db_connection_error", type: error.name })
    })
  }
  return shared
}
