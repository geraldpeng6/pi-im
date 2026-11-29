# Writing a plugin

Plugins are small, local panels with their own agent tools. They live in `plugins/<id>/`, run only on this machine, and talk to the app through the sandboxed host bridge. Read [the contract](./plugin-contract.md) first; it is the normative reference.

Nothing is installed or fetched at runtime. Add a directory, restart the server, and the plugin appears to the agent and in the launcher.

## Quick start

1. Create `plugins/hello/plugin.json`:

```json
{
  "id": "hello",
  "version": 1,
  "name": { "en": "Hello", "zh": "你好" },
  "description": { "en": "Greets someone.", "zh": "向某人问好。" },
  "layout": "sheet",
  "entry": "index.html",
  "tools": [
    {
      "name": "greet",
      "description": "Greet a person by name.",
      "parameters": { "type": "object", "properties": { "name": { "type": "string" } }, "required": ["name"] }
    }
  ]
}
```

2. Add `tools.mjs`:

```js
export default {
  async greet({ name }) {
    return { text: `Hello, ${name}!` };
  },
};
```

3. Add `index.html`. It is a standalone page: no bundler, no imports. Style with the system font and `prefers-color-scheme`, and keep controls at least 44px tall.

4. Restart the server. `GET /v1/plugins` lists the plugin and `list_plugins` shows the tool to the model.

Working examples: [`clock`](../plugins/clock), [`notes`](../plugins/notes), [`system`](../plugins/system).

## Rules

- `id` is `/^[a-z][a-z0-9-]{1,32}$/` and equals the directory name. Tool names are `/^[a-z][a-z0-9_]{0,32}$/`.
- `name` and `description` need both `en` and `zh`.
- `entry` and `icon` are relative; `..` is rejected.
- Handlers write only under their `context.dataDir` (`data/plugins/<id>/`), use atomic `tmp` + rename for files, and return `{ text }`. Throw for user errors; the message reaches the page and the model.
- A tool call times out after 20 seconds. Keep handlers local and quick.
- The page runs with an opaque origin (`allow-scripts allow-forms allow-popups`): no cookies or `localStorage`. Persist through tools.
- Tool results can carry `details`. The host opens the panel when it sees `details.plugin = { id, layout }`.

## Bridge

The page talks to the app with `postMessage`:

```js
const send = (message) => parent.postMessage({ source: "pi-im-plugin", ...message }, "*");
const pending = new Map();
let seq = 0;

function call(tool, args = {}) {
  const callId = String(++seq);
  const { promise, resolve } = Promise.withResolvers();
  pending.set(callId, resolve);
  send({ type: "call", callId, tool, args });
  return promise;
}

addEventListener("message", (event) => {
  if (event.source !== parent || event.data?.source !== "pi-im") return;
  const data = event.data;
  if (data.type === "context") {
    document.documentElement.lang = data.lang;
    document.documentElement.dataset.theme = data.theme;
  }
  if (data.type === "result") {
    const resolve = pending.get(data.callId);
    pending.delete(data.callId);
    resolve?.(data);
  }
});

send({ type: "ready" });
```

The host sends `context` (lang, theme) on load, on `ready`, and when either changes. A `result` is `{ ok: true, result: { text, details? } }` or `{ ok: false, result: { error } }`; always reply-match by `callId`.

Other page messages: `{ type: "layout", layout: "sheet" | "page" }` resizes the host, `{ type: "say", text }` puts text in the composer, `{ type: "close" }` closes the panel. The host close button and Escape in the host chrome close it too; forward Escape from your own controls:

```js
addEventListener("keydown", (event) => {
  if (event.key === "Escape") send({ type: "close" });
});
```

## Integration

Two lines wire the runtime into the app (not part of a plugin):

```ts
// server/index.ts, after the JSON body parser
app.use(pluginsRouter());
// server/harness.ts boot(), before Harness.open
registry.install(await createPluginsExtension());
```

The client mounts `<PluginPicker>` for the launcher and `<PluginHost>` when a tool result carries `details.plugin` (see the props in `src/components/PluginHost.tsx`). Panels are presentation only; every action also exists as a tool, so the agent can drive the plugin without the UI.

To open panels from a streamed tool result, forward agent details through `normalize()` in `server/format.ts` (add `details?: unknown` to `ChatTool`) and in the chat call:

```ts
const plugin = pluginFromDetails(tool.details);
if (plugin) setPanel({ id: plugin.id, layout: plugin.layout });
```

## Check

```bash
npx tsx scripts/check-plugins.ts
```

It loads every plugin, calls every tool against a scratch data directory, and asserts that bad ids, `..` entries and missing entries are rejected.
