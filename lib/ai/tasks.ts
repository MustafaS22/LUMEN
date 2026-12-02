'use client'

import { z } from 'zod'
import { artPlanSchema, type ArtPlan } from '@/lib/art'
import { musicPlanSchema, type MusicPlan } from '@/lib/music'
import { jsonSchemaFor, layoutSchema, normalizeLayout, type LayoutSchema } from '@/lib/layout-schema'
import { contextWindow, estimateTokens, generate } from './engine'

type Stream = { onText?: (text: string) => void; signal?: AbortSignal }

const layoutJSONSchema = jsonSchemaFor(layoutSchema)
const musicJSONSchema = jsonSchemaFor(musicPlanSchema)
// The model must describe colors in words before choosing hex values; it picks far better palettes that way.
const artJSONSchema = jsonSchemaFor(artPlanSchema.extend({ colors: z.string() }))

const LAYOUT_SYSTEM = `You are the builder inside LUMEN, an AI assistant. The user asked LUMEN to make something, so you design a focused interactive workspace for it. Think about which expert would build a tool for this request and what they would put on screen.

Choose one shell:
- "dashboard": metrics, charts, tables, trackers, planners, budgets, comparisons.
- "publisher": a document, guide, essay, plan, itinerary, or a lesson that teaches a topic. Use 3 to 6 "text" blocks, one per section, each body 3 to 5 full sentences. For a lesson, teach step by step from basics to deeper ideas, and add a "chat" tutor block and a "list" of key takeaways or a short quiz.
- "answer": an in-depth guided explanation driven by a tutor or expert conversation. Put a "chat" block first and support it with a timeline, table, or list.
- "ide": the user wants an app, game, tool, website, or simulation built. Include one "code" block.
- "gallery": the user wants an image, logo, poster, wallpaper, or artwork. Include one "image" block.
- "music": the user wants a song, beat, melody, jingle, or soundtrack. Include one "music" block.

Blocks:
- stat: label, value, delta, positive. Use 2 to 4 stats together.
- chart: title, kind (bar, line, or area), data (numbers), labels (same count as data).
- list: title, checklist (true for tasks), items with title, meta, done.
- text: title, body.
- grid: title, tiles with label and value.
- table: title, columns, rows (each row has one string per column).
- timeline: title, events with time, title, detail.
- chat: title, persona (a detailed system prompt that makes the assistant an expert for exactly this task), placeholder, intro (a friendly first message).
- code: title, spec (a complete brief: features, controls, rules, visual style).
- image: title, spec (subject, composition, mood, colors).
- music: title, spec (genre, mood, tempo, instruments).

Rules:
- Use 2 to 6 blocks that serve the request. Give creator shells a "chat" helper block too.
- Use realistic, specific content. Label invented figures as sample data in the summary. Never claim live data.
- Keep labels short and values compact, like "$83.2k".
- Output a single JSON object with title, summary, shell, blocks.
- The example below only shows the format. Write fresh titles, numbers, and assistant personas for the actual request.

Format example for "help me train for a 10k in 8 weeks":
{"title":"10K training plan","summary":"An 8-week plan with sample mileage and a running coach.","shell":"dashboard","blocks":[{"type":"stat","label":"Weekly runs","value":"4","delta":"+1 from week 1","positive":true},{"type":"stat","label":"Peak distance","value":"12 km","delta":"Week 7","positive":true},{"type":"chart","title":"Weekly distance (km)","kind":"area","data":[14,17,20,22,25,28,30,18],"labels":["W1","W2","W3","W4","W5","W6","W7","W8"]},{"type":"list","title":"This week","checklist":true,"items":[{"title":"Easy run 5 km","meta":"Mon","done":false},{"title":"Intervals 6×400 m","meta":"Wed","done":false},{"title":"Long run 9 km","meta":"Sat","done":false}]},{"type":"chat","title":"Running coach","persona":"You are an experienced running coach helping a beginner train for a 10K in 8 weeks. Give specific pacing, recovery, and injury-prevention advice. Ask about their current fitness when needed.","placeholder":"Ask about pacing, shoes, or recovery…","intro":"Hi! Tell me how often you run now and I will tailor the plan."}]}`

export type Turn = { role: 'user' | 'assistant'; content: string }

const routeSchema = z.object({ mode: z.enum(['chat', 'build']), request: z.string() })
const routeJSONSchema = jsonSchemaFor(routeSchema)

