# SeeFood — Not Hotdog

**[Live Demo — https://nohe427.github.io/NotHotdog/](https://nohe427.github.io/NotHotdog/)**

A mobile-first camera and photo classifier inspired by Silicon Valley's **SeeFood**, powered by **Gemini Decision 2** (`gemini-decision-2`) via the `/v1beta/decisions` endpoint.

---

## Using the Hosted Demo (No API Key Shipped)

The [live GitHub Pages app](https://nohe427.github.io/NotHotdog/) ships with **zero embedded API keys**. You can use it in two ways:

1. **Bring Your Own Gemini API Key (Live Classification)**
   - Grab a free-tier API key from [Google AI Studio](https://aistudio.google.com/apikey) (`gemini-decision-2` includes a generous free prototyping tier).
   - Open **Settings** (gear icon) in the app and paste your key.
   - Your key stays solely in your browser's `localStorage` and photos are sent directly over HTTPS/CORS to `https://generativelanguage.googleapis.com/v1beta/decisions` with the `x-goog-api-key` header. Use **Clear** in Settings at any time to remove it.
2. **Offline Demo Mode**
   - Tap **Try Demo Mode** when prompted (or toggle **Demo Mode** in Settings) to explore the full SeeFood experience and Decision 2 telemetry locally with no API key required.

---

## Features

- **Camera & Photo Upload**: Live rear/front WebRTC camera viewfinder (`getUserMedia` over HTTPS) with camera flip, native mobile camera fallback (`capture="environment"`), file picker upload, drag-and-drop, clipboard paste (`Ctrl+V` / `Cmd+V`), and 3 bundled sample photos (`Hotdog`, `Pizza`, `Dachshund`).
- **Iconic Silicon Valley Verdict Overlay**:
  - **Hotdog!** — Top-anchored green banner with protruding white-ringed checkmark circle and synthesized ascending chime.
  - **Not hotdog!** — Bottom-anchored crimson banner with protruding white-ringed `✕` circle and descending buzzer.
- **Gemini Decision 2 Telemetry Drawer**: Tap the compact result pill to inspect all three Decision 2 primitives (`noul`, `choice`, `score`), calibrated probabilities against your configurable threshold slider, input token usage, latency, and **0 output tokens**.
- **Session Scan History & Controls**: Review your recent scans in the History drawer, switch Decision 2 image resolution (`low` / `medium` / `high`), tune the classification threshold (`10%`–`90%`), and mute/unmute Web Audio effects.

---

## Why Gemini Decision 2?

Instead of prompting a generative model to output free-form JSON text token by token, SeeFood evaluates four calibrated decision questions against the shared image in **one parallel forward pass with 0 output tokens**:

1. `is_hotdog` (`noul`) — Calibrated binary probability `P(true)` across `[0, 1]` and confidence
2. `is_food` (`noul`) — Distinguishes edible food from non-food lookalikes (like pet dachshunds)
3. `subject_category` (`choice`) — Normalized probability distribution across `hotdog`, `pizza`, `burger_or_sandwich`, `other_food`, `pet_dog`, and `not_food`
4. `hotdog_classic_score` (`score`) — Expected rubric score from `0` to `3` (from not-a-hotdog up to a classic American hot dog in a bun) with spread-aware confidence

---

## Local Full-Stack Development

You can also run SeeFood locally with its optional Express 5 backend proxy (`server/`) if you prefer keeping a server-side `GEMINI_API_KEY`.

### 1. Install dependencies

```bash
npm install
```

### 2. Configure environment (optional server key)

Create a `.env` file from `.env.example`:

```bash
cp .env.example .env
```

Add your Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey):

```env
GEMINI_API_KEY=your_gemini_api_key_here
PORT=3001
```

You can also leave `.env` blank and paste a key in the in-app **Settings** drawer (forwarded via `X-Gemini-Api-Key`), or enable **Demo Mode**.

### 3. Scripts

- `npm run dev` — Starts both the Express API server (`http://127.0.0.1:3001` via `tsx watch`) and Vite frontend (`http://localhost:5173` with `/api` proxy).
- `npm run dev:server` — Runs only the Express backend in watch mode.
- `npm run dev:client` — Runs only the Vite development server.
- `npm run build` — Builds the Vite client (`dist/`) and compiles the NodeNext ESM server (`dist-server/`).
- `npm start` — Starts the compiled production Express server (`node dist-server/server/index.js`), serving both `/api/*` and `dist/`.
- `npm test` — Runs the Vitest suite (server Node tests and frontend jsdom tests).
- `npm run typecheck` — Typechecks both frontend (`tsconfig.json`) and server (`tsconfig.server.json`).

### 4. Static GitHub Pages Build & Auto-Deploy

Pushes to `main` automatically run typecheck, tests, build the static bundle, and deploy to GitHub Pages via [`.github/workflows/deploy-pages.yml`](.github/workflows/deploy-pages.yml):

```bash
VITE_BASE_PATH=/NotHotdog/ VITE_STATIC_MODE=true npx vite build
```

---

## Server API Endpoints (Optional Backend Mode)

- `GET /api/health` — Returns `{ ok, model: "gemini-decision-2", hasServerApiKey }`.
- `POST /api/classify` — Accepts `{ imageBase64, mimeType, resolution?, threshold? }` (supports optional `X-Gemini-Api-Key` header) and returns calibrated `ClassifyResponse` telemetry.
