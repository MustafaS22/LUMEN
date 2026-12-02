# LUMEN

**An AI helper that builds its own interface when you need one.**

LUMEN starts as a plain chatbot. Say hi, ask a question, or get advice and it simply replies. When you ask it to make something — a game, an app, a lesson, a song, a poster, a tracker — it builds a working workspace for it: a playable game, a guided lesson with a tutor, a dashboard, a vector poster, or a multitrack song. A small router call on the model decides which mode each message needs. The AI is a free, open-weight model that runs **entirely in your browser on your GPU**. There is no account, no API key, and no server. Prompts never leave your device.

**Live:** https://lumen.relay-mustafas22.workers.dev

![LUMEN home screen with the liquid glass orb, aurora light, and prompt composer](docs/screenshots/home.jpg)

## Run locally

Use Node.js 22 or newer and pnpm 11.

```sh
git clone https://github.com/MustafaS22/LUMEN.git
cd LUMEN
pnpm install --frozen-lockfile
pnpm dev
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000) in a browser with WebGPU: recent Chrome, Edge, or Safari.

## Deploy

LUMEN has no server code. `pnpm build` writes a static site to `out/`, which any static host can serve. It is deployed to Cloudflare Workers static assets with the settings in `wrangler.jsonc`:

```sh
pnpm build
npx wrangler deploy
```

## The on-device model

LUMEN uses [WebLLM](https://github.com/mlc-ai/web-llm) to run quantized [Qwen](https://huggingface.co/Qwen) models in a Web Worker with WebGPU. Pick a model from **On-device AI** in the top bar:

| Model | Size | Best for |
| --- | --- | --- |
| Swift · Qwen2.5 1.5B | ≈1 GB | Fast chat and simple workspaces |
| Balanced · Qwen2.5 3B (default) | ≈1.8 GB | Layouts, code, and music |
| Deep · Qwen3 4B | ≈2.3 GB | Best quality on capable GPUs |

The first build downloads the weights once from Hugging Face. After that the browser cache serves them, and LUMEN starts the model automatically when you return. You can remove a download from the same panel.

Structured output is reliable on small models because generation is **grammar-constrained**: layouts, music, and artwork are decoded against JSON schemas derived from the app's Zod types, so the model cannot return malformed JSON.

## What it builds

| Studio | What you get |
| --- | --- |
| Dashboard | Stats, charts, checklists, tables, and timelines, with an assistant beside them. |
| Code studio | A single-file HTML app written live into the editor, running in a sandboxed preview. Revise it in plain language and download it. |
| Documents | Editable sections with an outline and Markdown export. |
| Conversation | A specialist assistant set up for your exact question. |
| Vector studio | A layered SVG poster from a model-chosen palette and composition. Swap styles and colors, remix, and export SVG or PNG. |
| Music studio | The model writes a key, progression, melody, and groove; LUMEN arranges lead, chords, bass, and drums and plays them with Web Audio. Change tempo, key, and scale live. |

Ask for a change in the dock at the bottom of any workspace to rebuild it. **Five examples work without downloading a model**, including a playable synthwave loop and a vector poster. Recent workspaces, edits, and generated code, art, and music are kept in this browser.

![A dashboard workspace in LUMEN](docs/screenshots/dashboard.jpg)

## How it works

- **Next.js App Router** serves a fully client-side app. There are no API routes.
- **WebLLM + WebGPU** run the model in a Web Worker so the interface and the 3D scene stay smooth. One request runs at a time through a small queue.
- **Zod** defines every structure the model produces and validates layouts restored from storage.
- **Three.js / React Three Fiber** render a fluid aurora, a liquid glass orb with a transmission material, and floating droplets. The scene drops to 24 fps while the model is generating to leave the GPU to inference.
- **Liquid glass panes in WebGL**: the scene renders into a texture, and one fullscreen pass draws it with a glass slab under every pane. Pane positions are read from the page each frame. Each slab bends and splits the real scene at its edges, frosts it, and adds rim light, tint, and a soft shadow. Panes use no CSS backdrop blur. Without WebGL they fall back to frosted CSS glass.
- Generated apps run in an `allow-scripts` sandbox with a CSP that blocks all network access. Downloaded HTML runs under whatever environment opens it, so review it before hosting it.

## Development

```sh
pnpm typecheck
pnpm build
```

GitHub Actions runs both on pushes to `main` and on pull requests.
