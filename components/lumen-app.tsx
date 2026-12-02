'use client'

import {
  ArrowLeft, ArrowUp, BookOpen, Code2, Cpu, Gauge, History, ImageIcon, LayoutGrid, Library, MessageCircle, Music2, Plus, Sparkles, Square, Trash2, X,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { artPlanSchema } from '@/lib/art'
import { getAI, initAI, isAbort, useAI } from '@/lib/ai/engine'
import { assistantReply, buildLayout, routeMessage, type Turn } from '@/lib/ai/tasks'
import { examples, type Outputs } from '@/lib/examples'
import { layoutSchema, type LayoutSchema } from '@/lib/layout-schema'
import { musicPlanSchema } from '@/lib/music'
import { ModelPanel, statusLabel } from './model-panel'
import { WorkspaceView } from './workspace/workspace-view'
import type { Graphics, SceneMode } from './liquid-scene'

const LiquidScene = dynamic(() => import('./liquid-scene'), { ssr: false })

const storageKey = 'lumen.workspaces.v2'
const chatKey = 'lumen.chat.v1'
const graphicsKey = 'lumen.graphics'

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  workspace: z.object({ id: z.string(), title: z.string(), shell: z.string() }).optional(),
})
type Message = z.infer<typeof messageSchema>

const workspaceSchema = z.object({
  id: z.string(),
  source: z.enum(['ai', 'example']),
  example: z.string().optional(),
  layout: layoutSchema,
  outputs: z.object({
    code: z.string().optional().catch(undefined),
    art: artPlanSchema.optional().catch(undefined),
    music: musicPlanSchema.optional().catch(undefined),
  }).catch({}),
})
type Workspace = z.infer<typeof workspaceSchema>

const categoryIcon = { Dashboard: LayoutGrid, 'Code studio': Code2, Documents: BookOpen, 'Vector studio': ImageIcon, 'Music studio': Music2 } as Record<string, typeof LayoutGrid>
const tints: Record<string, [string, string]> = {
  studio: ['linear-gradient(140deg, #3aa0ff, #6a6bff)', '#3aa0ff'],
  timer: ['linear-gradient(140deg, #2fd3b4, #2d8bff)', '#2fd3b4'],
  field: ['linear-gradient(140deg, #ffb36b, #ff6f91)', '#ff9d7a'],
  aurora: ['linear-gradient(140deg, #9a7bff, #3ad0e8)', '#9a7bff'],
  drive: ['linear-gradient(140deg, #ff6fb5, #8b5cff)', '#ff6fb5'],
}
const shellIcon = { dashboard: LayoutGrid, ide: Code2, publisher: BookOpen, gallery: ImageIcon, music: Music2, answer: MessageCircle }

const suggestions: [typeof Code2, string][] = [
  [MessageCircle, 'What should I cook tonight?'],
  [Code2, 'Build me a neon snake game'],
  [BookOpen, 'Teach me how black holes form'],
  [Music2, 'Make a lo-fi beat for studying'],
  [ImageIcon, 'Design a poster of a lighthouse at dawn'],
  [LayoutGrid, 'Help me budget two weeks in Japan'],
]

function rich(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={index}>{part.slice(2, -2)}</strong> : part,
  )
}

