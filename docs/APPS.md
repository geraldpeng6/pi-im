# App plugins

App plugins are Docker containers with a web UI, listed in `apps/catalog.json` and opened full-page in the existing plugin host. They are unrelated to folder plugins (`plugins/<id>/`), which stay the same.

V1 is explicit and local: one container per catalog entry, a fixed image, one published host port from a reserved range, no compose, no user-supplied images. The Docker socket is mounted into the app container. Only enable it on a trusted, tailnet-only deployment.

## Catalog

`apps/catalog.json`:

```json
{
  "apps": [
    {
      "id": "open-webui",
      "name": { "en": "Open WebUI", "zh": "Open WebUI" },
      "description": { "en": "Chat with local and hosted models.", "zh": "和本地或托管模型对话。" },
      "image": "ghcr.io/open-webui/open-webui:main",
      "containerPort": 8080,
      "env": { "WEBUI_AUTH": "false" },
      "volume": "/app/backend/data",
      "resource": { "memoryMb": 2048 }
    }
  ]
}
```

- `id` must match `^[a-z][a-z0-9-]{1,32}$`.
- `containerPort` is the port the image listens on. The host port is allocated from `IM_APP_PORT_BASE` (default `9100`), skipping occupied ports.
- `env` is optional and string-only. `volume` is optional; when set, a named volume `pi-app-<id>` is mounted there.
- `resource.memoryMb` is optional and becomes a hard memory limit.

## Runtime

- Container name `pi-app-<id>`, label `pi.app=<id>`, restart policy `unless-stopped`.
- Managed state lives in `data/apps.json`: id, host port, container id, status, installedAt.
- Installed containers restart with the app; boot reconciles state against Docker and marks missing containers `failed`.
- URL is `http://<browser hostname>:<hostPort>`; the client builds it, the server only returns the port.
- App frames are plain iframes (no bridge, no cookies of the main origin). Use `layout: "page"`.

## API

All routes require the existing bearer token when auth is enabled.

| Route | Body | Result |
|---|---|---|
| `GET /v1/apps` | — | `{ apps: CatalogEntry[], failures: [] }`; each entry carries `installed?: { status, port, url }` |
| `POST /v1/apps/:id/install` | — | `{ ok: true, app: InstalledApp }`; pulls then starts, 409 if installed |
| `POST /v1/apps/:id/start` | — | `{ ok: true, app }` |
| `POST /v1/apps/:id/stop` | — | `{ ok: true, app }` |
| `DELETE /v1/apps/:id?data=1` | — | `{ ok: true }`; `data=1` also removes the volume |
| `GET /v1/apps/:id/logs?tail=200` | — | `{ ok: true, logs }`, tail capped at 2000 lines |
| `GET /v1/apps/:id/status` | — | `{ ok: true, app }` |

`InstalledApp`: `{ id, status: "installing" | "running" | "stopped" | "failed", port, error? }`.

Errors use the existing shape `{ ok: false, error: { code, message } }` with `not_found`, `installed`, `docker`, `pull`, `timeout`.

## Limits

- Install timeout 180 s (pull included); logs tail from `docker logs`.
- No port publishing on the main app origin; no reverse proxy in v1.
- HTTPS caveat: if the main app is loaded over HTTPS, `http://host:port` frames are blocked as mixed content. Load the app over HTTP, or terminate both behind the same proxy later.
