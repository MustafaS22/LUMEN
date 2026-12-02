/**
 * The contract between the on-device model and the renderer.
 * The same schema constrains generation (as a JSON-schema grammar) and
 * validates layouts loaded from storage.
 */

import { z } from 'zod'

const text = z.string()

export const statBlockSchema = z.object({
  type: z.literal('stat'),
  label: text,
  value: text,
  delta: text,
  positive: z.boolean(),
})

export const chartBlockSchema = z.object({
  type: z.literal('chart'),
  title: text,
  kind: z.enum(['bar', 'line', 'area']),
  data: z.array(z.number()).min(3).max(12),
  labels: z.array(text).min(3).max(12),
})

export const listBlockSchema = z.object({
  type: z.literal('list'),
  title: text,
  checklist: z.boolean(),
  items: z.array(z.object({ title: text, meta: text, done: z.boolean() })).min(2).max(8),
})

export const textBlockSchema = z.object({
  type: z.literal('text'),
  title: text,
  body: text,
})

export const gridBlockSchema = z.object({
  type: z.literal('grid'),
  title: text,
  tiles: z.array(z.object({ label: text, value: text })).min(2).max(8),
})

export const tableBlockSchema = z.object({
  type: z.literal('table'),
  title: text,
  columns: z.array(text).min(2).max(6),
  rows: z.array(z.array(text).min(1).max(6)).min(1).max(10),
})

export const timelineBlockSchema = z.object({
  type: z.literal('timeline'),
  title: text,
  events: z.array(z.object({ time: text, title: text, detail: text })).min(2).max(8),
})

export const chatBlockSchema = z.object({
  type: z.literal('chat'),
  title: text,
  persona: text,
  placeholder: text,
  intro: text,
})

export const codeBlockSchema = z.object({ type: z.literal('code'), title: text, spec: text })
export const imageBlockSchema = z.object({ type: z.literal('image'), title: text, spec: text })
export const musicBlockSchema = z.object({ type: z.literal('music'), title: text, spec: text })

export const blockSchema = z.discriminatedUnion('type', [
  statBlockSchema,
  chartBlockSchema,
  listBlockSchema,
  textBlockSchema,
  gridBlockSchema,
  tableBlockSchema,
  timelineBlockSchema,
  chatBlockSchema,
  codeBlockSchema,
  imageBlockSchema,
  musicBlockSchema,
])

export const shellSchema = z.enum(['dashboard', 'answer', 'publisher', 'ide', 'gallery', 'music'])

export const layoutSchema = z.object({
  title: text,
  summary: text,
  shell: shellSchema,
  blocks: z.array(blockSchema).min(1).max(8),
})

export type StatBlock = z.infer<typeof statBlockSchema>
export type ChartBlock = z.infer<typeof chartBlockSchema>
export type ListBlock = z.infer<typeof listBlockSchema>
export type TextBlock = z.infer<typeof textBlockSchema>
export type GridBlock = z.infer<typeof gridBlockSchema>
export type TableBlock = z.infer<typeof tableBlockSchema>
export type TimelineBlock = z.infer<typeof timelineBlockSchema>
export type ChatBlock = z.infer<typeof chatBlockSchema>
export type CodeBlock = z.infer<typeof codeBlockSchema>
export type ImageBlock = z.infer<typeof imageBlockSchema>
export type MusicBlock = z.infer<typeof musicBlockSchema>
export type Block = z.infer<typeof blockSchema>
export type Shell = z.infer<typeof shellSchema>
export type LayoutSchema = z.infer<typeof layoutSchema>

/** Picks the shell from the blocks so a maker block always gets its studio. */
export function deriveShell(blocks: Block[], requested?: Shell): Shell {
  if (blocks.some((block) => block.type === 'code')) return 'ide'
  if (blocks.some((block) => block.type === 'music')) return 'music'
  if (blocks.some((block) => block.type === 'image')) return 'gallery'
  const data = blocks.filter((block) => ['stat', 'chart', 'table', 'grid', 'timeline', 'list'].includes(block.type)).length
  if (requested === 'answer' && data >= 3) return 'dashboard'
  if (requested && !['ide', 'music', 'gallery'].includes(requested)) return requested
  const texts = blocks.filter((block) => block.type === 'text').length
  if (texts >= 2 && texts >= blocks.length - 1) return 'publisher'
  if (data) return 'dashboard'
  return 'answer'
}

/** Repairs the small inconsistencies a compact model tends to produce. */
export function normalizeLayout(layout: LayoutSchema): LayoutSchema {
  const blocks = layout.blocks.flatMap((block): Block[] => {
    switch (block.type) {
      case 'chart': {
        const data = block.data.filter(Number.isFinite)
        if (data.length < 2) return []
        const labels = block.labels.slice(0, data.length)
        while (labels.length < data.length) labels.push(String(labels.length + 1))
        return [{ ...block, data, labels }]
      }
      case 'table':
        return [{ ...block, rows: block.rows.map((row) => block.columns.map((_, index) => row[index] ?? '')) }]
      case 'chat':
        return block.persona.trim() ? [block] : []
      case 'code':
      case 'image':
      case 'music':
        return block.spec.trim() ? [block] : []
      default:
        return [block]
    }
  })
  // Keep at most one of each maker block; two studios fighting for one screen helps nobody.
  const seen = new Set<string>()
  const unique = blocks.filter((block) => {
    if (!['code', 'image', 'music', 'chat'].includes(block.type)) return true
    if (seen.has(block.type)) return false
    seen.add(block.type)
    return true
  })
  if (!unique.length) throw new Error('The model returned an empty workspace. Try describing it differently.')
  return { ...layout, title: layout.title.trim() || 'Untitled workspace', blocks: unique, shell: deriveShell(unique, layout.shell) }
}

/** JSON schema for grammar-constrained decoding. */
export function jsonSchemaFor(schema: z.ZodType) {
  const json = z.toJSONSchema(schema, { target: 'draft-7' }) as Record<string, unknown>
  delete json.$schema
  return JSON.parse(JSON.stringify(json).replaceAll('"oneOf"', '"anyOf"'))
}
