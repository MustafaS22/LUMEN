# LUMEN

**The AI app that adapts to what you need.**

Most AI apps give you one shape: a chat box. LUMEN changes shape to fit the task. Ask a question and it answers in conversation. Ask for something bigger and it becomes the right tool for the job: a game you can play, a lesson with a tutor, a budget planner, a music studio, or a poster you can edit. Then keep reshaping that tool in plain language.

The AI is a free, open-weight model that runs **entirely in your browser on your GPU**. There is no account, no API key, and no server, and your messages never leave your device.

**Try it live:** https://lumen.relay-mustafas22.workers.dev

![LUMEN start screen: "What do you need?" with a message box, six starting points, and the sidebar of chats](docs/screenshots/home.jpg)

## How it works

1. **Start with what you need.** Type anything, or pick a starting point: talk it through, build an app or game, learn a topic, plan and track, make music, or design artwork.
2. **LUMEN picks the shape.** Before each reply, a short call on the model decides whether your message needs a conversation or a tool. Greetings, questions, explanations, and advice get a chat answer. Requests to make, plan, track, or learn something get a workspace built for that request. You see each step as it is built.
3. **Reshape it.** Type a change in the bar at the bottom of any workspace, for example "add a high score" or "make the budget weekly", and LUMEN rebuilds it. **Back to chat** returns to the conversation that made it.

![A conversation in LUMEN with formatted replies, copy and regenerate actions, and a link to a built workspace](docs/screenshots/chat.jpg)

### Chats, workspaces, and settings

- **Chats** are kept in the sidebar, grouped by date. Search, rename, or delete them, with undo.
- **Workspaces** collects everything LUMEN has built for you, plus ready-made templates that open without a model download.
- **Settings** holds the AI model, the graphics level, keyboard shortcuts, and your data: export everything as JSON, or delete chats and workspaces.
- **Keyboard shortcuts:** ⌘⇧O new chat, ⌘B sidebar, ⌘, settings, Esc stop generating.

## What it builds

| Studio | What you get |
| --- | --- |
| Code studio | A single-file HTML app or game, written live into the editor and running in a sandboxed preview. Revise it in plain language, then download it. |
| Lessons and documents | A step-by-step guide with an outline, a tutor chat, and key takeaways or a short quiz. Sections are editable and export to Markdown. |
| Dashboard | Stats, charts, checklists, tables, and timelines, with an assistant beside them. |
| Vector studio | A layered SVG poster from a palette and composition the model chooses. Swap styles and colors, remix, and export SVG or PNG. |
| Music studio | The model writes a key, chord progression, melody, and groove. LUMEN arranges lead, chords, bass, and drums and plays them with Web Audio. Change tempo, key, and scale while it plays. |

**Five templates work without downloading a model**, including a playable synthwave loop and a vector poster. Your chats, workspaces, edits, and generated code, art, and music are kept in this browser.

![A code studio workspace with the editor and a running focus timer](docs/screenshots/code-studio.jpg)

![The Workspaces page with built workspaces and templates](docs/screenshots/workspaces.jpg)

![A dashboard workspace on liquid glass panes](docs/screenshots/dashboard.jpg)

## Graphics

Choose a graphics level in **Settings → General**. LUMEN remembers your choice. Without a saved choice, it starts in Optimized on devices with 4 or fewer CPU cores or 4 GB of memory or less.

| | Fancy | Optimized |
| --- | --- | --- |
| Frame rate | Display rate; 24 fps while the model works | 30 fps; 15 fps while the model works |
| Resolution | Up to 1.25× pixel density | 1× pixel density |
| Glass orb | 6 refraction samples at 512 px, finely detailed mesh | 3 samples at 256 px, lighter mesh |
| Aurora | 5 noise layers | 3 noise layers |
| Edge smoothing | 4× multisampling | Off |

The orb and droplets move the same way in both modes. Only the rendering is lighter. **Off** replaces the 3D scene with a still background, for battery and older devices.

## The on-device model

LUMEN uses [WebLLM](https://github.com/mlc-ai/web-llm) to run quantized [Qwen](https://huggingface.co/Qwen) models in a Web Worker with WebGPU. Choose a model in **Settings → AI model**, or click the model status at the bottom of the sidebar:

| Model | Size | Best for |
| --- | --- | --- |
| Swift · Qwen2.5 1.5B | ≈1 GB | Fast chat and simple workspaces |
| Balanced · Qwen2.5 3B (default) | ≈1.8 GB | Layouts, code, and music |
| Deep · Qwen3 4B | ≈2.3 GB | Best quality on capable GPUs |

Your first message downloads the model once from Hugging Face. After that the browser cache serves it, and LUMEN starts the model automatically when you return. You can remove a download from the same page. You need a browser with WebGPU: a recent Chrome, Edge, or Safari.

Structured output is reliable on small models because generation is **grammar-constrained**. Layouts, music, and artwork are decoded against JSON schemas derived from the app's Zod types, so the model cannot return malformed JSON.

## Technology

- **Next.js App Router** builds a fully client-side static site. There are no API routes.
- **WebLLM + WebGPU** run the model in a Web Worker, so the interface stays smooth. One request runs at a time through a small queue.
- **Zod** defines every structure the model produces and validates data restored from storage.
- **Three.js / React Three Fiber** render a fluid aurora, a liquid glass orb with a transmission material, and floating droplets.
- **Liquid glass panes in WebGL**: the 3D scene renders into a texture, and one fullscreen pass draws it with a glass slab under every pane. Pane positions, including the sidebar, are read from the page each frame. Each slab bends and splits the real scene at its edges, frosts it, and adds rim light, tint, and a soft shadow. Panes use no CSS backdrop blur. Without WebGL they fall back to frosted CSS glass.
- Generated apps run in an `allow-scripts` sandbox with a CSP that blocks all network access. Downloaded HTML runs under whatever environment opens it, so review it before hosting it.

## Run locally

Use Node.js 22 or newer and pnpm 11.

```sh
git clone https://github.com/MustafaS22/LUMEN.git
cd LUMEN
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000).

## Deploy

`pnpm build` writes a static site to `out/`, which any static host can serve. LUMEN is deployed to Cloudflare Workers static assets with the settings in `wrangler.jsonc`:

```sh
pnpm build
npx wrangler deploy
```

## Development

```sh
pnpm typecheck
pnpm build
```

GitHub Actions runs both on pushes to `main` and on pull requests.
