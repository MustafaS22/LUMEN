'use client'

import { Code2, Download, Play, RefreshCw, Sparkles, Square, Wand2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isAbort, useAI } from '@/lib/ai/engine'
import { reviseCode, writeCode } from '@/lib/ai/tasks'
import { downloadFile, safeFilename } from '@/lib/download'
import type { CodeBlock } from '@/lib/layout-schema'
import { previewDocument } from '@/lib/preview'

export function CodeStudio({ block, code: saved, onCode }: { block: CodeBlock; code?: string; onCode: (code: string) => void }) {
  const ai = useAI()
  const [code, setCode] = useState(saved ?? '')
  const [rendered, setRendered] = useState(saved ?? '')
  const [revision, setRevision] = useState(0)
  const [stream, setStream] = useState<string | null>(null)
  const [mode, setMode] = useState<'build' | 'revise' | null>(null)
  const [error, setError] = useState('')
  const [instruction, setInstruction] = useState('')
  const [tab, setTab] = useState<'code' | 'preview'>('preview')
  const controller = useRef<AbortController | null>(null)
  const started = useRef(false)

  async function run(kind: 'build' | 'revise', change = '') {
    if (controller.current) return
    const active = new AbortController()
    controller.current = active
    setMode(kind)
    setError('')
    setStream('')
    setTab('code')
    try {
      const options = { signal: active.signal, onText: setStream }
      const html = kind === 'build' ? await writeCode(block.spec, options) : await reviseCode(code, change, options)
      setCode(html)
      setRendered(html)
      setRevision((value) => value + 1)
      onCode(html)
      setInstruction('')
      setTab('preview')
    } catch (failure) {
      if (!isAbort(failure)) setError(failure instanceof Error ? failure.message : 'The model could not write the app.')
    } finally {
      if (controller.current === active) {
        controller.current = null
        setStream(null)
        setMode(null)
      }
    }
  }

  useEffect(() => {
    if (!started.current && !saved && ai.status !== 'unsupported' && ai.status !== 'checking') {
      started.current = true
      void run('build')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ai.status])
  useEffect(() => () => {
    // Allow a remount (React Strict Mode, fast refresh) to start the stopped generation again.
    if (controller.current) started.current = false
    controller.current?.abort()
    controller.current = null
  }, [])

  const busy = mode !== null
  const lines = (stream ?? code).split('\n').length

  return (
    <section className="glass studio ide" aria-label={`${block.title} code studio`}>
      <div className="studio-bar">
        <Code2 size={17} color="var(--accent)" aria-hidden="true" />
        <h2>{block.title}</h2>
        <span className="badge">index.html · {lines} lines</span>
        <span className="spacer" />
        {busy
          ? <button type="button" className="btn btn-glass btn-sm" onClick={() => controller.current?.abort()}><Square size={13} /> Stop</button>
          : <button type="button" className="btn btn-glass btn-sm" onClick={() => run('build')} disabled={ai.status === 'unsupported'}><Sparkles size={14} /> {code ? 'Rebuild' : 'Build'}</button>}
        <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setRendered(code); setRevision((value) => value + 1); setTab('preview') }} disabled={!code || busy}><Play size={14} /> Run</button>
        <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => downloadFile(`${safeFilename(block.title)}.html`, code, 'text/html')} disabled={!code} aria-label="Download HTML"><Download size={15} /></button>
      </div>
      <div className="ide-tabs" role="tablist">
        {(['code', 'preview'] as const).map((name) => (
          <button key={name} type="button" role="tab" aria-selected={tab === name} className={`btn btn-sm ${tab === name ? 'btn-glass' : 'btn-ghost'}`} onClick={() => setTab(name)} style={{ textTransform: 'capitalize' }}>{name}</button>
        ))}
      </div>
      <div className="ide-panes">
        <div className={`ide-pane ${tab === 'code' ? 'is-active' : ''}`}>
          <div className="pane-label">
            <span>{stream !== null ? <span className="shimmer">{mode === 'revise' ? 'Revising' : 'Writing'} code on your GPU…</span> : 'Editor'}</span>
            <span>{stream !== null ? `${stream.length.toLocaleString()} chars` : 'Edit, then Run'}</span>
          </div>
          <label htmlFor="lumen-editor" className="sr-only">HTML source</label>
          <textarea id="lumen-editor" className="editor" spellCheck={false} value={stream ?? code} readOnly={busy}
            onChange={(event) => { setCode(event.target.value); onCode(event.target.value) }}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { setRendered(code); setRevision((value) => value + 1) }
            }} />
        </div>
        <div className={`ide-pane ${tab === 'preview' ? 'is-active' : ''}`}>
          <div className="pane-label"><span>Preview</span><span>Sandboxed · no network</span></div>
          {rendered
            ? <iframe key={revision} className="preview-frame" title={`${block.title} preview`} sandbox="allow-scripts" srcDoc={previewDocument(rendered)} />
            : (
              <div className="empty">
                {busy ? <><RefreshCw size={22} className="spin" aria-hidden="true" /><p className="shimmer">Building {block.title}…</p></> : (
                  <>
                    <Code2 size={26} color="var(--accent)" aria-hidden="true" />
                    <p>{ai.status === 'unsupported' ? ai.error : error || 'Build the app from its brief to see it running here.'}</p>
                    {ai.status !== 'unsupported' && <button type="button" className="btn btn-primary" onClick={() => run('build')}><Sparkles size={15} /> Build app</button>}
                  </>
                )}
              </div>
            )}
        </div>
      </div>
      {error && code && <p className="notice" style={{ margin: '0 10px 10px', maxWidth: 'none' }}>{error}</p>}
      <form className="revise" onSubmit={(event) => { event.preventDefault(); if (instruction.trim()) void run('revise', instruction.trim()) }}>
        <label htmlFor="code-instruction" className="sr-only">Describe a change</label>
        <input id="code-instruction" className="field" value={instruction} onChange={(event) => setInstruction(event.target.value)} maxLength={600}
          placeholder="Describe a change, like “add a high score” or “make it neon”…" disabled={busy || !code || ai.status === 'unsupported'} />
        <button type="submit" className="btn btn-glass" disabled={busy || !code || !instruction.trim()}><Wand2 size={15} /> Revise</button>
      </form>
    </section>
  )
}