export function LumenApp() {
  const ai = useAI()
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [recent, setRecent] = useState<Workspace[]>([])
  const [prompt, setPrompt] = useState('')
  const [refinement, setRefinement] = useState('')
  const [thread, setThread] = useState<Message[]>([])
  const [job, setJob] = useState<{ kind: 'route' | 'reply' | 'generate' | 'refine'; text: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [scene, setScene] = useState<'off' | 'on' | 'ready'>('off')
  const [sceneKey, setSceneKey] = useState(0)
  const [graphics, setGraphics] = useState<Graphics>('fancy')
  const controller = useRef<AbortController | null>(null)
  const modelPanel = useRef<HTMLDialogElement>(null)
  const library = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const chatEnd = useRef<HTMLDivElement>(null)
  const loaded = useRef(false)

  useEffect(() => {
    void initAI()
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]')
      if (Array.isArray(saved)) setRecent(saved.flatMap((item) => {
        const parsed = workspaceSchema.safeParse(item)
        return parsed.success ? [parsed.data] : []
      }).slice(0, 12))
    } catch {}
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(chatKey) ?? '[]')
      if (Array.isArray(saved)) setThread(saved.flatMap((item) => {
        const parsed = messageSchema.safeParse(item)
        return parsed.success ? [parsed.data] : []
      }).slice(-60))
    } catch {}
    try {
      // Without a saved choice, start lighter on devices with few cores or little memory.
      const saved = localStorage.getItem(graphicsKey)
      const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
      if (saved === 'fancy' || saved === 'optimized') setGraphics(saved)
      else if (navigator.hardwareConcurrency <= 4 || memory <= 4) setGraphics('optimized')
    } catch {}
    try {
      const gl = document.createElement('canvas').getContext('webgl2')
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      if (gl && !matchMedia('(prefers-reduced-motion: reduce)').matches) setScene('on')
    } catch {}
    return () => controller.current?.abort()
  }, [])

  useEffect(() => {
    if (!loaded.current) return
    try { localStorage.setItem(chatKey, JSON.stringify(thread.slice(-60))) } catch {}
  }, [thread])
  // Declared after the save effect so the first commit (still holding the empty initial thread) is not saved.
  useEffect(() => { loaded.current = true }, [])

  useEffect(() => {
    if (!workspace) chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [thread, job?.kind, job?.text, workspace])

  useEffect(() => {
    if (workspace) heading.current?.focus({ preventScroll: true })
  }, [workspace?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  function persist(next: Workspace[]) {
    setRecent(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch {}
  }

  function remember(item: Workspace) {
    persist([item, ...recent.filter((entry) => entry.id !== item.id)].slice(0, 12))
  }

  function open(item: Workspace) {
    controller.current?.abort()
    library.current?.close()
    setNotice('')
    setRefinement('')
    setWorkspace(item)
    remember(item)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** Back to the conversation, keeping its history. */
  function home() {
    if (job?.kind === 'refine') controller.current?.abort()
    setWorkspace(null)
    setNotice('')
    library.current?.close()
  }

  function newChat() {
    controller.current?.abort()
    setThread([])
    setWorkspace(null)
    setNotice('')
    setPrompt('')
    window.scrollTo({ top: 0 })
  }

  async function send(event?: FormEvent, text = prompt) {
    event?.preventDefault()
    const value = text.trim()
    if (!value || controller.current) return
    if (getAI().status === 'unsupported') {
      setNotice(getAI().error)
      return
    }
    const active = new AbortController()
    controller.current = active
    const history: Turn[] = [...thread.map(({ role, content }) => ({ role, content })), { role: 'user', content: value }]
    setThread((current) => [...current, { role: 'user', content: value }])
    setPrompt('')
    setNotice('')
    setJob({ kind: 'route', text: '' })
    let partial = ''
    try {
      const route = await routeMessage(history, active.signal)
      if (route.mode === 'chat') {
        setJob({ kind: 'reply', text: '' })
        const reply = await assistantReply(history, {
          signal: active.signal,
          onText: (text) => {
            partial = text
            setJob({ kind: 'reply', text })
          },
        })
        setThread((current) => [...current, { role: 'assistant', content: reply }])
      } else {
        setJob({ kind: 'generate', text: '' })
        const layout = await buildLayout(route.request, null, { signal: active.signal, onText: (text) => setJob({ kind: 'generate', text }) })
        const item: Workspace = { id: crypto.randomUUID(), source: 'ai', layout, outputs: {} }
        setThread((current) => [...current, {
          role: 'assistant',
          content: `I built **${layout.title}** for you. ${layout.summary}`,
          workspace: { id: item.id, title: layout.title, shell: layout.shell },
        }])
        open(item)
      }
    } catch (failure) {
      if (isAbort(failure)) {
        if (partial) setThread((current) => [...current, { role: 'assistant', content: partial }])
      } else {
        setNotice(failure instanceof SyntaxError
          ? 'The model’s answer was cut off before it finished. Try a shorter or simpler request.'
          : failure instanceof Error ? failure.message : 'The model could not answer.')
      }
    } finally {
      if (controller.current === active) controller.current = null
      setJob(null)
    }
  }

  function update(item: Workspace) {
    setWorkspace(item)
    remember(item)
  }

  async function refine(event?: FormEvent) {
    event?.preventDefault()
    const kind = 'refine' as const
    const value = refinement.trim()
    if (!value || controller.current) return
    if (getAI().status === 'unsupported') {
      setNotice(getAI().error)
      return
    }
    const active = new AbortController()
    controller.current = active
    setNotice('')
    setJob({ kind, text: '' })
    const current = workspace
    if (!current) return
    try {
      const layout = await buildLayout(value, current?.layout ?? null, {
        signal: active.signal,
        onText: (text) => setJob({ kind, text }),
      })
      if (active.signal.aborted) return
      update({ ...current, source: current.source, layout, outputs: keepOutputs(current, layout) })
      setRefinement('')
    } catch (failure) {
      if (!isAbort(failure)) setNotice(failure instanceof SyntaxError
        ? 'The model’s answer was cut off before the workspace was complete. Try a shorter request.'
        : failure instanceof Error ? failure.message : 'The model could not build this workspace.')
    } finally {
      if (controller.current === active) controller.current = null
      setJob(null)
    }
  }

  const mode: SceneMode = job?.kind === 'generate' || job?.kind === 'refine' || (ai.busy && job?.kind !== 'reply') ? 'thinking' : workspace ? 'workspace' : thread.length ? 'chat' : 'home'
  const supported = ai.status !== 'unsupported'

  const progress = job && (
    <div className="glass progress-card" role="status" aria-live="polite">
      {ai.status === 'loading' ? (
        <>
          <header><Cpu size={15} color="var(--accent)" aria-hidden="true" /> <strong>{ai.cached.includes(ai.model) ? 'Loading the model' : 'Downloading the model (first run only)'}</strong><span>{Math.round(ai.progress * 100)}%</span></header>
          <div className="progress"><i style={{ width: `${ai.progress * 100}%` }} /></div>
          <pre style={{ maskImage: 'none' }}>{ai.message}</pre>
        </>
      ) : (
        <>
          <header>
            <Sparkles size={15} color="var(--accent)" aria-hidden="true" />
            <strong className="shimmer">{job.text ? (job.kind === 'refine' ? 'Rebuilding the workspace' : 'Building your workspace') : 'Planning the workspace'}</strong>
            <span>{job.text ? `${Math.round(job.text.length / 3.4)} tokens` : ''}</span>
          </header>
          <div className="progress"><i style={{ width: `${Math.min(96, 6 + job.text.length / 40)}%` }} /></div>
          {job.text && <pre>{job.text.slice(-420)}</pre>}
        </>
      )}
    </div>
  )

  const libraryContent = (
    <>
      <div className="label" style={{ margin: '6px 12px 8px' }}>Examples</div>
      {examples.map((example) => {
        const Icon = categoryIcon[example.category] ?? LayoutGrid
        return (
          <button key={example.id} type="button" className="library-item" onClick={() => openExample(example.id)}>
            <Icon size={16} color="var(--accent)" aria-hidden="true" /><span>{example.layout.title}</span><small>{example.category}</small>
          </button>
        )
      })}
      <div className="label" style={{ margin: '18px 12px 8px', display: 'flex', alignItems: 'center' }}>
        Recent
        {recent.some((item) => item.source === 'ai') && (
          <button type="button" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }} onClick={() => persist(recent.filter((item) => item.source === 'example'))}><Trash2 size={13} /> Clear</button>
        )}
      </div>
      {recent.filter((item) => item.source === 'ai').length ? recent.filter((item) => item.source === 'ai').map((item) => {
        const Icon = shellIcon[item.layout.shell] ?? History
        return (
          <button key={item.id} type="button" className="library-item" onClick={() => open(item)}>
            <Icon size={16} aria-hidden="true" /><span>{item.layout.title}</span>
          </button>
        )
      }) : <p style={{ margin: '4px 12px', color: 'var(--ink-3)', fontSize: 13 }}>Workspaces you create appear here.</p>}
    </>
  )

  const composer = (
    <form className="composer liquid" onSubmit={(event) => send(event)} aria-busy={!!job}>
      <div className="composer-inner">
        <label htmlFor="prompt" className="sr-only">Message LUMEN</label>
        <textarea id="prompt" value={prompt} maxLength={2000} rows={thread.length ? 1 : 2} autoFocus
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
          placeholder={thread.length ? 'Reply to LUMEN…' : 'Say hi, ask a question, or ask me to build something…'} disabled={!!job && job.kind !== 'refine'} />
        <div className="composer-footer">
          <button type="button" className="composer-status btn btn-ghost btn-sm" onClick={() => modelPanel.current?.showModal()}>
            <span className="dot" data-state={ai.busy ? 'busy' : ai.status} aria-hidden="true" />
            <span>{supported ? (ai.status === 'ready' ? 'Private · runs on your GPU' : ai.status === 'loading' ? `Loading model ${Math.round(ai.progress * 100)}%` : 'Private · model loads on first message') : 'WebGPU required'}</span>
          </button>
          {job && job.kind !== 'refine'
            ? <button type="button" className="btn btn-glass" onClick={() => controller.current?.abort()}><Square size={13} /> Stop</button>
            : <button type="submit" className="btn btn-primary btn-icon" disabled={!prompt.trim() || !supported} aria-label="Send"><ArrowUp size={17} /></button>}
        </div>
      </div>
    </form>
  )

  function openExample(id: string) {
    const saved = recent.find((item) => item.id === `example-${id}`)
    const example = examples.find((entry) => entry.id === id)!
    open(saved ?? { id: `example-${id}`, source: 'example', example: id, layout: example.layout, outputs: example.outputs ?? {} })
  }

  return (
    <>
      <div className="scene" data-mode={mode === 'workspace' ? 'workspace' : 'home'} data-ready={scene === 'ready'} aria-hidden="true">
        {scene !== 'off' && (
          <LiquidScene key={`${graphics}-${sceneKey}`} mode={mode} busy={ai.busy} graphics={graphics} onReady={() => setScene('ready')} onLost={() => {
            setScene('off')
            if (sceneKey < 3) window.setTimeout(() => {
              setSceneKey((value) => value + 1)
              setScene('on')
            }, 1500)
          }} />
        )}
        <div className="scene-veil" />
      </div>

      <div className="app">
        <header className="topbar liquid">
          <button type="button" className="brand" onClick={home} aria-label="LUMEN home">
            <span className="brand-orb" aria-hidden="true" /> LUMEN
          </button>
          {workspace && (
            <div className="crumb"><span aria-hidden="true">/</span><strong>{workspace.layout.title}</strong></div>
          )}
          <div className="topbar-actions">
            {(workspace || thread.length > 0) && <button type="button" className="btn btn-ghost btn-sm" onClick={newChat}><Plus size={14} /><span className="hide-sm">New chat</span></button>}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => library.current?.showModal()}><Library size={14} /><span className="hide-sm">Library</span></button>
            <button type="button" className="btn btn-ghost btn-sm" aria-label={`Graphics: ${graphics}. Switch to ${graphics === 'fancy' ? 'optimized' : 'fancy'}.`}
              title={graphics === 'fancy' ? 'Fancy graphics. Switch to optimized for smoother performance.' : 'Optimized graphics. Switch to fancy for the full effects.'}
              onClick={() => {
                const next = graphics === 'fancy' ? 'optimized' : 'fancy'
                setGraphics(next)
                try { localStorage.setItem(graphicsKey, next) } catch {}
              }}>
              {graphics === 'fancy' ? <Sparkles size={14} /> : <Gauge size={14} />}
              <span className="hide-sm">{graphics === 'fancy' ? 'Fancy' : 'Optimized'}</span>
            </button>
            <button type="button" className="btn btn-glass btn-sm model-chip" onClick={() => modelPanel.current?.showModal()} aria-label={`AI model: ${statusLabel(ai)}`}>
              <span className="dot" data-state={ai.busy ? 'busy' : ai.status} aria-hidden="true" />
              <span>AI</span><small>{statusLabel(ai)}</small>
            </button>
          </div>
        </header>

        {!workspace ? (
          <main className={thread.length ? 'conversation' : 'home'}>
            {thread.length === 0 ? (
              <>
                <section className="hero" aria-labelledby="hero-title">
                  <h1 id="hero-title">Hi, I’m LUMEN.<br /><em>Ask me anything.</em></h1>
                  <p>Chat like you would with any assistant. When you want a game, an app, a song, artwork, or a lesson, I’ll build it right here. Everything runs privately on your device.</p>
                  {composer}
                  {notice && <p className="notice" role="alert">{notice}</p>}
                  {!supported && !notice && <p className="notice">{ai.error} You can still open every example below.</p>}
                  {!job && (
                    <div className="suggestions">
                      {suggestions.map(([Icon, text]) => (
                        <button key={text} type="button" className="chip" onClick={() => void send(undefined, text)} disabled={!supported}><Icon size={14} aria-hidden="true" /> {text}</button>
                      ))}
                    </div>
                  )}
                </section>

                <div className="section-head">
                  <div>
                    <h2>Things I can build</h2>
                    <p>Open an example. No download needed.</p>
                  </div>
                </div>
                <div className="cards">
                  {examples.map((example) => {
                    const Icon = categoryIcon[example.category] ?? LayoutGrid
                    const [tint, glow] = tints[example.id] ?? tints.studio
                    return (
                      <button key={example.id} type="button" className="glass card" onClick={() => openExample(example.id)}>
                        <span className="card-icon" style={{ ['--tint' as string]: tint, ['--glow' as string]: glow }}><Icon size={19} aria-hidden="true" /></span>
                        <small>{example.category}</small>
                        <strong>{example.layout.title}</strong>
                        <p>{example.description}</p>
                      </button>
                    )
                  })}
                </div>

                <p className="footer-note">
                  Powered by open-weight Qwen models through WebLLM and WebGPU. Weights are cached by your browser; prompts never leave this device.<br />
                  <a href="https://github.com/MustafaS22/LUMEN" target="_blank" rel="noreferrer">Source on GitHub</a>
                </p>
              </>
            ) : (
              <>
                <div className="thread" aria-live="polite">
                  {thread.map((message, index) => (
                    <div key={index} className={`turn ${message.role}`}>
                      {message.role === 'assistant' && <span className="brand-orb turn-orb" aria-hidden="true" />}
                      <div className="turn-body">
                        <div className={`bubble ${message.role}`}>{rich(message.content)}</div>
                        {message.workspace && (() => {
                          const saved = recent.find((item) => item.id === message.workspace!.id)
                          const Icon = shellIcon[message.workspace.shell as keyof typeof shellIcon] ?? LayoutGrid
                          return (
                            <button type="button" className="glass workspace-chip" disabled={!saved} onClick={() => saved && open(saved)}>
                              <span className="card-icon"><Icon size={17} aria-hidden="true" /></span>
                              <span><strong>{message.workspace.title}</strong><small>{saved ? 'Open workspace' : 'No longer saved'}</small></span>
                            </button>
                          )
                        })()}
                      </div>
                    </div>
                  ))}
                  {job && job.kind !== 'refine' && (
                    <div className="turn assistant">
                      <span className="brand-orb turn-orb" aria-hidden="true" />
                      <div className="turn-body">
                        {job.kind === 'generate' || ai.status === 'loading' ? progress : (
                          <div className="bubble assistant">
                            {job.text ? rich(job.text) : <span className="typing" aria-label="Thinking"><i /><i /><i /></span>}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                  {notice && <p className="notice" role="alert" style={{ margin: 0 }}>{notice}</p>}
                  <div ref={chatEnd} />
                </div>
                <div className="thread-composer">{composer}</div>
              </>
            )}
          </main>
        ) : (
          <main className="workspace">
            <button type="button" className="btn btn-ghost btn-sm back" onClick={home}><ArrowLeft size={14} /> Back to chat</button>
            <div className="ws-head">
              <div>
                <h1 ref={heading} tabIndex={-1}>{workspace.layout.title}</h1>
                {workspace.layout.summary && <p>{workspace.layout.summary}</p>}
              </div>
              <span className="badge">{workspace.source === 'example' ? 'Example' : <><Sparkles size={12} /> Built on-device</>}</span>
            </div>
            <WorkspaceView
              key={workspace.id}
              layout={workspace.layout}
              outputs={workspace.outputs as Outputs}
              onLayout={(layout) => update({ ...workspace, layout })}
              onOutputs={(outputs) => update({ ...workspace, outputs })}
            />
            {job?.kind === 'refine' && <div style={{ position: 'fixed', left: '50%', bottom: 86, translate: '-50% 0', width: 'min(calc(100% - 28px), 720px)', zIndex: 20 }}>{progress}</div>}
            {notice && <p className="notice" role="alert">{notice}</p>}
            <form className="dock liquid" onSubmit={(event) => refine(event)}>
              <Sparkles size={17} className="lead" aria-hidden="true" />
              <label htmlFor="refine" className="sr-only">Change this workspace</label>
              <input id="refine" value={refinement} onChange={(event) => setRefinement(event.target.value)} maxLength={500} autoComplete="off"
                placeholder={supported ? 'Ask LUMEN to change this workspace…' : 'Refining needs WebGPU'} disabled={!!job || !supported} />
              {job?.kind === 'refine'
                ? <button type="button" className="btn btn-glass btn-icon" onClick={() => controller.current?.abort()} aria-label="Stop"><Square size={14} /></button>
                : <button type="submit" className="btn btn-primary btn-icon" disabled={!refinement.trim() || !!job || !supported} aria-label="Apply change"><ArrowUp size={16} /></button>}
            </form>
          </main>
        )}
      </div>

      <ModelPanel ref={modelPanel} />
      <dialog ref={library} className="sheet glass" aria-labelledby="library-title">
        <div className="sheet-head">
          <Library size={18} color="var(--accent)" aria-hidden="true" />
          <h2 id="library-title">Library</h2>
          <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => library.current?.close()} aria-label="Close"><X size={16} /></button>
        </div>
        {libraryContent}
      </dialog>
    </>
  )
}

/** Keeps generated code, art, and music when a refinement leaves that maker block's brief unchanged. */
function keepOutputs(current: Workspace, layout: LayoutSchema): Outputs {
  const spec = (layout_: LayoutSchema, type: string) => layout_.blocks.find((block) => block.type === type && 'spec' in block) as { spec: string } | undefined
  const same = (type: string) => spec(current.layout, type)?.spec === spec(layout, type)?.spec
  const outputs = current.outputs as Outputs
  return {
    ...(same('code') ? { code: outputs.code } : {}),
    ...(same('image') ? { art: outputs.art } : {}),
    ...(same('music') ? { music: outputs.music } : {}),
  }
}