const ROUTER_SYSTEM = `You are the router inside LUMEN. LUMEN is an AI assistant that normally just chats, and can also build interactive workspaces: games, apps, tools, websites, songs, beats, artwork, posters, logos, documents, guides, plans, lessons, dashboards, trackers, and planners.

Decide how LUMEN should handle the user's latest message.

Choose "build" only when the user clearly wants something made, or wants to be taught a topic properly:
- build, code, or make a game, app, website, tool, calculator, timer, or simulation
- make a song, beat, melody, jingle, or soundtrack
- draw or design an image, logo, poster, wallpaper, or artwork
- write a document, guide, report, essay, plan, itinerary, or study notes
- create a dashboard, tracker, planner, budget, schedule, or comparison
- teach me, give me a lesson or course on, or help me learn a topic
- says yes to LUMEN's earlier offer to build something

Choose "chat" for everything else: greetings, small talk, thanks, opinions, quick facts, short explanations, advice, jokes, short poems, follow-up questions, and questions about LUMEN itself.

For "build", request is one self-contained sentence saying exactly what to build, with any details from the conversation. For "chat", request is "".

Examples:
"hey" -> {"mode":"chat","request":""}
"what's the capital of Peru?" -> {"mode":"chat","request":""}
"write me a haiku about rain" -> {"mode":"chat","request":""}
"make me a snake game" -> {"mode":"build","request":"A snake game with keyboard and touch controls and a high score"}
"teach me how photosynthesis works" -> {"mode":"build","request":"A beginner lesson on how photosynthesis works"}
"compose a chill lofi beat" -> {"mode":"build","request":"A chill lofi hip hop beat"}
"I want to track my workouts" -> {"mode":"build","request":"A workout tracker with weekly goals and progress"}`

const greeting = /^(hi|hey+|hello|yo|sup|hiya|howdy|thanks|thank you|thx|ok(ay)?|cool|nice|good (morning|afternoon|evening|night)|gm|gn|bye)\b[\s!.?,:)]*$/i

/** Decides whether a message gets a chat reply or a built workspace. */
export async function routeMessage(history: Turn[], signal?: AbortSignal): Promise<{ mode: 'chat' | 'build'; request: string }> {
  const latest = history[history.length - 1]?.content.trim() ?? ''
  if (greeting.test(latest)) return { mode: 'chat', request: '' }
  const context = history.slice(-6, -1).map((turn) => `${turn.role === 'user' ? 'User' : 'LUMEN'}: ${turn.content.slice(0, 400)}`).join('\n')
  const text = await generate({
    system: ROUTER_SYSTEM,
    messages: [{ role: 'user', content: `${context ? `Conversation so far:\n${context}\n\n` : ''}Latest message: ${latest}` }],
    schema: routeJSONSchema,
    maxTokens: 120,
    temperature: 0,
    signal,
  })
  const route = routeSchema.parse(JSON.parse(text))
  return route.mode === 'build' && route.request.trim() ? route : { mode: route.mode, request: route.request.trim() || latest }
}

const ASSISTANT_SYSTEM = `You are LUMEN, a warm, sharp AI assistant that runs privately on the user's own device. LUMEN adapts to whatever the user needs: a conversation when they want to talk, or a purpose-built tool when they need one. Chat naturally, like a helpful friend who knows a lot. Keep replies short: one to three short paragraphs, or a brief list when it helps. Use simple Markdown: short lists, **bold**, and inline code are fine. No tables or headings.

You can also build things. When the user asks you to make a game, app, or tool, compose music, design artwork, write a document or plan, create a tracker or dashboard, or teach them a topic, LUMEN automatically opens an interactive workspace for it. Because of that:
- Never paste full programs, long documents, or song notation into chat.
- If a request would work better as something you build, offer it in one short sentence, like "Want me to build that as a playable game?"
- For greetings and small talk, just reply in a friendly way. Do not list your features unless asked.`

export function assistantReply(history: Turn[], { onText, signal }: Stream = {}) {
  const turns: Turn[] = []
  let used = 0
  for (const turn of [...history].reverse()) {
    used += estimateTokens(turn.content)
    if (used > 4500) break
    turns.unshift(turn)
  }
  return generate({ system: ASSISTANT_SYSTEM, messages: turns, maxTokens: 800, temperature: 0.7, onText, signal })
}

export async function buildLayout(prompt: string, current: LayoutSchema | null, { onText, signal }: Stream = {}) {
  const content = current
    ? `Revise this workspace. Keep useful blocks and apply the change.\nChange: ${prompt}\nWorkspace: ${JSON.stringify(current).slice(0, 9000)}`
    : `Build a workspace for: ${prompt}`
  const text = await generate({
    system: LAYOUT_SYSTEM,
    messages: [{ role: 'user', content }],
    schema: layoutJSONSchema,
    maxTokens: 1800,
    temperature: 0.5,
    onText,
    signal,
  })
  return normalizeLayout(layoutSchema.parse(JSON.parse(text)))
}

const CODE_SYSTEM = `You are an expert front-end developer. You write complete, working, self-contained single-file web apps.

Rules:
- Output only a full HTML document starting with <!DOCTYPE html>. No markdown fences and no commentary.
- Put CSS in one <style> and JavaScript in one <script>. Never load external files, libraries, fonts, or images. Draw with CSS, canvas, SVG, or emoji.
- Wire up every control so the app works on first load. No placeholders or TODOs.
- Games need input (keyboard and on-screen buttons), an update loop, rendering, score, game over, and restart.
- Style: dark background #0b0d14, light text, rounded corners, generous spacing, accent #7cc8ff, system-ui font. Center the app and make it responsive.
- Keep it under 250 lines.`

