import { z } from 'zod'

/**
 * The model writes a compact musical plan (key, progression, melody degrees,
 * groove). This module turns it into a full multitrack arrangement and plays
 * it with Web Audio, so even a small model produces coherent music.
 */

export const musicPlanSchema = z.object({
  title: z.string(),
  bpm: z.number().int(),
  key: z.enum(['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']),
  scale: z.enum(['major', 'minor', 'dorian', 'mixolydian', 'phrygian']),
  progression: z.array(z.number().int()).min(4).max(8),
  melody: z.array(z.object({ degree: z.number().int(), beats: z.number() })).min(8).max(32),
  lead: z.enum(['sine', 'square', 'sawtooth', 'triangle']),
  texture: z.enum(['pad', 'arpeggio', 'stabs']),
  bass: z.enum(['roots', 'octaves', 'walking', 'pulse']),
  groove: z.enum(['none', 'four-on-the-floor', 'backbeat', 'half-time', 'breakbeat']),
})

export type MusicPlan = z.infer<typeof musicPlanSchema>

export type Note = { p: number; t: number; d: number; v?: number }
export type Track = { name: string; kind: 'lead' | 'chords' | 'bass' | 'drums'; wave: OscillatorType; volume: number; notes: Note[] }
export type Composition = { title: string; bpm: number; bars: number; key: string; scale: string; tracks: Track[] }

const scales: Record<MusicPlan['scale'], number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
}
const keys = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B']

export const DRUM = { kick: 36, snare: 38, hat: 42 }

export function arrange(plan: MusicPlan): Composition {
  const steps = scales[plan.scale]
  const root = keys.indexOf(plan.key)
  const pitch = (degree: number, octave: number) => {
    const index = degree - 1
    const wrapped = ((index % 7) + 7) % 7
    return 12 * (octave + 1) + root + steps[wrapped] + 12 * Math.floor(index / 7)
  }
  const progression = plan.progression.map((degree) => Math.min(7, Math.max(1, Math.round(degree))))
  const bars = progression.length * Math.max(1, Math.round(8 / progression.length))
  const total = bars * 4
  const chordAt = (bar: number) => progression[bar % progression.length]

  const chords: Note[] = []
  const bass: Note[] = []
  const drums: Note[] = []
  for (let bar = 0; bar < bars; bar++) {
    const degree = chordAt(bar)
    const triad = [pitch(degree, 4), pitch(degree + 2, 4), pitch(degree + 4, 4)]
    const t = bar * 4
    if (plan.texture === 'pad') triad.forEach((p) => chords.push({ p, t, d: 4, v: 0.7 }))
    if (plan.texture === 'stabs') [0, 1.5, 2.5].forEach((offset) => triad.forEach((p) => chords.push({ p, t: t + offset, d: 0.4, v: 0.85 })))
    if (plan.texture === 'arpeggio') {
      const pattern = [...triad, triad[1] + 12, triad[2], triad[1], triad[0] + 12, triad[1]]
      pattern.forEach((p, index) => chords.push({ p, t: t + index * 0.5, d: 0.45, v: 0.7 }))
    }
    const low = pitch(degree, 2)
    if (plan.bass === 'roots') bass.push({ p: low, t, d: 2 }, { p: low, t: t + 2, d: 2 })
    if (plan.bass === 'octaves') for (let i = 0; i < 8; i++) bass.push({ p: low + (i % 2 ? 12 : 0), t: t + i * 0.5, d: 0.45 })
    if (plan.bass === 'pulse') for (let i = 0; i < 8; i++) bass.push({ p: low, t: t + i * 0.5, d: 0.3 })
    if (plan.bass === 'walking') [0, 2, 4, 5].forEach((step, i) => bass.push({ p: pitch(degree + step, 2), t: t + i, d: 0.9 }))

    const hit = (p: number, beat: number, v = 1) => drums.push({ p, t: t + beat, d: 0.25, v })
    if (plan.groove === 'four-on-the-floor') {
      [0, 1, 2, 3].forEach((b) => hit(DRUM.kick, b))
      ;[1, 3].forEach((b) => hit(DRUM.snare, b, 0.8))
      ;[0.5, 1.5, 2.5, 3.5].forEach((b) => hit(DRUM.hat, b, 0.6))
    } else if (plan.groove === 'backbeat') {
      ;[0, 2.5].forEach((b) => hit(DRUM.kick, b))
      ;[1, 3].forEach((b) => hit(DRUM.snare, b))
      for (let i = 0; i < 8; i++) hit(DRUM.hat, i * 0.5, i % 2 ? 0.4 : 0.7)
    } else if (plan.groove === 'half-time') {
      hit(DRUM.kick, 0)
      hit(DRUM.kick, 1.75, 0.7)
      hit(DRUM.snare, 2)
      for (let i = 0; i < 4; i++) hit(DRUM.hat, i, 0.5)
    } else if (plan.groove === 'breakbeat') {
      ;[0, 1.75, 2.5].forEach((b) => hit(DRUM.kick, b))
      ;[1, 3, 3.75].forEach((b, i) => hit(DRUM.snare, b, i === 2 ? 0.5 : 1))
      for (let i = 0; i < 8; i++) hit(DRUM.hat, i * 0.5, 0.5)
    }
  }

  const melody: Note[] = []
  let cursor = 0
  for (let pass = 0; cursor < total && pass < 16; pass++) {
    for (const step of plan.melody) {
      if (cursor >= total) break
      const beats = Math.min(4, Math.max(0.5, Math.round(step.beats * 2) / 2))
      const d = Math.min(beats, total - cursor)
      if (step.degree > 0) melody.push({ p: pitch(Math.min(14, step.degree), 5), t: cursor, d: d * 0.92 })
      cursor += beats
    }
  }

  const tracks: Track[] = [
    { name: 'Lead', kind: 'lead', wave: plan.lead, volume: 0.55, notes: melody },
    { name: plan.texture === 'pad' ? 'Pad' : plan.texture === 'arpeggio' ? 'Arp' : 'Keys', kind: 'chords', wave: plan.texture === 'pad' ? 'sawtooth' : 'triangle', volume: plan.texture === 'pad' ? 0.28 : 0.4, notes: chords },
    { name: 'Bass', kind: 'bass', wave: 'sawtooth', volume: 0.6, notes: bass },
  ]
  if (drums.length) tracks.push({ name: 'Drums', kind: 'drums', wave: 'sine', volume: 0.8, notes: drums })
  return { title: plan.title, bpm: Math.min(180, Math.max(60, Math.round(plan.bpm))), bars, key: plan.key, scale: plan.scale, tracks }
}

