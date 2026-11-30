# Deployment

Pi IM runs behind Coolify on a tailnet-only host. Coolify builds the `Dockerfile` from `main` and runs one unprivileged container with `/data` and `/workspace` volumes, the mounted Docker socket (app plugins), and `IM_AUTH=none` behind a tailnet-only proxy.

The concrete host values are in `docs/deploy.local.md` (gitignored).

## Coolify

- Dashboard and API are tailnet-only.
- API token needs the root ability; rotate under Keys & Tokens.
- Deploy key: read-only GitHub deploy key named `coolify deploy`.
- App URL: `http://<host>:<published port>`; `/healthz` returns `{"ok":true}`.
- Container port is `8791`.
- Volumes: `<app>-data` → `/data`, `<app>-workspace` → `/workspace`.
- Environment: `IM_AUTH=none`, `IM_DATA_DIR=/data`, `IM_WORK_DIR=/workspace`, `IM_HOST=0.0.0.0`, `IM_APP_PORT_BASE=9100`, `MAGPIE_BASE_URL=http://host.docker.internal:3425/v1`.
- Custom run options: `--add-host=host.docker.internal:host-gateway --mount type=bind,source=/var/run/docker.sock,target=/var/run/docker.sock --group-add <docker gid>`.
- The Coolify proxy stays `NONE`; reach the app through the published port.
- Health check: `GET /healthz` on `8791`, every 30 s.
- HTTPS: `tailscale serve --bg --https=9444 http://127.0.0.1:8792` exposes the published port as `https://<host>.<tailnet>.ts.net:9444/` (tailnet only). Browsers need that origin: `crypto.randomUUID` and Service Workers are secure-context only.

## Redeploy

Pushing to `main` triggers the GitHub `deploy` workflow, which POSTs to the Coolify webhook (`COOLIFY_WEBHOOK` repository secret). Manual fallback:

```bash
curl -sS -X POST http://127.0.0.1:8000/api/v1/deploy \
  -H "Authorization: Bearer $COOLIFY_API_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"uuid":"<application uuid>"}'
```

Poll `GET /api/v1/deployments/<deployment_uuid>` until `finished` or `failed`.

## App plugins

App plugins publish host ports `9100+`. The container needs the Docker socket and the host socket group (`stat -c %g /var/run/docker.sock`). Open the app over plain HTTP: HTTPS pages cannot frame `http://host:port` without mixed-content relaxation.
