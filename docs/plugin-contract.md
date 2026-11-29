# Plugin contract (v1, local-only)

A plugin is a directory under `plugins/<id>/` with:

```
plugin.json      manifest (required)
index.html       page served to the sandboxed host (required)
tools.mjs        default-exported tool handlers (optional)
icon.svg         monochrome icon (optional)
```

## Manifest

```json
{
  "id": "notes",
  "version": 1,
  "name": { "en": "Notes", "zh": "笔记" },
  "description": { "en": "...", "zh": "..." },
  "icon": "icon.svg",
  "layout": "sheet",
  "entry": "index.html",
  "tools": [
    {
      "name": "add",
      "description": "Add a note",
      "parameters": { "type": "object", "properties": { "text": { "type": "string" } }, "required": ["text"] }
    }
  ]
}
```

- `id`: `/^[a-z][a-z0-9-]{1,32}$/`, must equal the directory name.
- `version`: integer, bump it when the manifest changes.
- `name`, `description`: `{ "en": string, "zh": string }`, both required.
- `layout`: `sheet` (default; right drawer on desktop, bottom sheet on mobile) or `page` (full overlay).
- `entry` and `icon`: relative paths that stay inside the plugin directory.
- Tool names: `/^[a-z][a-z0-9_]{0,32}$/`; unique per plugin; the agent sees them as `plugin__<id>__<name>`.
- `tools[].parameters`: JSON Schema object, validated by the harness before the handler runs.
- `tools.mjs` default export maps tool name to `async (args, context) => ({ text: string, details?: object })`; `context` is `{ dataDir, lang }`.
- Tools run in the server process and may read/write under `data/plugins/<id>/` only. They time out after 20s and their `text` is what the model sees.

## Host bridge

The host loads the entry page in a sandboxed iframe (`allow-scripts allow-forms allow-popups`) and posts:

```js
{ source: "pi-im", type: "context", lang: "zh" | "en", theme: "light" | "dark" }
```

Escape closes the panel while focus is in the host chrome. A page whose own controls hold focus forwards its own Escape as `close`.

The page posts to `parent`:

```js
{ source: "pi-im-plugin", type: "ready" }
{ source: "pi-im-plugin", type: "call", callId, tool, args }      // host replies {type:"result", callId, ok, result}
{ source: "pi-im-plugin", type: "layout", layout: "sheet"|"page" }
{ source: "pi-im-plugin", type: "say", text }                      // put text in the composer
{ source: "pi-im-plugin", type: "close" }
```

A `result` is `{ ok: true, text, details? }` or `{ ok: false, error: { code, message } }` for every `call`, even failures. The frame has an opaque origin: no cookies, no `localStorage`; persist through tool handlers.

## HTTP

- `GET /v1/plugins` → `{ plugins, failures }`; each plugin has its manifest plus `uiUrl` (no handler code)
- `POST /v1/plugins/:id/call/:tool` body `{ args, lang? }` → `{ ok, text, details }`; `404` unknown plugin or tool, `400` handler error
- `GET /plugins/:id/<file>` → static page assets, `nosniff`, no directory escapes

Broken manifests are skipped by the loader and reported in `failures`; the plugin simply does not load.
