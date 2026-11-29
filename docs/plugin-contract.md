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
- `layout`: `sheet` (default; right drawer on desktop, bottom sheet on mobile) or `page` (full overlay).
- Tool names: `/^[a-z][a-z0-9_]{0,32}$/`; the agent sees them as `plugin__<id>__<name>`.
- `tools.mjs` default export maps tool name to `async (args) => ({ text: string, details?: object })`.
- Tools run in the server process and may read/write under `data/plugins/<id>/` only.

## Host bridge

The host loads the entry page in a sandboxed iframe (`allow-scripts allow-forms allow-popups`) and posts:

```js
{ source: "pi-im", type: "context", lang: "zh" | "en", theme: "light" | "dark" }
```

The page posts to `parent`:

```js
{ source: "pi-im-plugin", type: "ready" }
{ source: "pi-im-plugin", type: "call", callId, tool, args }      // host replies {type:"result", callId, ok, result}
{ source: "pi-im-plugin", type: "layout", layout: "sheet"|"page" }
{ source: "pi-im-plugin", type: "say", text }                      // put text in the composer
{ source: "pi-im-plugin", type: "close" }
```

## HTTP

- `GET /v1/plugins` → manifest list + `uiUrl` (no handler code)
- `POST /v1/plugins/:id/call/:tool` body `{ args }` → `{ ok, text, details }`
- `GET /plugins/:id/<file>` → static page assets
