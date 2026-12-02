'use client'

import { useSyncExternalStore } from 'react'
import type { ChatCompletionMessageParam, InitProgressReport, MLCEngineInterface } from '@mlc-ai/web-llm'

/**
 * LUMEN's on-device AI. A small open-weight model runs in a Web Worker on the
 * GPU through WebLLM (WebGPU). Weights download once, then load from the
 * browser cache. Prompts never leave the machine.
 */

export type ModelOption = {
  id: string
  name: string
  family: string
  size: string
  note: string
  thinking?: boolean
}

export const models: ModelOption[] = [
  { id: 'Qwen2.5-1.5B-Instruct', name: 'Swift', family: 'Qwen2.5 1.5B', size: '≈1 GB', note: 'Fastest. Good for chat and simple workspaces.' },
  { id: 'Qwen2.5-3B-Instruct', name: 'Balanced', family: 'Qwen2.5 3B', size: '≈1.8 GB', note: 'Recommended. Better layouts, code, and music.' },
  { id: 'Qwen3-4B', name: 'Deep', family: 'Qwen3 4B', size: '≈2.3 GB', note: 'Best quality. Needs a capable GPU.', thinking: true },
]

export const defaultModel = 'Qwen2.5-3B-Instruct'
export const contextWindow = 8192
const modelKey = 'lumen.model'

export type AIStatus = 'checking' | 'unsupported' | 'idle' | 'loading' | 'ready' | 'error'

export type AIState = {
  status: AIStatus
  model: string
  progress: number
  message: string
  error: string
  busy: boolean
  cached: string[]
}

const initial: AIState = { status: 'checking', model: defaultModel, progress: 0, message: '', error: '', busy: false, cached: [] }
let state = initial
const listeners = new Set<() => void>()

function set(patch: Partial<AIState>) {
  state = { ...state, ...patch }
  listeners.forEach((listener) => listener())
}

export function useAI() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
    () => initial,
  )
}

export const getAI = () => state

let f16 = true
let started = false
let engine: MLCEngineInterface | null = null
let loadedId = ''
let loading: { id: string; promise: Promise<void> } | null = null

const resolve = (id: string) => `${id}-${f16 ? 'q4f16_1' : 'q4f32_1'}-MLC`

function describe(error: unknown) {
  const text = error instanceof Error ? error.message : String(error)
  if (/memory|OOM|allocate/i.test(text)) return 'The GPU ran out of memory. Try the Swift model or close other GPU-heavy tabs.'
  if (/fetch|network|Failed to fetch/i.test(text)) return 'The model download was interrupted. Check your connection and try again.'
  if (/device.*lost/i.test(text)) return 'The GPU device was reset. Reload the page to start the model again.'
  return text || 'The model could not start.'
}

/** Detects WebGPU, finds cached models, and warms the saved model if it is already downloaded. */
export async function initAI() {
  if (started) return
  started = true
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } }).gpu
  const adapter = gpu ? await gpu.requestAdapter().catch(() => null) : null
  if (!adapter) {
    set({ status: 'unsupported', error: 'LUMEN runs its AI on your GPU with WebGPU. Open it in a recent Chrome, Edge, or Safari to generate workspaces.' })
    return
  }
  f16 = adapter.features.has('shader-f16')
  let saved = ''
  try { saved = localStorage.getItem(modelKey) ?? '' } catch {}
  const model = models.some((option) => option.id === saved) ? saved : defaultModel
  const { hasModelInCache } = await import('@mlc-ai/web-llm')
  const cached = (await Promise.all(models.map(async (option) =>
    (await hasModelInCache(resolve(option.id)).catch(() => false)) ? option.id : '',
  ))).filter(Boolean)
  set({ status: 'idle', model, cached })
  if (cached.includes(model)) loadModel(model).catch(() => {})
}

export function selectModel(id: string) {
  if (!models.some((option) => option.id === id)) return
  try { localStorage.setItem(modelKey, id) } catch {}
  if (state.status === 'unsupported') return
  set({ model: id })
  return loadModel(id)
}

export function loadModel(id = state.model): Promise<void> {
  if (state.status === 'unsupported') return Promise.reject(new Error(state.error))
  if (loadedId === id && engine && !loading) return Promise.resolve()
  if (loading?.id === id) return loading.promise
  const previous = loading?.promise ?? Promise.resolve()
  const promise = previous.catch(() => {}).then(async () => {
    set({ status: 'loading', model: id, progress: 0, message: 'Starting the model', error: '' })
    const web = await import('@mlc-ai/web-llm')
    const progress = (report: InitProgressReport) => set({ progress: report.progress, message: report.text })
    const chatOptions = { context_window_size: contextWindow }
    if (!engine) {
      const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
      engine = await web.CreateWebWorkerMLCEngine(worker, resolve(id), { initProgressCallback: progress }, chatOptions)
    } else {
      engine.setInitProgressCallback(progress)
      await engine.reload(resolve(id), chatOptions)
    }
    loadedId = id
    set({ status: 'ready', progress: 1, message: '', cached: [...new Set([...state.cached, id])] })
  }).catch((error) => {
    loadedId = ''
    set({ status: 'error', error: describe(error) })
    throw new Error(describe(error))
  }).finally(() => {
    if (loading?.promise === promise) loading = null
  })
  loading = { id, promise }
  return promise
}

export async function removeModel(id: string) {
  const web = await import('@mlc-ai/web-llm')
  if (loadedId === id) {
    await engine?.unload()
    loadedId = ''
    set({ status: 'idle' })
  }
  await web.deleteModelAllInfoInCache(resolve(id))
  set({ cached: state.cached.filter((entry) => entry !== id) })
}

export type GenerateOptions = {
  system: string
  messages: ChatCompletionMessageParam[]
  schema?: object
  maxTokens?: number
  temperature?: number
  onText?: (text: string) => void
  signal?: AbortSignal
}

const abortError = () => new DOMException('The request was stopped.', 'AbortError')
export const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

let queue: Promise<unknown> = Promise.resolve()

/** Runs one generation at a time; WebLLM serves a single request per engine. */
export function generate(options: GenerateOptions): Promise<string> {
  const run = queue.then(() => run_(options))
  queue = run.catch(() => {})
  return run
}

async function run_({ system, messages, schema, maxTokens = 1024, temperature = 0.6, onText, signal }: GenerateOptions) {
  if (signal?.aborted) throw abortError()
  await loadModel(state.model)
  if (signal?.aborted) throw abortError()
  const active = engine!
  const option = models.find((entry) => entry.id === loadedId)
  const stop = () => active.interruptGenerate()
  signal?.addEventListener('abort', stop)
  set({ busy: true })
  try {
    const stream = await active.chat.completions.create({
      stream: true,
      messages: [{ role: 'system', content: system }, ...messages],
      max_tokens: maxTokens,
      temperature,
      top_p: 0.9,
      ...(schema ? { response_format: { type: 'json_object' as const, schema: JSON.stringify(schema) } } : {}),
      ...(option?.thinking ? { extra_body: { enable_thinking: false } } : {}),
    })
    let text = ''
    for await (const chunk of stream) {
      text += chunk.choices[0]?.delta?.content ?? ''
      onText?.(text.replace(/^<think>[\s\S]*?<\/think>\s*/, ''))
    }
    if (signal?.aborted) throw abortError()
    return text.replace(/^<think>[\s\S]*?<\/think>\s*/, '').trim()
  } finally {
    signal?.removeEventListener('abort', stop)
    set({ busy: false })
  }
}

/** Rough token estimate for budgeting prompts against the context window. */
export const estimateTokens = (text: string) => Math.ceil(text.length / 3.2)
