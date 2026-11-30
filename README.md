# Pi IM

An installable, offline-capable **bot PWA for a durable Pi agent**. One persistent chat with Pi on your Mac: replies stream in, execution steps fold into one Alma-style line, plugins open as panels, and the run survives tab closes, crashes and restarts because every checkpoint is in SQLite before it is shown. Chinese and English are first-class.

Built with **BoardUI** free components (avatar, icon buttons, drawer, modal, switches, spinner, Agent Thinking, Composer Loader, theme toggle, tokens) and a React + Vite + Tailwind v4 client. The server is Express + `@earendil-works/pi-durable`; plugins are local folders, not a marketplace.

## Run

```bash
npm install
npm run build            # client to dist/, server to dist-server/
npm start                # http://127.0.0.1:8791
```

`npm start` prints the device token (also stored, mode 0600, at `data/token`) unless `IM_AUTH=none`. For development: `npm run dev` (Vite on :5173, API on :8791).

### Environment

| Variable | Default | Meaning |
|---|---|---|
| `IM_PORT` | `8791` | Listen port. |
| `IM_HOST` | `127.0.0.1` | Bind address; `0.0.0.0` in containers. |
| `IM_TOKEN` | generated | Fixed device token instead of `data/token`. |
| `IM_AUTH` | `token` | `none` disables the bearer check (pair with a tailnet-only proxy). |
| `MAGPIE_BASE_URL` | `http://127.0.0.1:3425/v1` | OpenAI-compatible gateway base URL. |
| `IM_MODEL` | `group/main` | Gateway model id. |
| `MAGPIE_API_KEY` | `local` | Gateway key if the gateway checks one. |
| `IM_DATA_DIR` | `./data` | SQLite, bot pointer, marks, token. |
| `IM_WORK_DIR` | `~/im-work` | Agent working root and uploaded files. |

Requires Node 22.19+ and a reachable OpenAI-compatible model endpoint. No cloud storage, no telemetry.

## Bot mode

One conversation, no chat list. **New task** calls a durable reset: the context starts fresh while the transcript keeps growing behind “New task” markers, listed in the rail. The agent replies in the language you write.

## Plugins

A plugin is a folder in `plugins/`: manifest, sandboxed HTML panel, and optional tools the bot can call (`plugin__<id>__<tool>`). The agent opens panels with `open_plugin`; layout is `sheet` or `page`. See `docs/PLUGIN.md` and `docs/plugin-contract.md`. Plugins load at boot.

**App plugins** are Docker containers from `apps/catalog.json` with a web UI. Install, start, stop, uninstall and logs live in the Apps sheet; the page opens full-screen. The container needs the mounted Docker socket; see `docs/APPS.md`.

## Internationalization

UI copy lives in `src/locales/{en,zh}.ts` through `src/lib/i18n.tsx`; `npm run check:i18n` enforces key/placeholder parity. Language is switchable in Settings and persisted; `<html lang>` follows.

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

Tailscale Serve gives the app a TLS origin scoped to your tailnet (Service Workers, camera, and `crypto.randomUUID` need HTTPS):

```bash
tailscale serve --bg --https=9444 http://127.0.0.1:8792
# https://<machine>.<tailnet>.ts.net:9444/
```

A dedicated HTTPS port maps to the container's published port, so the plain-HTTP URL stays available next to it.

Everything stays tailnet-only. For a tailnet-only box you can drop the token entirely with `IM_AUTH=none`; otherwise the bearer token still gates `/v1`. Plain `http://<tailnet-ip>:8791/` works too when the server is started with `IM_HOST=0.0.0.0`, but has no Service Worker.

## Deploy

Coolify on `npchy` builds `Dockerfile` from `main` and runs one unprivileged container with `/data` and `/workspace` volumes. Admin URL, app id, deploy key and the redeploy call live in `docs/deploy.md`.

The deployment answers on plain `http://<host>:8792` and, over HTTPS, at `https://npchy.tailbd35f2.ts.net:9444/` (`tailscale serve --bg --https=9444 http://127.0.0.1:8792`). Use the HTTPS URL for browser testing: on the plain-HTTP origin `crypto.randomUUID` is missing.

## API

All `/v1/*` routes need `Authorization: Bearer <token>`.

| Route | Purpose |
|---|---|
| `GET /v1/session`, `GET /v1/models` | Probe auth, model info. |
| `GET /v1/bot` | Bot status and run failure. |
| `GET /v1/bot/markers` | Task markers (resets with their first message). |
| `GET /v1/bot/messages?before&limit` | Paged transcript. |
| `POST /v1/bot/messages` | Send `{content, requestId, whenBusy}`. |
| `DELETE /v1/bot/messages/:submissionId` | Withdraw a queued message. |
| `POST /v1/bot/reset` | Start a new task (durable reset). |
| `POST /v1/bot/abort` | Stop the run. |
| `POST /v1/bot/files` | Raw upload (`x-filename`). |
| `GET /v1/bot/stream` | SSE: `hello`, `snapshot`, then `view` per commit. |
| `GET /v1/plugins`, `POST /v1/plugins/:id/call/:tool` | Plugin catalog and tool calls. |

The UI renders a normalized view; `pi.live` supplies streaming text, thinking and tool slots, `pi.inbox` the queued messages.

## Layout

```
server/        harness, bot conversation, plugins, normalizer, Express API
src/           React app (bot rail/chat, fold, plugin host, i18n, outbox, PWA)
plugins/       local plugins (manifest + panel + tools)
components/    BoardUI source installed by the CLI
styles/        BoardUI tokens and type scale
public/        manifest, service worker, icons, offline page
```

## Security & limits

- A caller gets the agent's shell and filesystem access in the work dir. Default bind is loopback; expose it through Tailscale Serve (tailnet-only) or your own TLS proxy. `IM_AUTH=none` trusts whatever can reach the port.
- Single-user, single-device design. Native Web Push is not wired; alerts need the app open. There is no per-chat model picker (the `set_chat_title` tool is the only agent-side app tool).
- SQLite is single-process; run one server per data directory.

## License

Apache-2.0, see [LICENSE](LICENSE).
