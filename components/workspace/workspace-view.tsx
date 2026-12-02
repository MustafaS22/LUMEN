'use client'

import { FileDown, FileText } from 'lucide-react'
import type { Outputs } from '@/lib/examples'
import { downloadFile, safeFilename } from '@/lib/download'
import type { Block, ChatBlock, LayoutSchema, TextBlock } from '@/lib/layout-schema'
import { ArtStudio } from './art-studio'
import { DataPanel, Stat } from './blocks'
import { ChatPanel } from './chat-panel'
import { CodeStudio } from './code-studio'
import { MusicStudio } from './music-studio'

type Props = {
  layout: LayoutSchema
  outputs: Outputs
  onLayout: (layout: LayoutSchema) => void
  onOutputs: (outputs: Outputs) => void
}

const wide = new Set(['table', 'timeline', 'chart'])

function spanFor(block: Block, index: number, blocks: Block[]) {
  if (block.type === 'table') return 'span-12'
  if (wide.has(block.type)) return 'span-7'
  const previous = blocks[index - 1]
  return previous && wide.has(previous.type) && previous.type !== 'table' ? 'span-5' : 'span-6'
}

export function WorkspaceView({ layout, outputs, onLayout, onOutputs }: Props) {
  const blocks = layout.blocks
  const chat = blocks.find((block): block is ChatBlock => block.type === 'chat')
  const stats = blocks.filter((block) => block.type === 'stat')
  const data = blocks.filter((block) => !['stat', 'chat', 'code', 'image', 'music'].includes(block.type))
  const replace = (target: Block, next: Block) => onLayout({ ...layout, blocks: blocks.map((block) => (block === target ? next : block)) })

  const dataPanels = (spans: boolean) => data.map((block, index) => (
    <DataPanel key={index} block={block} className={spans ? spanFor(block, index, data) : ''} onChange={(next) => replace(block, next)} />
  ))
  const statRow = stats.length > 0 && (
    <div className="stats">{stats.map((block, index) => <Stat key={index} block={block as Extract<Block, { type: 'stat' }>} />)}</div>
  )
  const chatPanel = chat && <ChatPanel block={chat} context={layout.title} />

  switch (layout.shell) {
    case 'ide': {
      const code = blocks.find((block) => block.type === 'code')!
      return (
        <div className="stack">
          <CodeStudio key={code.spec} block={code} code={outputs.code} onCode={(value) => onOutputs({ ...outputs, code: value })} />
          {(chat || data.length > 0) && (
            <div className="grid-dash">
              {chat && <div className="span-5"><ChatPanel block={chat} context={layout.title} /></div>}
              {data.map((block, index) => <DataPanel key={index} block={block} className={chat ? 'span-7' : 'span-6'} onChange={(next) => replace(block, next)} />)}
            </div>
          )}
        </div>
      )
    }
    case 'gallery': {
      const image = blocks.find((block) => block.type === 'image')!
      return <ArtStudio key={image.spec} block={image} plan={outputs.art} onPlan={(art) => onOutputs({ ...outputs, art })} side={<>{chatPanel}{dataPanels(false)}</>} />
    }
    case 'music': {
      const music = blocks.find((block) => block.type === 'music')!
      return (
        <div className="with-side">
          <MusicStudio key={music.spec} block={music} plan={outputs.music} onPlan={(plan) => onOutputs({ ...outputs, music: plan })} />
          <div className="side-stack">{chatPanel}{dataPanels(false)}</div>
        </div>
      )
    }
    case 'publisher':
      return <Document layout={layout} onLayout={onLayout} chat={chatPanel} />
    case 'answer':
      return (
        <div className={data.length || stats.length ? 'with-side' : ''} style={data.length || stats.length ? undefined : { maxWidth: 860, margin: '0 auto' }}>
          {chat ? <ChatPanel block={chat} context={layout.title} tall /> : <div className="stack">{dataPanels(false)}</div>}
          {chat && (data.length > 0 || stats.length > 0) && <div className="side-stack">{statRow}{dataPanels(false)}</div>}
        </div>
      )
    default:
      return chat ? (
        <div className="with-side">
          <div className="grid-dash">{statRow}{dataPanels(true)}</div>
          <div className="side-stack">{chatPanel}</div>
        </div>
      ) : <div className="grid-dash">{statRow}{dataPanels(true)}</div>
  }
}

function Document({ layout, onLayout, chat }: { layout: LayoutSchema; onLayout: (layout: LayoutSchema) => void; chat: React.ReactNode }) {
  const sections = layout.blocks.filter((block): block is TextBlock => block.type === 'text')
  const others = layout.blocks.filter((block) => block.type !== 'text' && block.type !== 'chat')
  const edit = (target: TextBlock, patch: Partial<TextBlock>) =>
    onLayout({ ...layout, blocks: layout.blocks.map((block) => (block === target ? { ...target, ...patch } : block)) })
  const markdown = `# ${layout.title}\n\n${sections.map((section) => `## ${section.title}\n\n${section.body}`).join('\n\n')}\n`

  return (
    <div className={chat ? 'with-side' : ''}>
      <div className="doc">
        <nav className="glass toc" aria-label="Sections">
          <div className="label" style={{ padding: '6px 12px 10px' }}>Sections</div>
          {sections.map((section, index) => (
            <button key={index} type="button" onClick={() => document.getElementById(`section-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>{section.title}</button>
          ))}
          <button type="button" style={{ marginTop: 8, color: 'var(--accent)' }} onClick={() => downloadFile(`${safeFilename(layout.title)}.md`, markdown, 'text/markdown')}>
            <FileDown size={14} style={{ verticalAlign: -2, marginRight: 6 }} /> Export Markdown
          </button>
        </nav>
        <article className="glass glass-deep paper">
          <div className="label" style={{ marginBottom: 18 }}><FileText size={12} style={{ verticalAlign: -1, marginRight: 6 }} />Document · {sections.reduce((sum, s) => sum + s.body.split(/\s+/).length, 0)} words</div>
          {sections.map((section, index) => (
            <section key={index} id={`section-${index}`}>
              <label className="sr-only" htmlFor={`heading-${index}`}>Section heading</label>
              <input id={`heading-${index}`} value={section.title} onChange={(event) => edit(section, { title: event.target.value })} />
              <label className="sr-only" htmlFor={`body-${index}`}>Section text</label>
              <textarea id={`body-${index}`} value={section.body} onChange={(event) => edit(section, { body: event.target.value })} />
            </section>
          ))}
          {others.map((block, index) => <div key={index} style={{ marginTop: 28 }}><DataPanel block={block} /></div>)}
        </article>
      </div>
      {chat && <div className="side-stack">{chat}</div>}
    </div>
  )
}
