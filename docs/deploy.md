# Deployment

Pi IM runs in bot mode behind Coolify on `npchy`. Coolify builds `Dockerfile` from the
`main` branch of this repository and runs the container as an unprivileged user with
two volumes (`/data`, `/workspace`) and the tailnet-only auth mode (`IM_AUTH=none`).

Nothing outside the app container is written by the deploy; the model gateway is reached at
`http://host.docker.internal:3425/v1` (the host's magpie).

## Coolify

| Item | Value |
|---|---|
| Dashboard | <http://npchy.tailbd35f2.ts.net:8000> (or `http://127.0.0.1:8000` on the host) |
| Admin login | `ops@pi.im` / `Adm-fecd311b92b13b1cZ9!` |
| API base | `http://127.0.0.1:8000/api/v1` |
| API token | `1|XGpblDXnSAf2ORpjkXNaaAjXlHmBbPFKs72OiYjn99dd82e8` (root, team-wide, expires in 1 year) |
| Project | `jfmdln0ocxxdb6sx0sgnmvia` (`pi-im`) |
| Environment | `production` |
| Application | `piimmainapp000000000001` (`pi-im`) |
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
- Volumes: `piimmainapp000000000001-data` → `/data` (SQLite, thread index, token),
  `piimmainapp000000000001-workspace` → `/workspace` (agent work root and uploads).
- Environment: `IM_AUTH=none`, `IM_DATA_DIR=/data`, `IM_WORK_DIR=/workspace`,
  `IM_HOST=::` (dual-stack), `MAGPIE_BASE_URL=http://host.docker.internal:3425/v1`.
- `--add-host=host.docker.internal:host-gateway` is set as a custom docker run option.
- Health check: the image's own `HEALTHCHECK` (`GET /healthz`); Coolify's override is disabled
  because the slim runtime image has no curl/wget.
- `tailscale serve --bg --tcp 8792 tcp://127.0.0.1:8792` fronts the tailnet name on 8792
  (the hostname also resolves to Funnel ingress addresses that only accept 80/443, so the
  plain port needs the serve passthrough).

Coolify's own proxy (Traefik) is set to `NONE` on this server because Caddy already owns
`:80` for other services. The app is therefore reached straight through its published port,
not through the proxy. Re-enabling the proxy later requires 80/443 to be free.

## Redeploy

Pushing to `main` is the normal path (Coolify auto-deploy is enabled; its webhook URL and
secret are under **Application → Webhooks** in the dashboard).
Without a webhook, deploy on demand:

```bash
curl -sS -X POST http://127.0.0.1:8000/api/v1/deploy \
  -H "Authorization: Bearer 1|XGpblDXnSAf2ORpjkXNaaAjXlHmBbPFKs72OiYjn99dd82e8" \
  -H "Content-Type: application/json" \
  -d '{"uuid":"piimmainapp000000000001"}'
```

The response carries a `deployment_uuid`; poll
`GET /api/v1/deployments/<deployment_uuid>` until `status` is `finished` (or `failed`).
A deploy checks out the branch head, so the previous image keeps serving until the new one
is built and started.

## Branch and webhook

The application tracks `main`; a push to `main` is what auto-deploy reacts to. The manual
GitHub webhook (`/webhooks/source/github/events/manual`, secret under **Application →
Webhooks**) is repository-wide and signed per application; Coolify picks the applications
whose `git_branch` matches the pushed branch, so changing the branch field retargets the
webhook without editing it. GitHub can only deliver the webhook if Coolify is reachable from
the internet — on the tailnet that needs a public ingress, otherwise use the API call above.
