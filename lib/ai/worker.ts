import { WebWorkerMLCEngineHandler } from '@mlc-ai/web-llm'

// The model runs in this worker so token generation never blocks the UI thread or the WebGL scene.
const handler = new WebWorkerMLCEngineHandler()
self.onmessage = (event: MessageEvent) => handler.onmessage(event)
