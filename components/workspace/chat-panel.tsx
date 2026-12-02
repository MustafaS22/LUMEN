'use client'

import { ArrowUp, Sparkles, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { isAbort, useAI } from '@/lib/ai/engine'
import { chatReply, type ChatMessage } from '@/lib/ai/tasks'
import type { ChatBlock } from '@/lib/layout-schema'

function rich(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') ? <strong key={index}>{part.slice(2, -2)}</strong> : part,
  )
}

export function ChatPanel({ block, context, tall = false }: { block: ChatBlock; context: string; tall?: boolean }) {
  const ai = useAI()
  const [messages, setMessages] = useState<ChatMessage[]>(() => (block.intro ? [{ role: 'assistant', content: block.intro }] : []))
  const [draft, setDraft] = useState('')
  const [streaming, setStreaming] = useState<string | null>(null)
  const [error, setError] = useState('')
  const controller = useRef<AbortController | null>(null)
  const log = useRef<HTMLDivElement>(null)
  const partial = useRef('')

  useEffect(() => () => controller.current?.abort(), [])
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight, behavior: 'smooth' })
  }, [messages, streaming])

  async function send(event: React.FormEvent) {
    event.preventDefault()
    const content = draft.trim()
    if (!content || controller.current) return
    const next: ChatMessage[] = [...messages, { role: 'user', content }]
    setMessages(next)
    setDraft('')
    setError('')
    setStreaming('')
    partial.current = ''
    const active = new AbortController()
    controller.current = active
    try {
      const reply = await chatReply(block.persona, context, next.filter((m, i) => i > 0 || m.role === 'user'), {
        signal: active.signal,
        onText: (text) => {
          partial.current = text
          setStreaming(text)
        },
      })
      setMessages((current) => [...current, { role: 'assistant', content: reply }])
    } catch (failure) {
      if (isAbort(failure)) {
        const text = partial.current
        if (text) setMessages((current) => [...current, { role: 'assistant', content: text }])
      } else setError(failure instanceof Error ? failure.message : 'The model did not reply.')
    } finally {
      controller.current = null
      setStreaming(null)
    }
  }

  const unavailable = ai.status === 'unsupported'
  return (
    <section className={`glass chat ${tall ? 'tall' : ''}`} aria-label={block.title}>
      <header className="chat-head">
        <span className="chat-avatar"><Sparkles size={16} aria-hidden="true" /></span>
        <span>
          <strong>{block.title}</strong>
          <small>{unavailable ? 'Needs WebGPU' : ai.status === 'ready' ? 'On-device assistant' : 'Starts when you send a message'}</small>
        </span>
      </header>
      <div className="chat-log" ref={log} aria-live="polite">
        {messages.map((message, index) => (
          <div key={index} className={`msg ${message.role}`}>{rich(message.content)}</div>
        ))}
        {streaming !== null && (
          <div className="msg assistant">
            {streaming ? rich(streaming) : <span className="typing" aria-label="Thinking"><i /><i /><i /></span>}
          </div>
        )}
        {error && <div className="msg assistant error">{error}</div>}
      </div>
      <form className="chat-form" onSubmit={send}>
        <label htmlFor={`chat-${block.title}`} className="sr-only">Message {block.title}</label>
        <input id={`chat-${block.title}`} className="field" value={draft} onChange={(event) => setDraft(event.target.value)}
          placeholder={block.placeholder || 'Ask anything…'} disabled={unavailable} maxLength={2000} autoComplete="off" />
        {streaming !== null
          ? <button type="button" className="btn btn-glass btn-icon" onClick={() => controller.current?.abort()} aria-label="Stop"><Square size={14} /></button>
          : <button type="submit" className="btn btn-primary btn-icon" disabled={!draft.trim() || unavailable} aria-label="Send"><ArrowUp size={16} /></button>}
      </form>
    </section>
  )
}
