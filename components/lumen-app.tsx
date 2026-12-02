'use client'

import {
  ArrowUp, BookOpen, Code2, Cpu, History, ImageIcon, LayoutGrid, Library, MessageCircle, Music2, Plus, Sparkles, Square, Trash2, X,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { artPlanSchema } from '@/lib/art'
import { getAI, initAI, isAbort, useAI } from '@/lib/ai/engine'
import { buildLayout } from '@/lib/ai/tasks'
import { examples, type Outputs } from '@/lib/examples'
import { layoutSchema, type LayoutSchema } from '@/lib/layout-schema'
import { musicPlanSchema } from '@/lib/music'
import { GlassEffects } from './glass-effects'
import { ModelPanel, statusLabel } from './model-panel'
import { WorkspaceView } from './workspace/workspace-view'
import type { SceneMode } from './liquid-scene'

const LiquidScene = dynamic(() => import('./liquid-scene'), { ssr: false })

const storageKey = 'lumen.workspaces.v2'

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
  [Code2, 'A neon snake game with a high score'],
  [Music2, 'A lo-fi beat for late-night studying'],
  [ImageIcon, 'A poster of a lighthouse at dawn'],
  [LayoutGrid, 'A budget tracker for two weeks in Japan'],
  [MessageCircle, 'Explain how black holes form'],
  [BookOpen, 'A short guide to baking sourdough'],
]

