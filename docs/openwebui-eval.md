# Open WebUI evaluation instance

Runs next to Pi IM on npchy for a side-by-side comparison. Same host, same magpie gateway,
separate container, volume and port. No code integration with Pi IM yet.

## Instance

| | |
|---|---|
| Coolify app | `ujgx7froeib9i4ekwoyypkae` |
| Project / env | `jfmdln0ocxxdb6sx0sgnmvia` / `qbu3eiynndzavrrrohslydue` |
| Image | `ghcr.io/open-webui/open-webui:main` (floating) |
| Port | `0.0.0.0:8793` on the host, container `8080` |
| Volume | `open-webui-data` -> `/app/backend/data` |
| URL | `http://192.168.0.69:8793/` (LAN, fastest) / `http://100.83.35.101:8446/` (tailnet HTTP) / `https://npchy.tailbd35f2.ts.net:8444/` (tailnet HTTPS, slower) |
| Health | `GET /health`, Coolify healthcheck on the same path |
| Sandbox | `open-terminal` app `37dvleqftvxgkijiej6iov3n`, `ghcr.io/open-webui/open-terminal:latest`, `127.0.0.1:8794`, volume `open-terminal-home` -> `/home/user` |

Runtime env: `OPENAI_API_BASE_URL=http://172.17.0.1:3425/v1`, `OPENAI_API_KEY` (lan caller key),
`ENABLE_OPENAI_API=true`, `WEBUI_AUTH=false`, `ENABLE_SIGNUP=false`, `OFFLINE_MODE=true`,
`WEBUI_URL=https://npchy.tailbd35f2.ts.net:8444`.

The default model is the Pi preset (`id=pi`, base `group/main`), selected in
Admin -> Models -> Model Defaults. `DEFAULT_MODELS` alone does not override the stored
`ui.default_models` key.

Open Terminal is attached as a remote machine (`Sandbox`) at `http://192.168.0.69:8794`, bearer
auth with `OPEN_TERMINAL_API_KEY` from the app env. The LAN IP is used because the browser on the
Mac cannot route `172.17.0.1` and MagicDNS resolution for `*.ts.net` fails on this Mac; the LAN IP
works from both the browser and the OWUI container.

The **local** machine type does not work with this image: its `start.sh` uses `ps`, absent from the
image, so the install stalls on "Checking that it responds". Use a remote Open Terminal container.

Firewall: containers reach host-published ports only through `docker0`/`br-+` rules:
`ufw allow in on docker0 to any port 8793 proto tcp` and the same on `br-+` (8794 likewise).

`WEBUI_AUTH=false` means everyone on the tailnet is the admin. Acceptable while the app is
tailnet-only; turn on auth before exposing it.

The seed default model is a preset named Pi (`id=pi`, base `group/main`) with the builtin agent
tools, subagents and the example workspace tools attached.

## What was verified (2026-11-29, zh-CN UI)

Working:

- Native/agentic loop with the Sandbox terminal: `pwd`, `whoami`, `hostname`, `uname -r` run in
  the Open Terminal container and the raw output returns in a fold with an exit code.
- Workspace tool `system_info` runs and returns the OWUI container hostname/kernel.
- Subagent delegation shows as a collapsible `Sub-agent finished - <task> 2.1s` block.
- Tool calls collapse to one line with a chevron and expand on click, matching the Alma fold.
- Artifacts: an HTML code block opens a live sandboxed preview in a split panel with an editor.
- Notes, Skills, Tools are first-class workspace apps; the model can create tools, skills and notes.
- Full zh-CN UI and many other locales (built-in, all UI keys translated).
- Chat streaming, reload after server restart keeps the partial answer and reconnects.

Gaps against the Pi IM target:

- No bot mode. Every new task is a new chat; there is no single durable conversation.
- No plugin folder/page contract. Workspace tools are Python only; a "page" is a model-written
  artifact, not a plugin-owned panel with its own layout and postMessage bridge.
- No durable resume: restarting the container truncates the answer and it does not continue from
  the checkpoint.
- No offline shell: `manifest.json` exists, no service worker; an offline reload is a browser error.
- File previews failed before the terminal existed (`Failed to show file`); Open Terminal adds a
  Files tab but there is still no plugin-owned panel.

Security: `WEBUI_AUTH=false` plus a LAN URL means anyone on the LAN or tailnet is admin, and the
terminal acts as `user` in `/home/user`. Put auth in front before wider exposure.

## Performance notes

Measured 2026-11-29 from the Mac: OWUI answers the shell in ~5 ms over LAN and ~13 ms over
`tailscale serve --http=8446`. The hostname URL over HTTPS costs ~210 ms **per request**: MagicDNS
returns the public Funnel IPv6 addresses first and the browser waits for that attempt before
falling back to the direct `100.83.35.101` path. OWUI issues ~15 API calls per view, so that
fallback dominates the perceived lag; the server itself is idle (load 4 on 32 cores).

Mitigations applied server-side (env): `ENABLE_OLLAMA_API=false` (the image has no Ollama, it
failed a probe on every load), `ENABLE_FOLLOW_UP_GENERATION=false`, `ENABLE_TAGS_GENERATION=false`,
`ENABLE_TITLE_GENERATION=false`, `ENABLE_COMMUNITY_SHARING=false`, `ENABLE_AUTOCOMPLETE_GENERATION=false`,
`ENABLE_BASE_MODELS_CACHE=true`. The UI now makes fewer background model calls, but the transport
RTT still dominates over Funnel.

Per-device fix: map the hostname to the tailnet address in `/etc/hosts`, preferring the v4-mapped
form so no AAAA fallback happens:

```
::ffff:100.83.35.101 npchy.tailbd35f2.ts.net
```

Note the browser must be told the Host (name), not use the bare IP, because `tailscale serve` HTTP
fronts match on hostname; `https://100.83.35.101:8444` also fails certificate validation (no IP SAN).

## Upgrade / rollback

Redeploy pulls the current `:main`. To pin, set `docker_registry_image_tag` to a digest tag or the
`main@sha256` digest and redeploy. Rollback is a redeploy of the previous digest; the data volume is
independent of the image.

```sh
T=$(cat docs/.coolify-token)   # or the value in deploy.md
curl -s -X POST -H "Authorization: Bearer $T" -H 'content-type: application/json' \
  -d '{"uuid":"ujgx7froeib9i4ekwoyypkae"}' http://127.0.0.1:8080/api/v1/deploy
```
