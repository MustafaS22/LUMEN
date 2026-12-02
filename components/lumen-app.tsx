'use client'

import {
  ArrowLeft, ArrowUp, BookOpen, Check, Code2, Copy, GraduationCap, ImageIcon, LayoutGrid, MessageCircle, Music2, PanelLeft, Pencil,
  RotateCcw, Search, Settings as SettingsIcon, Square, SquarePen, Trash2,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { artPlanSchema } from '@/lib/art'
import { getAI, initAI, isAbort, useAI } from '@/lib/ai/engine'
import { assistantReply, buildLayout, routeMessage, type Turn } from '@/lib/ai/tasks'
import { downloadFile } from '@/lib/download'
import { examples, type Outputs } from '@/lib/examples'
import { layoutSchema, type LayoutSchema } from '@/lib/layout-schema'
import { musicPlanSchema } from '@/lib/music'
import { BuildProgress, shellNames } from './build-progress'
import { Markdown } from './markdown'
import { Settings, statusLabel, type GraphicsSetting, type SettingsTab } from './settings'
import { WorkspaceView } from './workspace/workspace-view'
import type { SceneMode } from './liquid-scene'

const LiquidScene = dynamic(() => import('./liquid-scene'), { ssr: false })

const chatsKey = 'lumen.chats.v1'
const legacyChatKey = 'lumen.chat.v1'
const workspacesKey = 'lumen.workspaces.v2'
const graphicsKey = 'lumen.graphics'
const SIDEBAR = 280

const messageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  content: z.string(),
  workspace: z.object({ id: z.string(), title: z.string(), shell: z.string() }).optional(),
})
type Message = z.infer<typeof messageSchema>

const chatSchema = z.object({ id: z.string(), title: z.string(), updated: z.number(), messages: z.array(messageSchema) })
type Chat = z.infer<typeof chatSchema>

const workspaceSchema = z.object({
  id: z.string(),
  source: z.enum(['ai', 'example']),
  example: z.string().optional(),
  chatId: z.string().optional(),
  created: z.number().optional(),
  layout: layoutSchema,
  outputs: z.object({
    code: z.string().optional().catch(undefined),
    art: artPlanSchema.optional().catch(undefined),
    music: musicPlanSchema.optional().catch(undefined),
  }).catch({}),
})
type Workspace = z.infer<typeof workspaceSchema>

const shellIcon: Record<string, typeof LayoutGrid> = { dashboard: LayoutGrid, ide: Code2, publisher: BookOpen, gallery: ImageIcon, music: Music2, answer: MessageCircle }
const categoryShell: Record<string, string> = { Dashboard: 'dashboard', 'Code studio': 'ide', Documents: 'publisher', 'Vector studio': 'gallery', 'Music studio': 'music' }

/** What LUMEN can turn into. Each one fills the message box with a starting point. */
const modes: [typeof Code2, string, string][] = [
  [MessageCircle, 'Talk it through', 'Help me choose between two job offers'],
  [Code2, 'Build an app or game', 'Build me a neon snake game with a high score'],
  [GraduationCap, 'Learn a topic', 'Teach me how black holes form'],
  [LayoutGrid, 'Plan and track', 'Plan a two-week trip to Japan on a $3,000 budget'],
  [Music2, 'Make music', 'Make a lo-fi beat for studying'],
  [ImageIcon, 'Design artwork', 'Design a poster of a lighthouse at dawn'],
]

function load<T>(key: string, schema: z.ZodType<T>): T[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(saved) ? saved.flatMap((item) => {
      const parsed = schema.safeParse(item)
      return parsed.success ? [parsed.data] : []
    }) : []
  } catch {
    return []
  }
}

function titleFrom(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > 46 ? `${line.slice(0, 44).trimEnd()}…` : line
}

function groupOf(time: number) {
  const today = new Date().setHours(0, 0, 0, 0)
  if (time >= today) return 'Today'
  if (time >= today - 864e5) return 'Yesterday'
  if (time >= today - 7 * 864e5) return 'Previous 7 days'
  return 'Older'
}

function dateLabel(time?: number) {
  return time ? new Date(time).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''
}