const frequency = (p: number) => 440 * Math.pow(2, (p - 69) / 12)

export type Player = { stop(): void; position(): number }

/** Loops the composition with lookahead scheduling. `position` reports the playhead in beats. */
export function play(composition: Composition, muted: Set<string>): Player {
  const context = new AudioContext()
  const master = context.createDynamicsCompressor()
  master.threshold.value = -14
  master.ratio.value = 3
  const out = context.createGain()
  out.gain.value = 0.9
  master.connect(out).connect(context.destination)

  // A generated impulse gives every track a shared room without loading assets.
  const reverb = context.createConvolver()
  const length = context.sampleRate * 2.2
  const impulse = context.createBuffer(2, length, context.sampleRate)
  for (let channel = 0; channel < 2; channel++) {
    const data = impulse.getChannelData(channel)
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 3)
  }
  reverb.buffer = impulse
  const wet = context.createGain()
  wet.gain.value = 0.22
  reverb.connect(wet).connect(master)

  const noise = context.createBuffer(1, context.sampleRate, context.sampleRate)
  const samples = noise.getChannelData(0)
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1

  const spb = 60 / composition.bpm
  const loop = composition.bars * 4 * spb
  const start = context.currentTime + 0.1

  function drum(note: Note, at: number) {
    const gain = context.createGain()
    const level = (note.v ?? 1) * 0.9
    gain.connect(master)
    if (note.p === DRUM.kick) {
      const osc = context.createOscillator()
      osc.frequency.setValueAtTime(150, at)
      osc.frequency.exponentialRampToValueAtTime(42, at + 0.14)
      gain.gain.setValueAtTime(level, at)
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.32)
      osc.connect(gain)
      osc.start(at)
      osc.stop(at + 0.34)
      return
    }
    const source = context.createBufferSource()
    source.buffer = noise
    const filter = context.createBiquadFilter()
    const snare = note.p === DRUM.snare
    filter.type = snare ? 'bandpass' : 'highpass'
    filter.frequency.value = snare ? 1800 : 7500
    const decay = snare ? 0.18 : 0.05
    gain.gain.setValueAtTime(level * (snare ? 0.7 : 0.28), at)
    gain.gain.exponentialRampToValueAtTime(0.001, at + decay)
    source.connect(filter).connect(gain)
    if (snare) gain.connect(reverb)
    source.start(at)
    source.stop(at + decay + 0.02)
  }

  function tone(track: Track, note: Note, at: number) {
    const duration = Math.max(0.06, note.d * spb)
    const osc = context.createOscillator()
    osc.type = track.wave
    osc.frequency.value = frequency(note.p)
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = track.kind === 'bass' ? 900 : track.kind === 'chords' ? 2400 : 4200
    const gain = context.createGain()
    const peak = track.volume * 0.2 * (note.v ?? 1)
    const attack = track.kind === 'chords' && note.d >= 2 ? 0.25 : 0.012
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(peak, at + attack)
    gain.gain.setTargetAtTime(peak * 0.6, at + attack, 0.15)
    gain.gain.setTargetAtTime(0, at + duration, 0.08)
    osc.connect(filter).connect(gain).connect(master)
    if (track.kind !== 'bass') gain.connect(reverb)
    osc.start(at)
    osc.stop(at + duration + 0.5)
  }

  let scheduled = 0
  function schedule() {
    while (start + scheduled * loop < context.currentTime + 1.5) {
      const offset = start + scheduled * loop
      for (const track of composition.tracks) {
        if (muted.has(track.name)) continue
        for (const note of track.notes) {
          const at = offset + note.t * spb
          if (track.kind === 'drums') drum(note, at)
          else tone(track, note, at)
        }
      }
      scheduled++
    }
  }
  schedule()
  const timer = window.setInterval(schedule, 400)

  return {
    stop() {
      window.clearInterval(timer)
      out.gain.setTargetAtTime(0, context.currentTime, 0.05)
      window.setTimeout(() => context.close(), 250)
    },
    position() {
      const beats = composition.bars * 4
      const elapsed = (context.currentTime - start) / spb
      return elapsed < 0 ? 0 : elapsed % beats
    },
  }
}