export function LumenApp() {
  const ai = useAI()
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [recent, setRecent] = useState<Workspace[]>([])
  const [prompt, setPrompt] = useState('')
  const [refinement, setRefinement] = useState('')
  const [job, setJob] = useState<{ kind: 'generate' | 'refine'; text: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [scene, setScene] = useState<'off' | 'on' | 'ready'>('off')
  const [sceneKey, setSceneKey] = useState(0)
  const controller = useRef<AbortController | null>(null)
  const modelPanel = useRef<HTMLDialogElement>(null)
  const library = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)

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
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
      const gl = document.createElement('canvas').getContext('webgl2')
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      if (gl && !reduced) setScene('on')
    } catch {}
    return () => controller.current?.abort()
  }, [])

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

  function home() {
    controller.current?.abort()
    setWorkspace(null)
    setNotice('')
    library.current?.close()
    window.scrollTo({ top: 0 })
  }

  function update(item: Workspace) {
    setWorkspace(item)
    remember(item)
  }

  async function submit(kind: 'generate' | 'refine', event?: FormEvent) {
    event?.preventDefault()
    const value = (kind === 'refine' ? refinement : prompt).trim()
    if (!value || controller.current) return
    if (getAI().status === 'unsupported') {
      setNotice(getAI().error)
      return
    }
    const active = new AbortController()
    controller.current = active
    setNotice('')
    setJob({ kind, text: '' })
    const current = kind === 'refine' ? workspace : null
    try {
      const layout = await buildLayout(value, current?.layout ?? null, {
        signal: active.signal,
        onText: (text) => setJob({ kind, text }),
      })
      if (active.signal.aborted) return
      const outputs = current ? keepOutputs(current, layout) : {}
      const item: Workspace = { id: current?.id ?? crypto.randomUUID(), source: 'ai', layout, outputs }
      if (current) update(item)
      else open(item)
      if (kind === 'generate') setPrompt('')
      else setRefinement('')
    } catch (failure) {
      if (!isAbort(failure)) setNotice(failure instanceof SyntaxError
        ? 'The model’s answer was cut off before the workspace was complete. Try a shorter request.'
        : failure instanceof Error ? failure.message : 'The model could not build this workspace.')
    } finally {
      if (controller.current === active) controller.current = null
      setJob(null)
    }
  }

  const mode: SceneMode = job || ai.busy ? 'thinking' : workspace ? 'workspace' : 'home'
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
            <strong className="shimmer">{job.text ? (job.kind === 'refine' ? 'Rebuilding the workspace' : 'Designing your workspace') : 'Thinking about your request'}</strong>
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

  function openExample(id: string) {
    const saved = recent.find((item) => item.id === `example-${id}`)
    const example = examples.find((entry) => entry.id === id)!
    open(saved ?? { id: `example-${id}`, source: 'example', example: id, layout: example.layout, outputs: example.outputs ?? {} })
  }

  return (
    <>
      <GlassEffects />
      <div className="scene" data-mode={mode === 'workspace' ? 'workspace' : 'home'} data-ready={scene === 'ready'} aria-hidden="true">
        {scene !== 'off' && (
          <LiquidScene key={sceneKey} mode={mode} busy={ai.busy} onReady={() => setScene('ready')} onLost={() => {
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
            {workspace && <button type="button" className="btn btn-ghost btn-sm" onClick={home}><Plus size={14} /><span className="hide-sm">New</span></button>}
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => library.current?.showModal()}><Library size={14} /><span className="hide-sm">Library</span></button>
            <button type="button" className="btn btn-glass btn-sm model-chip" onClick={() => modelPanel.current?.showModal()} aria-label={`AI model: ${statusLabel(ai)}`}>
              <span className="dot" data-state={ai.busy ? 'busy' : ai.status} aria-hidden="true" />
              <span>AI</span><small>{statusLabel(ai)}</small>
            </button>
          </div>
        </header>

        {!workspace ? (
          <main className="home">
            <section className="hero" aria-labelledby="hero-title">
              <h1 id="hero-title">Describe it.<br /><em>Watch it become an app.</em></h1>
              <p>LUMEN builds dashboards, games, documents, artwork, and music from a sentence, with an AI model that runs entirely on your device.</p>

              <form className="composer liquid" onSubmit={(event) => submit('generate', event)} aria-busy={job?.kind === 'generate'}>
                <div className="composer-inner">
                  <label htmlFor="prompt" className="sr-only">What should LUMEN build?</label>
                  <textarea id="prompt" value={prompt} maxLength={500} rows={2} autoFocus
                    onChange={(event) => setPrompt(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault()
                        event.currentTarget.form?.requestSubmit()
                      }
                    }}
                    placeholder="A habit tracker for my morning routine…" disabled={!!job} />
                  <div className="composer-footer">
                    <button type="button" className="composer-status btn btn-ghost btn-sm" onClick={() => modelPanel.current?.showModal()}>
                      <span className="dot" data-state={ai.busy ? 'busy' : ai.status} aria-hidden="true" />
                      <span>{supported ? (ai.status === 'ready' ? 'Private · runs on your GPU' : ai.status === 'loading' ? `Loading model ${Math.round(ai.progress * 100)}%` : 'Private · model loads on first use') : 'WebGPU required'}</span>
                    </button>
                    {job
                      ? <button type="button" className="btn btn-glass" onClick={() => controller.current?.abort()}><Square size={13} /> Stop</button>
                      : <button type="submit" className="btn btn-primary" disabled={!prompt.trim() || !supported}>Build <ArrowUp size={16} /></button>}
                  </div>
                </div>
              </form>
              {job?.kind === 'generate' && <div style={{ width: 'min(100%, 760px)', margin: '0 auto' }}>{progress}</div>}
              {notice && <p className="notice" role="alert">{notice}</p>}
              {!supported && !notice && <p className="notice">{ai.error} You can still open every example below.</p>}

              {!job && (
                <div className="suggestions">
                  {suggestions.map(([Icon, text]) => (
                    <button key={text} type="button" className="chip" onClick={() => setPrompt(text)}><Icon size={14} aria-hidden="true" /> {text}</button>
                  ))}
                </div>
              )}
            </section>

            <div className="section-head">
              <div>
                <h2>Start from an example</h2>
                <p>Every studio, ready to explore. No download needed.</p>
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

            {recent.some((item) => item.source === 'ai') && (
              <>
                <div className="section-head"><div><h2>Recent</h2><p>Stored in this browser.</p></div></div>
                <div className="recent-list">
                  {recent.filter((item) => item.source === 'ai').map((item) => {
                    const Icon = shellIcon[item.layout.shell] ?? History
                    return <button key={item.id} type="button" className="chip" onClick={() => open(item)}><Icon size={14} aria-hidden="true" /> {item.layout.title}</button>
                  })}
                </div>
              </>
            )}

            <p className="footer-note">
              Powered by open-weight Qwen models through WebLLM and WebGPU. Weights are cached by your browser; prompts never leave this device.<br />
              <a href="https://github.com/MustafaS22/LUMEN" target="_blank" rel="noreferrer">Source on GitHub</a>
            </p>
          </main>
        ) : (
          <main className="workspace">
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
            <form className="dock liquid" onSubmit={(event) => submit('refine', event)}>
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
