import type { ArtPlan } from './art'
import type { LayoutSchema } from './layout-schema'
import type { MusicPlan } from './music'

export type Outputs = { code?: string; art?: ArtPlan; music?: MusicPlan }

type Example = {
  id: string
  category: string
  description: string
  layout: LayoutSchema
  outputs?: Outputs
}

export const focusTimerCode = `<!DOCTYPE html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Focus timer</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center;
    padding: 18px; background: radial-gradient(circle at 30% 20%, #1c2b4a, #0b0d14 70%); color: #eef4ff; font: 16px system-ui; }
  main { text-align: center; }
  h1 { font-size: 1.15rem; margin: 0; }
  output { display: block; padding: .15em 0; font: 200 clamp(3.5rem, 18vw, 8rem) system-ui; letter-spacing: -.04em; font-variant-numeric: tabular-nums; }
  button { background: #7cc8ff; color: #06121f; border: 0; border-radius: 999px;
    padding: .75rem 1.4rem; font: 600 15px system-ui; cursor: pointer; }
  #reset { background: #ffffff14; color: #dbe6f5; }
</style>
<main>
  <h1>Focus timer</h1>
  <output id="clock" aria-label="Time remaining" aria-live="off">25:00</output>
  <button id="toggle">Start</button>
  <button id="reset">Reset</button>
</main>
<script>
  const clock = document.querySelector('#clock');
  const toggle = document.querySelector('#toggle');
  let remaining = 25 * 60;
  let deadline = 0;
  let interval;

  function render() {
    const minutes = String(Math.floor(remaining / 60)).padStart(2, '0');
    const seconds = String(remaining % 60).padStart(2, '0');
    clock.textContent = minutes + ':' + seconds;
  }
  function pause() {
    clearInterval(interval);
    interval = undefined;
    toggle.textContent = 'Start';
  }
  function tick() {
    remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
    render();
    if (remaining === 0) pause();
  }
  toggle.onclick = () => {
    if (interval) { tick(); pause(); return; }
    if (remaining === 0) remaining = 25 * 60;
    deadline = Date.now() + remaining * 1000;
    interval = setInterval(tick, 200);
    toggle.textContent = 'Pause';
    render();
  };
  document.querySelector('#reset').onclick = () => {
    pause();
    remaining = 25 * 60;
    render();
  };
</script>
</html>`

