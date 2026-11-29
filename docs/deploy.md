# Deployment

Pi IM runs in bot mode behind Coolify on `npchy`. Coolify builds `Dockerfile` from the
`feat/ops` branch of this repository and runs the container as an unprivileged user with
two volumes (`/data`, `/workspace`) and the tailnet-only auth mode (`IM_AUTH=none`).

Nothing outside the app container is written by the deploy; the model gateway is reached at
`http://host.docker.internal:3425/v1` (the host's magpie).

## Coolify

| Item | Value |
|---|---|
| Dashboard | <https://npchy.tailbd35f2.ts.net:8445> (tailnet, `tailscale serve --https=8445 8000`) / <http://192.168.0.69:8000> (LAN) / `http://127.0.0.1:18000` (host tunnel) |
| Admin login | `ops@pi.im` / `coolify123` |
| API base | `http://127.0.0.1:8000/api/v1` |
| API token | `1|XGpblDXnSAf2ORpjkXNaaAjXlHmBbPFKs72OiYjn99dd82e8` (root, team-wide, expires in 1 year) |
| Project | `jfmdln0ocxxdb6sx0sgnmvia` (`pi-im`) |
| Environment | `production` |
| Application | `lrk68bpgmn5bdb0ueaqaawp8` (`pi-im`) |
| Server | `to41zk4gsqownnk2nmw0n7ub` (`localhost`) |
| Deploy key | `jfhr6ysgwi4nzcnjsz5z0w2n` → GitHub deploy key `coolify pi-im deploy` (read-only) |

The API token has the `root` ability, so it can also create projects and change settings.
Rotate it under **Keys & Tokens → API Tokens** in the dashboard; `GET /api/v1/version`
answers `200` while a token is valid.

Instance-level API access is switched on (`is_api_enabled`); the Coolify UI is reachable on
the tailnet only.

## App

- URL: <http://npchy.tailbd35f2.ts.net:8792> (`/healthz` returns `{"ok":true}`)
- Container listens on `8791`; Compose/Coolify publishes host port `8792` (`ports_mappings`).
- Volumes: `lrk68bpgmn5bdb0ueaqaawp8-data` → `/data` (SQLite, thread index, token),
  `lrk68bpgmn5bdb0ueaqaawp8-workspace` → `/workspace` (agent work root and uploads).
- Environment: `IM_AUTH=none`, `IM_DATA_DIR=/data`, `IM_WORK_DIR=/workspace`,
  `IM_HOST=0.0.0.0`, `MAGPIE_BASE_URL=http://host.docker.internal:3425/v1`.
- `--add-host=host.docker.internal:host-gateway` is set as a custom docker run option.
- Health check: `GET /healthz` on port `8791`, every 30 s.

Coolify's own proxy (Traefik) is set to `NONE` on this server because Caddy already owns
`:80` for other services. The app is therefore reached straight through its published port,
not through the proxy. Re-enabling the proxy later requires 80/443 to be free.

## Redeploy

Pushing to `feat/ops` is the normal path (Coolify auto-deploy is enabled; its webhook URL and
secret are under **Application → Webhooks** in the dashboard).
Without a webhook, deploy on demand:

```bash
curl -sS -X POST http://127.0.0.1:8000/api/v1/deploy \
  -H "Authorization: Bearer 1|XGpblDXnSAf2ORpjkXNaaAjXlHmBbPFKs72OiYjn99dd82e8" \
  -H "Content-Type: application/json" \
  -d '{"uuid":"lrk68bpgmn5bdb0ueaqaawp8"}'
```

The response carries a `deployment_uuid`; poll
`GET /api/v1/deployments/<deployment_uuid>` until `status` is `finished` (or `failed`).
A deploy checks out the branch head, so the previous image keeps serving until the new one
is built and started.

## Branch

The app tracks `feat/ops` until the deployment files are merged, then switch the app to
`main` (BASIC settings → Branch) and redeploy.
