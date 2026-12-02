'use client'

import { BarChart3, CalendarClock, Check, LayoutGrid, ListChecks, Table2, Type } from 'lucide-react'
import { useId } from 'react'
import type { Block, ChartBlock, GridBlock, ListBlock, StatBlock, TableBlock, TextBlock, TimelineBlock } from '@/lib/layout-schema'

export function Stat({ block }: { block: StatBlock }) {
  return (
    <div className="glass stat">
      <div className="stat-label">{block.label}</div>
      <div className="stat-value">{block.value}</div>
      {block.delta && <span className="delta" data-positive={block.positive}>{block.delta}</span>}
    </div>
  )
}

function compact(value: number) {
  return Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

export function Chart({ block }: { block: ChartBlock }) {
  const id = useId().replace(/:/g, '')
  const W = 640
  const H = 240
  const pad = { l: 44, r: 12, t: 14, b: 30 }
  const max = Math.max(...block.data, 0)
  const min = Math.min(...block.data, 0)
  const span = max - min || 1
  const x = (i: number) => pad.l + ((W - pad.l - pad.r) * (block.kind === 'bar' ? i + 0.5 : i)) / (block.kind === 'bar' ? block.data.length : Math.max(1, block.data.length - 1))
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - (v - min) / span)
  const ticks = [0, 0.5, 1].map((f) => min + span * f)
  const line = block.data.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' ')
  const barWidth = Math.min(46, ((W - pad.l - pad.r) / block.data.length) * 0.58)

  return (
    <figure className="chart" style={{ margin: 0 }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${block.title}: ${block.data.map((v, i) => `${block.labels[i]} ${v}`).join(', ')}`}>
        <defs>
          <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#8fd3ff" stopOpacity=".45" />
            <stop offset="1" stopColor="#b8a2ff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`stroke-${id}`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#8fd3ff" />
            <stop offset="1" stopColor="#b8a2ff" />
          </linearGradient>
          <linearGradient id={`bar-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#c8ebff" />
            <stop offset="1" stopColor="#7a8cff" stopOpacity=".55" />
          </linearGradient>
        </defs>
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={pad.l} x2={W - pad.r} y1={y(tick)} y2={y(tick)} stroke="rgb(255 255 255 / 7%)" strokeDasharray="3 5" />
            <text x={pad.l - 8} y={y(tick) + 4} textAnchor="end">{compact(tick)}</text>
          </g>
        ))}
        {block.kind === 'bar' ? block.data.map((v, i) => (
          <rect key={i} x={x(i) - barWidth / 2} y={Math.min(y(v), y(0))} width={barWidth} height={Math.max(2, Math.abs(y(v) - y(0)))} rx={8} fill={`url(#bar-${id})`}>
            <title>{`${block.labels[i]}: ${v}`}</title>
          </rect>
        )) : (
          <>
            {block.kind === 'area' && <path d={`${line} L${x(block.data.length - 1)} ${y(min)} L${x(0)} ${y(min)}Z`} fill={`url(#fill-${id})`} />}
            <path d={line} fill="none" stroke={`url(#stroke-${id})`} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" style={{ filter: 'drop-shadow(0 0 6px rgb(143 211 255 / 60%))' }} />
            {block.data.map((v, i) => (
              <circle key={i} cx={x(i)} cy={y(v)} r={4} fill="#0b1020" stroke="#cfeaff" strokeWidth={2}>
                <title>{`${block.labels[i]}: ${v}`}</title>
              </circle>
            ))}
          </>
        )}
        {block.labels.map((label, i) => (
          <text key={i} x={x(i)} y={H - 8} textAnchor="middle">{label.length > 10 ? `${label.slice(0, 9)}…` : label}</text>
        ))}
      </svg>
    </figure>
  )
}

export function List({ block, onChange }: { block: ListBlock; onChange?: (block: ListBlock) => void }) {
  return (
    <ul className="list">
      {block.items.map((item, index) => (
        <li key={index} data-done={block.checklist && item.done}>
          {block.checklist ? (
            <button type="button" role="checkbox" aria-checked={item.done} className="check" aria-label={item.title}
              onClick={() => onChange?.({ ...block, items: block.items.map((entry, i) => (i === index ? { ...entry, done: !entry.done } : entry)) })}>
              {item.done && <Check size={14} strokeWidth={3} />}
            </button>
          ) : <span className="rank" aria-hidden="true">{index + 1}</span>}
          <span>{item.title}</span>
          {item.meta && <small>{item.meta}</small>}
        </li>
      ))}
    </ul>
  )
}

export function Grid({ block }: { block: GridBlock }) {
  return (
    <div className="tiles">
      {block.tiles.map((tile, index) => (
        <div key={index} className="glass-inset tile">
          <small>{tile.label}</small>
          <strong>{tile.value}</strong>
        </div>
      ))}
    </div>
  )
}

export function Table({ block }: { block: TableBlock }) {
  return (
    <div className="table-wrap">
      <table className="table">
        <thead><tr>{block.columns.map((column, index) => <th key={index} scope="col">{column}</th>)}</tr></thead>
        <tbody>
          {block.rows.map((row, r) => (
            <tr key={r}>{block.columns.map((_, c) => (c === 0 ? <th key={c} scope="row" style={{ textTransform: 'none', fontSize: 13, color: 'var(--ink)', fontWeight: 550, letterSpacing: 0, borderBottom: '1px solid rgb(255 255 255 / 5%)' }}>{row[c]}</th> : <td key={c}>{row[c]}</td>))}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Timeline({ block }: { block: TimelineBlock }) {
  return (
    <ol className="timeline">
      {block.events.map((event, index) => (
        <li key={index}>
          <small>{event.time}</small>
          <strong>{event.title}</strong>
          <p>{event.detail}</p>
        </li>
      ))}
    </ol>
  )
}

const icons = { chart: BarChart3, list: ListChecks, grid: LayoutGrid, table: Table2, timeline: CalendarClock, text: Type } as const

/** A titled glass panel for any data block. */
export function DataPanel({ block, onChange, className = '' }: { block: Block; onChange?: (block: Block) => void; className?: string }) {
  if (!(block.type in icons)) return null
  const Icon = icons[block.type as keyof typeof icons]
  const title = 'title' in block ? block.title : ''
  return (
    <section className={`glass panel ${className}`}>
      <h3 className="panel-title"><Icon size={16} aria-hidden="true" /> {title}</h3>
      {block.type === 'chart' && <Chart block={block} />}
      {block.type === 'list' && <List block={block} onChange={onChange} />}
      {block.type === 'grid' && <Grid block={block} />}
      {block.type === 'table' && <Table block={block} />}
      {block.type === 'timeline' && <Timeline block={block} />}
      {block.type === 'text' && <TextBody block={block} />}
    </section>
  )
}

export function TextBody({ block }: { block: TextBlock }) {
  return <div className="prose">{block.body}</div>
}
