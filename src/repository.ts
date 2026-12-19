import { database } from "./database"
import type { Notification, WriteInput } from "./schemas"

type Row = Omit<Notification, "createdAt" | "updatedAt"> & {
  createdAt: Date
  updatedAt: Date
}

const columns = `id, severity, title, summary, content,
  created_at AS "createdAt", updated_at AS "updatedAt"`

async function rows(sql: string, params: string[] = []): Promise<Notification[]> {
  const result = await database().query<Row>(sql, params)
  return result.rows.map(row => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }))
}

export async function feed(since?: string) {
  // Use the database clock before reading. Keep the cutoff even for an empty feed.
  const clock = await database().query<{ cutoff: Date }>(
    "SELECT statement_timestamp()::timestamptz(3) AS cutoff",
  )
  const cutoff = clock.rows[0]?.cutoff
  if (!cutoff) throw new Error("Database clock unavailable")
  const fetchedAt = cutoff.toISOString()
  const items = await rows(
    `SELECT ${columns} FROM notifications
     WHERE created_at > $1::timestamptz AND created_at <= $2::timestamptz
     ORDER BY created_at ASC, id ASC`,
    [since ?? "-infinity", fetchedAt],
  )
  return { items, fetchedAt }
}

export const list = () =>
  rows(`SELECT ${columns} FROM notifications ORDER BY created_at DESC, id DESC`)

export async function get(id: string) {
  return (await rows(`SELECT ${columns} FROM notifications WHERE id = $1`, [id]))[0]
}

function fields(data: WriteInput) {
  return [data.severity, data.title, data.summary, data.content]
}

export async function create(data: WriteInput) {
  const [row] = await rows(
    `INSERT INTO notifications (severity, title, summary, content)
     VALUES ($1, $2, $3, $4) RETURNING ${columns}`,
    fields(data),
  )
  if (!row) throw new Error("Missing inserted notification")
  return row
}

export async function update(id: string, data: WriteInput) {
  const [row] = await rows(
    `UPDATE notifications
     SET severity = $1, title = $2, summary = $3, content = $4,
         updated_at = statement_timestamp()
     WHERE id = $5 RETURNING ${columns}`,
    [...fields(data), id],
  )
  return row
}

export async function remove(id: string) {
  const result = await database().query("DELETE FROM notifications WHERE id = $1", [id])
  return result.rowCount === 1
}