function extractHTML(text: string) {
  let out = text.trim().replace(/^```(?:html)?\s*/i, '').replace(/\s*```[\s\S]*$/, '')
  const start = out.search(/<!DOCTYPE html|<html/i)
  if (start > 0) out = out.slice(start)
  if (!/^(<!DOCTYPE html|<html)/i.test(out)) throw new Error('The model did not return an HTML document. Try again or simplify the brief.')
  return out
}

export async function writeCode(spec: string, { onText, signal }: Stream = {}) {
  const text = await generate({
    system: CODE_SYSTEM,
    messages: [{ role: 'user', content: `Build this app: ${spec}` }],
    maxTokens: 4200,
    temperature: 0.4,
    onText,
    signal,
  })
  return extractHTML(text)
}

export async function reviseCode(code: string, instruction: string, { onText, signal }: Stream = {}) {
  const budget = contextWindow - estimateTokens(CODE_SYSTEM) - 300
  const source = code.slice(0, Math.floor(budget * 0.45 * 3.2))
  const text = await generate({
    system: CODE_SYSTEM,
    messages: [{ role: 'user', content: `Current app:\n${source}\n\nApply this change and return the complete updated file: ${instruction}` }],
    maxTokens: Math.max(1500, Math.min(4200, budget - estimateTokens(source))),
    temperature: 0.3,
    onText,
    signal,
  })
  return extractHTML(text)
}

const MUSIC_SYSTEM = `You are a composer. Write a musical plan as JSON.
- bpm between 70 and 160 that suits the genre.
- progression: 4 to 8 chord degrees (1 to 7) in the chosen scale, for example [1,6,3,7] for moody or [1,5,6,4] for uplifting.
- melody: 12 to 24 notes. degree is 1 to 14 (two octaves of the scale) or 0 for a rest. beats is 0.5, 1, 1.5, 2, or 4. Write a singable phrase with repetition, steps, a few leaps, and rests.
- Choose lead, texture, bass, and groove that match the genre and mood.`

export async function composeMusic(spec: string, { onText, signal }: Stream = {}): Promise<MusicPlan> {
  const text = await generate({
    system: MUSIC_SYSTEM,
    messages: [{ role: 'user', content: `Compose: ${spec}\nUse a random seed of ${Math.floor(Math.random() * 1000)} for variety.` }],
    schema: musicJSONSchema,
    maxTokens: 900,
    temperature: 0.8,
    onText,
    signal,
  })
  return musicPlanSchema.parse(JSON.parse(text))
}

const ART_SYSTEM = `You are an art director designing a vector artwork as JSON.
- colors: first name the real colors of the subject in words, like "burnt orange sky, hot pink haze, deep violet dunes".
- palette: exactly 5 vivid hex colors that match those words. Order: darkest background, second background, main color, accent, brightest highlight. Avoid grey unless the subject is grey.
- style: landscape (horizon, sun or moon, ridges, sky), orbits (space, planets), bloom (flowers, mandalas), waves (sea, sound, flow), mosaic (patterns, abstract tiles), or emblem (logos, badges, icons).
- elements: 0 to 4 focal shapes on a 0 to 100 grid (x right, y down). size 2 to 40. color is a palette index 0 to 4. opacity 0.2 to 1. Most artworks need only 0 to 2.
- seed: any integer.

Example for "a cozy cabin in snowy woods at night":
{"title":"Snowbound","colors":"midnight navy sky, cold blue snow, pine green, warm amber window light, white moon","palette":["#0a1028","#1d3557","#2f6f62","#f4a259","#f1f6ff"],"style":"landscape","seed":812,"elements":[{"shape":"square","x":50,"y":78,"size":6,"color":3,"opacity":1}]}`

export async function designArt(spec: string, { onText, signal }: Stream = {}): Promise<ArtPlan> {
  const text = await generate({
    system: ART_SYSTEM,
    messages: [{ role: 'user', content: `Artwork: ${spec}` }],
    schema: artJSONSchema,
    maxTokens: 700,
    temperature: 0.8,
    onText,
    signal,
  })
  return artPlanSchema.parse(JSON.parse(text))
}

export type ChatMessage = { role: 'user' | 'assistant'; content: string }

export function chatReply(persona: string, context: string, messages: ChatMessage[], { onText, signal }: Stream = {}) {
  const history: ChatMessage[] = []
  let used = 0
  for (const message of [...messages].reverse()) {
    used += estimateTokens(message.content)
    if (used > 4500) break
    history.unshift(message)
  }
  return generate({
    system: `${persona}\n\nYou are working inside the LUMEN workspace "${context}". Be concrete and useful. Reply in short paragraphs or bullet points. Simple Markdown (lists, **bold**, inline code) is fine.`,
    messages: history,
    maxTokens: 900,
    temperature: 0.7,
    onText,
    signal,
  })
}
