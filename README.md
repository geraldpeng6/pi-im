# Pi IM

An installable, offline-capable **messenger PWA for a durable Pi agent**. Each chat is a [Pi Durable](https://earendil.com/posts/pi-durable/) conversation on your Mac: replies stream in, tool calls appear as collapsible cards, and the run survives tab closes, crashes and restarts because every checkpoint is in SQLite before it is shown.

Built with **BoardUI** free components (avatar, counter, icon buttons, drawer, modal, search, switches, spinner, Agent Thinking, Composer Loader, theme toggle, tokens) and a React + Vite + Tailwind v4 client. The server is Express + `@earendil-works/pi-durable`.

## Run

```bash
npm install
npm run build            # client to dist/, server to dist-server/
npm start                # http://127.0.0.1:8791
```

`npm start` prints the device token (also stored, mode 0600, at `data/token`). Paste it into the login screen once; it stays in localStorage. For development: `npm run dev` (Vite on :5173, API on :8791).

### Environment

| Variable | Default | Meaning |
|---|---|---|
| `IM_PORT` | `8791` | Listen port (loopback only). |
| `IM_TOKEN` | generated | Fixed device token instead of `data/token`. |
| `IM_AUTH` | `token` | `none` disables the bearer check (pair with a tailnet-only proxy). |
| `MAGPIE_BASE_URL` | `http://127.0.0.1:3425/v1` | OpenAI-compatible gateway base URL. |
| `IM_MODEL` | `group/main` | Gateway model id. |
| `MAGPIE_API_KEY` | `local` | Gateway key if the gateway checks one. |
| `IM_DATA_DIR` | `./data` | SQLite, thread index, token. |
| `IM_WORK_DIR` | `~/im-work` | Agent working root and uploaded files. |

Requires Node 22.19+ and a reachable OpenAI-compatible model endpoint. No cloud storage, no telemetry.

## What is durable here

- Messages are `POST`ed with a client-generated `requestId`; Pi Durable admits each exactly once, so offline retries and Service Worker sync cannot duplicate a send.
- The composer queues into IndexedDB while offline; the page (or the SW's Background Sync, where supported) flushes on reconnect.
- The transcript, queued inbox, tool output and run checkpoints live in `data/pi.sqlite`. Kill the server mid-`bash` and restart: the tool comes back as interrupted (or reruns when replay-safe), the agent continues from its checkpoint, and the open stream reconnects with a fresh snapshot.
- A disconnect never stops work. The client is a thin viewer.

## PWA

- `manifest.webmanifest`, maskable icons, standalone display, shortcuts.
- A service worker caches the shell and serves the last list snapshot offline; navigations fall back to `/offline.html`.
- Local reply notifications (Notification API) while the app is open; sound is synthesized with Web Audio.
- Install via the in-app prompt (Chromium) or Share → Add to Home Screen (iOS). Theme follows `prefers-color-scheme` until you pick one in Settings.

## Remote access (Tailscale)

Tailscale Serve gives the app a TLS origin scoped to your tailnet (Service Workers and install need HTTPS):

```bash
tailscale serve --bg 8791
# https://<machine>.<tailnet>.ts.net/
```

Everything stays tailnet-only. For a tailnet-only box you can drop the token entirely with `IM_AUTH=none`; otherwise the bearer token still gates `/v1`. Plain `http://<tailnet-ip>:8791/` works too when the server is started with `IM_HOST=0.0.0.0`, but has no Service Worker.

## API

All `/v1/*` routes need `Authorization: Bearer <token>`.

| Route | Purpose |
|---|---|
| `GET /v1/session`, `GET /v1/models` | Probe auth, model info. |
| `GET/POST /v1/threads` | List / create chats. |
| `PATCH/DELETE /v1/threads/:id` | Rename, pin, delete. |
| `GET .../messages?before&limit` | Paged transcript. |
| `POST .../messages` | Send `{content, requestId, whenBusy}`. |
| `DELETE .../messages/:submissionId` | Withdraw a queued message. |
| `POST .../abort` | Stop the run. |
| `POST .../files` | Raw upload (`x-filename`), returns a work-relative path. |
| `GET .../stream` | SSE: `hello`, `snapshot`, then `view` per commit. |

The UI renders a normalized view; `pi.live` supplies streaming text, thinking and tool slots, `pi.inbox` the queued messages.

## Layout

```
server/        harness singleton, provider, catalog, normalizer, Express API
src/           React app (screens, bubbles, composer, outbox, PWA wiring)
components/    BoardUI source installed by the CLI
styles/        BoardUI tokens and type scale
public/        manifest, service worker, icons, offline page
```

## Security & limits

- A caller gets the agent's shell and filesystem access in the work dir. Default bind is loopback; expose it through Tailscale Serve (tailnet-only) or your own TLS proxy. `IM_AUTH=none` trusts whatever can reach the port.
- Single-user, single-device design. Native Web Push is not wired; alerts need the app open. There is no per-chat model picker (the `set_chat_title` tool is the only agent-side app tool).
- SQLite is single-process; run one server per data directory.
