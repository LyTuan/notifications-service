import { z } from "zod"

const text = (limit: number) =>
  z.string().max(limit).refine(value => value.trim().length > 0 && !value.includes("\0"))

export const input = z.strictObject({
  severity: z.enum(["info", "warning", "critical"]),
  title: text(200),
  summary: text(1000),
  content: text(50000),
})

export const since = z.iso.datetime({ offset: true }).optional()
export const id = z.uuid()
export type WriteInput = z.infer<typeof input>

export type Notification = WriteInput & {
  id: string
  createdAt: string
  updatedAt: string
}