export const examples: Example[] = [
  {
    id: 'studio',
    category: 'Dashboard',
    description: 'Review a creative team’s launch metrics and next steps.',
    layout: {
      shell: 'dashboard',
      title: 'Studio launch dashboard',
      summary: 'Sample campaign data for a small creative studio.',
      blocks: [
        { type: 'stat', label: 'Landing visits', value: '24,680', delta: '+18% this month', positive: true },
        { type: 'stat', label: 'Waitlist signups', value: '1,842', delta: '+24% this month', positive: true },
        { type: 'stat', label: 'Signup conversion', value: '7.5%', delta: '+0.4 percentage points', positive: true },
        { type: 'chart', title: 'Weekly signups', kind: 'line', data: [148, 205, 271, 319, 404, 495], labels: ['Week 1', 'Week 2', 'Week 3', 'Week 4', 'Week 5', 'Week 6'] },
        { type: 'list', title: 'Launch checklist', checklist: true, items: [
          { title: 'Review landing page', meta: 'Design', done: true },
          { title: 'Test signup flow', meta: 'Product', done: false },
          { title: 'Schedule announcement', meta: 'Marketing', done: false },
        ] },
        { type: 'table', title: 'Acquisition channels', columns: ['Channel', 'Visits', 'Signups'], rows: [
          ['Organic search', '10,210', '843'],
          ['Social', '8,940', '586'],
          ['Referrals', '5,530', '413'],
        ] },
      ],
    },
  },
  {
    id: 'timer',
    category: 'Code studio',
    description: 'Edit, run, and download a working browser timer.',
    layout: {
      shell: 'ide',
      title: 'Focus timer',
      summary: 'An editable, single-file timer with a sandboxed preview.',
      blocks: [{ type: 'code', title: 'Focus timer', spec: 'Build a 25-minute focus timer with start, pause, and reset.' }],
    },
    outputs: { code: focusTimerCode },
  },
  {
    id: 'field',
    category: 'Documents',
    description: 'Browse and export a short guide to better field notes.',
    layout: {
      shell: 'publisher',
      title: 'A field guide to observation',
      summary: 'A practical guide for turning everyday details into usable notes.',
      blocks: [
        { type: 'text', title: 'Start with a place', body: 'Choose a location you can return to easily. Spend ten minutes looking at the same small area. Record when you arrive, the weather, and one detail that surprised you.' },
        { type: 'text', title: 'Describe what you saw', body: 'Write down sensory details before interpreting them. “Three birds left the branch when the door closed” gives your future self more to work with than “the birds were nervous.”' },
        { type: 'text', title: 'Return with a question', body: 'Reread your first entry before going back. Look for something that changed and something that stayed the same. Add a question you can investigate on your next visit.' },
      ],
    },
  },
  {
    id: 'aurora',
    category: 'Vector studio',
    description: 'Remix a generated landscape poster and download it as SVG.',
    layout: {
      shell: 'gallery',
      title: 'Aurora over the fjord',
      summary: 'A vector landscape poster in cold night colors.',
      blocks: [
        { type: 'image', title: 'Aurora over the fjord', spec: 'A quiet fjord at night under a teal and violet aurora, layered mountain ridges, a pale moon, poster style.' },
        { type: 'chat', title: 'Art director', persona: 'You are an art director helping refine a vector landscape poster. Suggest composition, palette, and mood changes as concrete prompt edits.', placeholder: 'Ask for a palette or mood…', intro: 'Want it warmer, stormier, or more minimal? Tell me and I will suggest a prompt.' },
      ],
    },
    outputs: {
      art: {
        title: 'Aurora over the fjord', style: 'landscape', seed: 4127,
        palette: ['#070b1f', '#1a2c5b', '#3fb6a8', '#8f7bf0', '#e6f3ff'],
        elements: [
          { shape: 'circle', x: 78, y: 18, size: 7, color: 4, opacity: 0.9 },
          { shape: 'ring', x: 78, y: 18, size: 11, color: 4, opacity: 0.3 },
        ],
      },
    },
  },
  {
    id: 'drive',
    category: 'Music studio',
    description: 'Play, mute, and remix a synthwave loop.',
    layout: {
      shell: 'music',
      title: 'Night drive',
      summary: 'A synthwave loop with arpeggiated keys and a steady backbeat.',
      blocks: [
        { type: 'music', title: 'Night drive', spec: 'Synthwave night drive, minor key, 100 bpm, arpeggios, warm bass, backbeat.' },
        { type: 'chat', title: 'Producer', persona: 'You are a music producer helping shape a synthwave track. Give concrete advice on arrangement, sound design, and mixing.', placeholder: 'Ask about the mix…', intro: 'Ask me how to make this loop hit harder or feel dreamier.' },
      ],
    },
    outputs: {
      music: {
        title: 'Night drive', bpm: 100, key: 'A', scale: 'minor', progression: [1, 6, 3, 7],
        melody: [
          { degree: 5, beats: 1 }, { degree: 8, beats: 1 }, { degree: 7, beats: 0.5 }, { degree: 5, beats: 1.5 },
          { degree: 0, beats: 1 }, { degree: 3, beats: 1 }, { degree: 5, beats: 1 }, { degree: 4, beats: 1 },
          { degree: 3, beats: 2 }, { degree: 0, beats: 1 }, { degree: 5, beats: 0.5 }, { degree: 6, beats: 0.5 },
          { degree: 7, beats: 1 }, { degree: 8, beats: 1 }, { degree: 10, beats: 2 }, { degree: 9, beats: 1 },
          { degree: 8, beats: 1 }, { degree: 7, beats: 2 }, { degree: 0, beats: 2 },
        ],
        lead: 'square', texture: 'arpeggio', bass: 'octaves', groove: 'backbeat',
      },
    },
  },
]
