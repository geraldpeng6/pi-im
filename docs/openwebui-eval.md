# Open WebUI evaluation instance

Runs next to Pi IM on npchy for a side-by-side comparison. Same host, same magpie gateway,
separate container, volume and port. No code integration with Pi IM yet.

## Instance

| | |
|---|---|
| Coolify app | `ujgx7froeib9i4ekwoyypkae` |
| Project / env | `jfmdln0ocxxdb6sx0sgnmvia` / `qbu3eiynndzavrrrohslydue` |
| Image | `ghcr.io/open-webui/open-webui:main` (floating) |
| Port | `127.0.0.1:8793` on the host, container `8080` |
| Volume | `open-webui-data` -> `/app/backend/data` |
| URL | `https://npchy.tailbd35f2.ts.net:8444/` (tailnet only, `tailscale serve --https=8444`) |
| Health | `GET /health`, Coolify healthcheck on the same path |

Runtime env: `OPENAI_API_BASE_URL=http://172.17.0.1:3425/v1`, `OPENAI_API_KEY` (lan caller key),
`ENABLE_OPENAI_API=true`, `WEBUI_AUTH=false`, `ENABLE_SIGNUP=false`, `DEFAULT_MODELS=pi`,
`OFFLINE_MODE=true`, `WEBUI_URL=https://npchy.tailbd35f2.ts.net:8444`.

`WEBUI_AUTH=false` means everyone on the tailnet is the admin. Acceptable while the app is
tailnet-only; turn on auth before exposing it.

The seed default model is a preset named Pi (`id=pi`, base `group/main`) with the builtin agent
tools, subagents and the example workspace tools attached.

## What was verified (2026-11-29, zh-CN UI)

Working:

- Native/agentic loop: `system_info` (Python workspace tool) is called and the real hostname and
  kernel are returned; builtin time/calculation tools and subagents also run.
- Subagent delegation shows as a collapsible `Sub-agent finished - <task> 2.1s` block.
- Tool calls collapse to one line with a chevron and expand on click, matching the Alma fold.
- Artifacts: an HTML code block opens a live sandboxed preview in a split panel with an editor.
- Notes, Skills, Tools are first-class workspace apps; the model can create tools, skills and notes.
- Full zh-CN UI and many other locales.
- Chat streaming, reload after server restart keeps the partial answer and reconnects.

Gaps against the Pi IM target:

- No bot mode. Every new task is a new chat; there is no single durable conversation.
- No plugin folder/page contract. Workspace tools are Python only; a "page" is a model-written
  artifact, not a plugin-owned panel with its own layout and postMessage bridge.
- No durable resume: restarting the container truncates the answer and it does not continue
  from the checkpoint.
- No offline shell: `manifest.json` exists, no service worker; an offline reload is a browser error.
- File previews in chat failed (`Failed to show file`) without a terminal machine; the model fell
  back to printing the HTML.

## Upgrade / rollback

Redeploy pulls the current `:main`. To pin, set `docker_registry_image_tag` to a digest tag or the
`main@sha256` digest and redeploy. Rollback is a redeploy of the previous digest; the data volume is
independent of the image.

```sh
T=$(cat docs/.coolify-token)   # or the value in deploy.md
curl -s -X POST -H "Authorization: Bearer $T" -H 'content-type: application/json' \
  -d '{"uuid":"ujgx7froeib9i4ekwoyypkae"}' http://127.0.0.1:8080/api/v1/deploy
```