export function LumenApp() {
  const ai = useAI()
  const [chats, setChats] = useState<Chat[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [view, setView] = useState<'chat' | 'workspaces'>('chat')
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [recent, setRecent] = useState<Workspace[]>([])
  const [prompt, setPrompt] = useState('')
  const [refinement, setRefinement] = useState('')
  const [job, setJob] = useState<{ kind: 'route' | 'reply' | 'generate' | 'refine'; text: string; chatId?: string } | null>(null)
  const [notice, setNotice] = useState('')
  const [scene, setScene] = useState<'off' | 'on' | 'ready'>('off')
  const [sceneKey, setSceneKey] = useState(0)
  const [graphics, setGraphics] = useState<GraphicsSetting>('fancy')
  const [wide, setWide] = useState(true)
  const [sidebar, setSidebar] = useState(true)
  const [query, setQuery] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general')
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const controller = useRef<AbortController | null>(null)
  const settings = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const chatEnd = useRef<HTMLDivElement>(null)
  const activeRef = useRef(activeId)
  const loaded = useRef(false)

  useEffect(() => {
    void initAI()
    setRecent(load(workspacesKey, workspaceSchema).slice(0, 40))
    let saved = load(chatsKey, chatSchema)
    if (!saved.length) {
      // Earlier versions kept a single conversation.
      const legacy = load(legacyChatKey, messageSchema)
      const first = legacy.find((message) => message.role === 'user')
      if (first) saved = [{ id: crypto.randomUUID(), title: titleFrom(first.content), updated: Date.now(), messages: legacy }]
    }
    setChats(saved)
    try {
      // Without a saved choice, start lighter on devices with few cores or little memory.
      const choice = localStorage.getItem(graphicsKey)
      const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8
      if (choice === 'fancy' || choice === 'optimized' || choice === 'off') setGraphics(choice)
      else if (navigator.hardwareConcurrency <= 4 || memory <= 4) setGraphics('optimized')
    } catch {}
    try {
      const gl = document.createElement('canvas').getContext('webgl2')
      gl?.getExtension('WEBGL_lose_context')?.loseContext()
      if (gl && !matchMedia('(prefers-reduced-motion: reduce)').matches) setScene('on')
    } catch {}
    const media = matchMedia(`(min-width: 900px)`)
    const sync = () => {
      setWide(media.matches)
      setSidebar(media.matches)
    }
    sync()
    media.addEventListener('change', sync)
    return () => {
      controller.current?.abort()
      media.removeEventListener('change', sync)
    }
  }, [])

  useEffect(() => {
    if (!loaded.current) return
    try { localStorage.setItem(chatsKey, JSON.stringify(chats.slice(0, 60))) } catch {}
  }, [chats])
  // Declared after the save effect so the first commit (still holding the empty initial list) is not saved.
  useEffect(() => { loaded.current = true }, [])

  useEffect(() => { activeRef.current = activeId }, [activeId])

  const chat = chats.find((entry) => entry.id === activeId)
  const thread = chat?.messages ?? []
  const jobHere = job && job.chatId === activeId

  useEffect(() => {
    if (!workspace && view === 'chat') chatEnd.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [thread.length, job?.kind, job?.text, workspace, view])

  useEffect(() => {
    if (workspace) heading.current?.focus({ preventScroll: true })
  }, [workspace?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(null), 5000)
    return () => window.clearTimeout(timer)
  }, [toast])

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const mod = event.metaKey || event.ctrlKey
      if (mod && event.shiftKey && event.key.toLowerCase() === 'o') {
        event.preventDefault()
        newChat()
      } else if (mod && event.key.toLowerCase() === 'b') {
        event.preventDefault()
        setSidebar((open) => !open)
      } else if (mod && event.key === ',') {
        event.preventDefault()
        openSettings('general')
      } else if (event.key === 'Escape' && controller.current && !document.querySelector('dialog[open]')) {
        controller.current.abort()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })

  function persistWorkspaces(next: Workspace[]) {
    setRecent(next)
    try { localStorage.setItem(workspacesKey, JSON.stringify(next)) } catch {}
  }

  function remember(item: Workspace) {
    persistWorkspaces([item, ...recent.filter((entry) => entry.id !== item.id)].slice(0, 40))
  }

  function closeDrawer() {
    if (!wide) setSidebar(false)
  }

  function open(item: Workspace) {
    controller.current?.abort()
    setNotice('')
    setRefinement('')
    setWorkspace(item)
    remember(item)
    closeDrawer()
    window.scrollTo({ top: 0 })
  }

  function openExample(id: string) {
    const saved = recent.find((item) => item.id === `example-${id}`)
    const example = examples.find((entry) => entry.id === id)!
    open(saved ?? { id: `example-${id}`, source: 'example', example: id, layout: example.layout, outputs: example.outputs ?? {} })
  }

  function openChat(id: string) {
    if (job?.kind === 'refine') controller.current?.abort()
    setActiveId(id)
    setWorkspace(null)
    setView('chat')
    setNotice('')
    closeDrawer()
  }

  function newChat() {
    if (job?.kind === 'refine') controller.current?.abort()
    setActiveId(null)
    setWorkspace(null)
    setView('chat')
    setNotice('')
    setPrompt('')
    closeDrawer()
    window.scrollTo({ top: 0 })
    window.setTimeout(() => input.current?.focus(), 0)
  }

  function showWorkspaces() {
    if (job?.kind === 'refine') controller.current?.abort()
    setWorkspace(null)
    setView('workspaces')
    setNotice('')
    closeDrawer()
    window.scrollTo({ top: 0 })
  }

  /** Leaves a workspace for the chat that made it, or for the workspace list. */
  function leaveWorkspace() {
    if (job?.kind === 'refine') controller.current?.abort()
    const origin = workspace?.chatId && chats.some((entry) => entry.id === workspace.chatId) ? workspace.chatId : null
    setWorkspace(null)
    setNotice('')
    if (origin) {
      setActiveId(origin)
      setView('chat')
    } else setView('workspaces')
  }

  function openSettings(tab: SettingsTab) {
    setSettingsTab(tab)
    closeDrawer()
    if (!settings.current?.open) settings.current?.showModal()
  }

  function append(chatId: string, message: Message) {
    setChats((current) => {
      const target = current.find((entry) => entry.id === chatId)
      if (!target) return current
      const next = { ...target, updated: Date.now(), messages: [...target.messages, message].slice(-80) }
      return [next, ...current.filter((entry) => entry.id !== chatId)]
    })
  }

  function deleteChat(id: string) {
    const removed = chats.find((entry) => entry.id === id)
    if (!removed) return
    if (job?.chatId === id) controller.current?.abort()
    setChats((current) => current.filter((entry) => entry.id !== id))
    if (activeId === id) setActiveId(null)
    setToast({
      text: `Deleted “${removed.title}”`,
      undo: () => setChats((current) => [...current, removed].sort((a, b) => b.updated - a.updated)),
    })
  }

  function renameChat(id: string, title: string) {
    const value = title.trim()
    if (value) setChats((current) => current.map((entry) => (entry.id === id ? { ...entry, title: value.slice(0, 80) } : entry)))
    setRenaming(null)
  }

  function deleteWorkspace(id: string) {
    const removed = recent.find((item) => item.id === id)
    if (!removed) return
    persistWorkspaces(recent.filter((item) => item.id !== id))
    setToast({ text: `Deleted “${removed.layout.title}”`, undo: () => persistWorkspaces([...recent]) })
  }

  async function send(event?: FormEvent) {
    event?.preventDefault()
    const value = prompt.trim()
    if (!value || controller.current) return
    if (getAI().status === 'unsupported') {
      setNotice(getAI().error)
      return
    }
    let id = activeId
    let base: Message[] = chat?.messages ?? []
    if (!id || !chat) {
      id = crypto.randomUUID()
      base = []
      setChats((current) => [{ id: id!, title: titleFrom(value), updated: Date.now(), messages: [] }, ...current])
      setActiveId(id)
      activeRef.current = id
    }
    const message: Message = { role: 'user', content: value }
    append(id, message)
    setPrompt('')
    await respond(id, [...base, message])
  }

  /** Routes the conversation to a chat reply or a built workspace, and adds the result to the chat. */
  async function respond(chatId: string, messages: Message[]) {
    const active = new AbortController()
    controller.current = active
    const history: Turn[] = messages.map(({ role, content }) => ({ role, content }))
    setNotice('')
    setJob({ kind: 'route', text: '', chatId })
    let partial = ''
    try {
      const route = await routeMessage(history, active.signal)
      if (route.mode === 'chat') {
        setJob({ kind: 'reply', text: '', chatId })
        const reply = await assistantReply(history, {
          signal: active.signal,
          onText: (text) => {
            partial = text
            setJob({ kind: 'reply', text, chatId })
          },
        })
        append(chatId, { role: 'assistant', content: reply })
      } else {
        setJob({ kind: 'generate', text: '', chatId })
        const layout = await buildLayout(route.request, null, { signal: active.signal, onText: (text) => setJob({ kind: 'generate', text, chatId }) })
        const item: Workspace = { id: crypto.randomUUID(), source: 'ai', chatId, created: Date.now(), layout, outputs: {} }
        append(chatId, {
          role: 'assistant',
          content: `I made **${layout.title}**. ${layout.summary}`,
          workspace: { id: item.id, title: layout.title, shell: layout.shell },
        })
        if (activeRef.current === chatId) open(item)
        else remember(item)
      }
    } catch (failure) {
      if (isAbort(failure)) {
        if (partial) append(chatId, { role: 'assistant', content: partial })
      } else {
        setNotice(failure instanceof SyntaxError
          ? 'The answer was cut off before it finished. Try a shorter or simpler request.'
          : failure instanceof Error ? failure.message : 'The model could not answer.')
      }
    } finally {
      if (controller.current === active) controller.current = null
      setJob(null)
    }
  }

  function retry() {
    if (!chat || controller.current) return
    const last = chat.messages[chat.messages.length - 1]
    if (last?.role !== 'assistant' || last.workspace) return
    const messages = chat.messages.slice(0, -1)
    setChats((current) => current.map((entry) => (entry.id === chat.id ? { ...entry, messages } : entry)))
    void respond(chat.id, messages)
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setToast({ text: 'Copied to clipboard' })
    } catch {
      setToast({ text: 'Copy failed. Your browser blocked clipboard access.' })
    }
  }

  function update(item: Workspace) {
    setWorkspace(item)
    remember(item)
  }

  async function refine(event?: FormEvent) {
    event?.preventDefault()
    const value = refinement.trim()
    const current = workspace
    if (!value || !current || controller.current) return
    if (getAI().status === 'unsupported') {
      setNotice(getAI().error)
      return
    }
    const active = new AbortController()
    controller.current = active
    setNotice('')
    setJob({ kind: 'refine', text: '' })
    try {
      const layout = await buildLayout(value, current.layout, {
        signal: active.signal,
        onText: (text) => setJob({ kind: 'refine', text }),
      })
      if (active.signal.aborted) return
      update({ ...current, layout, outputs: keepOutputs(current, layout) })
      setRefinement('')
    } catch (failure) {
      if (!isAbort(failure)) setNotice(failure instanceof SyntaxError
        ? 'The answer was cut off before the workspace was complete. Try a shorter request.'
        : failure instanceof Error ? failure.message : 'The model could not update this workspace.')
    } finally {
      if (controller.current === active) controller.current = null
      setJob(null)
    }
  }

  function changeGraphics(value: GraphicsSetting) {
    setGraphics(value)
    try { localStorage.setItem(graphicsKey, value) } catch {}
  }

  const mode: SceneMode = job?.kind === 'generate' || job?.kind === 'refine' ? 'thinking' : workspace ? 'workspace' : thread.length || view === 'workspaces' ? 'chat' : 'home'
  const supported = ai.status !== 'unsupported'
  const built = recent.filter((item) => item.source === 'ai')
  const docked = wide && sidebar

  const needle = query.trim().toLowerCase()
  const listed = needle
    ? chats.filter((entry) => entry.title.toLowerCase().includes(needle) || entry.messages.some((message) => message.content.toLowerCase().includes(needle)))
    : chats
  const groups = listed.reduce<[string, Chat[]][]>((all, entry) => {
    const name = groupOf(entry.updated)
    const group = all.find(([label]) => label === name)
    if (group) group[1].push(entry)
    else all.push([name, [entry]])
    return all
  }, [])

  const composer = (
    <form className="composer liquid" onSubmit={send} aria-busy={!!jobHere}>
      <label htmlFor="prompt" className="sr-only">Message LUMEN</label>
      <textarea id="prompt" ref={input} value={prompt} maxLength={4000} rows={1} autoFocus
        onChange={(event) => setPrompt(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}
        placeholder={thread.length ? 'Reply to LUMEN' : 'Ask anything, or describe what you need'} />
      {job && job.kind !== 'refine'
        ? <button type="button" className="btn btn-secondary btn-icon" onClick={() => controller.current?.abort()} aria-label="Stop generating" title="Stop (Esc)"><Square size={13} fill="currentColor" /></button>
        : <button type="submit" className="btn btn-primary btn-icon" disabled={!prompt.trim() || !supported} aria-label="Send message"><ArrowUp size={17} /></button>}
    </form>
  )

  const title = workspace ? workspace.layout.title : view === 'workspaces' ? 'Workspaces' : chat?.title ?? 'New chat'

  return (
    <>
      <div className="scene" data-mode={mode === 'workspace' ? 'workspace' : 'home'} data-ready={scene === 'ready'} aria-hidden="true">
        {scene !== 'off' && graphics !== 'off' && (
          <LiquidScene key={`${graphics}-${sceneKey}`} mode={mode} busy={ai.busy} graphics={graphics} shift={docked ? SIDEBAR / 2 : 0}
            onReady={() => setScene('ready')}
            onLost={() => {
              setScene('off')
              if (sceneKey < 3) window.setTimeout(() => {
                setSceneKey((value) => value + 1)
                setScene('on')
              }, 1500)
            }} />
        )}
        <div className="scene-veil" />
      </div>

      <div className="app" data-docked={docked} style={{ ['--side' as string]: `${SIDEBAR}px` }}>
        {!wide && sidebar && <button type="button" className="scrim" aria-label="Close sidebar" onClick={() => setSidebar(false)} />}
        <aside className="sidebar glass glass-deep" data-open={sidebar} aria-label="Chats and workspaces" inert={!sidebar}>
          <div className="side-head">
            <button type="button" className="brand" onClick={newChat} aria-label="LUMEN, new chat">
              <img src="/icon.svg" alt="" width={24} height={24} /> LUMEN
            </button>
            <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setSidebar(false)} aria-label="Close sidebar" title="Close sidebar (⌘B)"><PanelLeft size={16} /></button>
          </div>

          <nav className="side-nav">
            <button type="button" className="side-item" aria-current={!workspace && view === 'chat' && !activeId ? 'page' : undefined} onClick={newChat}>
              <SquarePen size={16} aria-hidden="true" /> New chat
            </button>
            <button type="button" className="side-item" aria-current={!workspace && view === 'workspaces' ? 'page' : undefined} onClick={showWorkspaces}>
              <LayoutGrid size={16} aria-hidden="true" /> Workspaces {built.length > 0 && <span className="count">{built.length}</span>}
            </button>
          </nav>

          <label className="side-search">
            <Search size={14} aria-hidden="true" />
            <span className="sr-only">Search chats</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search chats" />
          </label>

          <div className="side-list">
            {groups.map(([name, items]) => (
              <section key={name}>
                <h2 className="side-group">{name}</h2>
                {items.map((entry) => (
                  <div key={entry.id} className="chat-link" aria-current={!workspace && view === 'chat' && entry.id === activeId ? 'page' : undefined}>
                    {renaming === entry.id ? (
                      <input className="rename" defaultValue={entry.title} autoFocus aria-label="Chat name"
                        onBlur={(event) => renameChat(entry.id, event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') renameChat(entry.id, event.currentTarget.value)
                          if (event.key === 'Escape') setRenaming(null)
                        }} />
                    ) : (
                      <>
                        <button type="button" className="chat-open" onClick={() => openChat(entry.id)}>
                          {job?.chatId === entry.id && <span className="dot" data-state="busy" aria-label="Working" />}
                          <span>{entry.title}</span>
                        </button>
                        <span className="chat-actions">
                          <button type="button" aria-label={`Rename “${entry.title}”`} title="Rename" onClick={() => setRenaming(entry.id)}><Pencil size={13} /></button>
                          <button type="button" aria-label={`Delete “${entry.title}”`} title="Delete" onClick={() => deleteChat(entry.id)}><Trash2 size={13} /></button>
                        </span>
                      </>
                    )}
                  </div>
                ))}
              </section>
            ))}
            {!groups.length && <p className="side-empty">{needle ? 'No chats match your search.' : 'Your chats will appear here.'}</p>}
          </div>

          <div className="side-foot">
            <button type="button" className="side-item" onClick={() => openSettings('model')} title="AI model">
              <span className="dot" data-state={ai.busy ? 'busy' : ai.status} aria-hidden="true" />
              <span className="ellipsis">{statusLabel(ai)}</span>
            </button>
            <button type="button" className="side-item" onClick={() => openSettings('general')}>
              <SettingsIcon size={16} aria-hidden="true" /> Settings
            </button>
          </div>
        </aside>

        <div className="main">
          <header className="main-head">
            {!sidebar && (
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setSidebar(true)} aria-label="Open sidebar" title="Open sidebar (⌘B)"><PanelLeft size={16} /></button>
            )}
            <p className="main-title">{title}</p>
            {!sidebar && (
              <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={newChat} aria-label="New chat" title="New chat (⌘⇧O)"><SquarePen size={16} /></button>
            )}
          </header>

          {workspace ? (
            <main className="workspace">
              <div className="ws-head">
                <button type="button" className="btn btn-ghost btn-sm back" onClick={leaveWorkspace}>
                  <ArrowLeft size={14} /> {workspace.chatId && chats.some((entry) => entry.id === workspace.chatId) ? 'Back to chat' : 'All workspaces'}
                </button>
                <div className="ws-title">
                  <h1 ref={heading} tabIndex={-1}>{workspace.layout.title}</h1>
                  <span className="tag">{shellNames[workspace.layout.shell] ?? 'Workspace'}{workspace.source === 'example' ? ' · Template' : ''}</span>
                </div>
                {workspace.layout.summary && <p>{workspace.layout.summary}</p>}
              </div>
              <WorkspaceView
                key={workspace.id}
                layout={workspace.layout}
                outputs={workspace.outputs as Outputs}
                onLayout={(layout) => update({ ...workspace, layout })}
                onOutputs={(outputs) => update({ ...workspace, outputs })}
              />
              <div className="dock-wrap">
                {job?.kind === 'refine' && <BuildProgress text={job.text} refining />}
                {notice && <p className="notice" role="alert">{notice}</p>}
                <form className="dock liquid" onSubmit={refine}>
                  <label htmlFor="refine" className="sr-only">Describe a change to this workspace</label>
                  <input id="refine" value={refinement} onChange={(event) => setRefinement(event.target.value)} maxLength={500} autoComplete="off"
                    placeholder={supported ? 'Describe a change to this workspace' : 'Changes need WebGPU'} disabled={!!job || !supported} />
                  {job?.kind === 'refine'
                    ? <button type="button" className="btn btn-secondary btn-icon" onClick={() => controller.current?.abort()} aria-label="Stop"><Square size={13} fill="currentColor" /></button>
                    : <button type="submit" className="btn btn-primary btn-icon" disabled={!refinement.trim() || !!job || !supported} aria-label="Apply change"><ArrowUp size={16} /></button>}
                </form>
              </div>
            </main>
          ) : view === 'workspaces' ? (
            <main className="library">
              <header className="page-head">
                <h1>Workspaces</h1>
                <p>Everything LUMEN has built for you. Open one to keep using it, or describe a change to reshape it.</p>
              </header>
              {built.length ? (
                <div className="ws-grid">
                  {built.map((item) => {
                    const Icon = shellIcon[item.layout.shell] ?? LayoutGrid
                    return (
                      <article key={item.id} className="ws-card">
                        <button type="button" className="ws-card-open" onClick={() => open(item)}>
                          <span className="icon-box"><Icon size={16} aria-hidden="true" /></span>
                          <strong>{item.layout.title}</strong>
                          <p>{item.layout.summary}</p>
                          <small>{shellNames[item.layout.shell]}{item.created ? ` · ${dateLabel(item.created)}` : ''}</small>
                        </button>
                        <button type="button" className="btn btn-ghost btn-icon btn-sm ws-card-delete" aria-label={`Delete “${item.layout.title}”`} title="Delete" onClick={() => deleteWorkspace(item.id)}><Trash2 size={14} /></button>
                      </article>
                    )
                  })}
                </div>
              ) : (
                <div className="empty-state">
                  <LayoutGrid size={20} aria-hidden="true" />
                  <p>Nothing built yet. Ask LUMEN for an app, a lesson, a plan, a song, or artwork and it will show up here.</p>
                  <button type="button" className="btn btn-primary btn-sm" onClick={newChat}>Start a chat</button>
                </div>
              )}
              <header className="page-head sub">
                <h2>Templates</h2>
                <p>Ready-made workspaces. They open instantly, with no model download.</p>
              </header>
              <div className="ws-grid">
                {examples.map((example) => {
                  const Icon = shellIcon[categoryShell[example.category]] ?? LayoutGrid
                  return (
                    <article key={example.id} className="ws-card">
                      <button type="button" className="ws-card-open" onClick={() => openExample(example.id)}>
                        <span className="icon-box"><Icon size={16} aria-hidden="true" /></span>
                        <strong>{example.layout.title}</strong>
                        <p>{example.description}</p>
                        <small>{shellNames[categoryShell[example.category]] ?? example.category}</small>
                      </button>
                    </article>
                  )
                })}
              </div>
            </main>
          ) : thread.length === 0 && !jobHere ? (
            <main className="welcome">
              <h1>What do you need?</h1>
              <p className="lede">
                LUMEN adapts to the task. Ask a question and it answers. Ask for more and it becomes the tool for the job: an app, a lesson, a planner, a studio. You can keep reshaping it as you go.
              </p>
              {composer}
              {notice && <p className="notice" role="alert">{notice}</p>}
              {!supported && !notice && <p className="notice">{ai.error} You can still open the templates in Workspaces.</p>}
              <div className="modes">
                {modes.map(([Icon, label, example]) => (
                  <button key={label} type="button" className="mode" onClick={() => {
                    setPrompt(example)
                    input.current?.focus()
                  }}>
                    <Icon size={16} aria-hidden="true" />
                    <span><strong>{label}</strong><small>{example}</small></span>
                  </button>
                ))}
              </div>
              <p className="fineprint">Runs privately on your device. LUMEN can make mistakes, so check anything important.</p>
            </main>
          ) : (
            <main className="conversation">
              <div className="thread" aria-live="polite">
                {thread.map((message, index) => {
                  const last = index === thread.length - 1
                  return (
                    <div key={index} className={`turn ${message.role}${last ? ' last' : ''}`}>
                      {message.role === 'user' ? <div className="bubble">{message.content}</div> : (
                        <div className="answer">
                          <Markdown text={message.content} />
                          {message.workspace && (() => {
                            const saved = recent.find((item) => item.id === message.workspace!.id)
                            const Icon = shellIcon[message.workspace.shell] ?? LayoutGrid
                            return (
                              <button type="button" className="ws-link" disabled={!saved} onClick={() => saved && open(saved)}>
                                <span className="icon-box"><Icon size={16} aria-hidden="true" /></span>
                                <span><strong>{message.workspace.title}</strong><small>{saved ? `${shellNames[message.workspace.shell] ?? 'Workspace'} · Open` : 'Deleted'}</small></span>
                              </button>
                            )
                          })()}
                          {!message.workspace && (
                            <div className="turn-actions">
                              <button type="button" onClick={() => copy(message.content)} aria-label="Copy reply" title="Copy"><Copy size={14} /></button>
                              {last && !job && <button type="button" onClick={retry} aria-label="Regenerate reply" title="Regenerate"><RotateCcw size={14} /></button>}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
                {jobHere && (
                  <div className="turn assistant">
                    <div className="answer">
                      {job.kind === 'generate' || ai.status === 'loading' ? <BuildProgress text={job.kind === 'generate' ? job.text : ''} />
                        : job.text ? <Markdown text={job.text} />
                          : <span className="typing" aria-label="Thinking"><i /><i /><i /></span>}
                    </div>
                  </div>
                )}
                {notice && <p className="notice" role="alert">{notice}</p>}
                <div ref={chatEnd} />
              </div>
              <div className="thread-composer">
                {composer}
                <p className="fineprint">Runs privately on your device. LUMEN can make mistakes.</p>
              </div>
            </main>
          )}
        </div>
      </div>

      {toast && (
        <div className="toast" role="status">
          <Check size={14} aria-hidden="true" />
          <span>{toast.text}</span>
          {toast.undo && <button type="button" onClick={() => { toast.undo?.(); setToast(null) }}>Undo</button>}
        </div>
      )}

      <Settings ref={settings} tab={settingsTab} onTab={setSettingsTab} graphics={graphics} onGraphics={changeGraphics}
        counts={{ chats: chats.length, workspaces: built.length }}
        onExport={() => downloadFile('lumen-export.json', JSON.stringify({ exported: new Date().toISOString(), chats, workspaces: built }, null, 2), 'application/json')}
        onClearChats={() => {
          controller.current?.abort()
          setChats([])
          setActiveId(null)
        }}
        onClearWorkspaces={() => persistWorkspaces(recent.filter((item) => item.source === 'example'))} />
    </>
  )
}

/** Keeps generated code, art, and music when a change leaves that maker block's brief unchanged. */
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
