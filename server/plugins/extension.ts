import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import type { Extension, JsonObject, ToolRegistration } from "@earendil-works/pi-durable";
import { obj, opt, str } from "@earendil-works/pi-schema";
import { callPluginTool, listPlugins, pluginDataDir, PluginError } from "./loader.ts";
import type { Layout, Plugin } from "./loader.ts";

/** Agent-visible name of a plugin tool: `plugin__<id>__<name>`. */
export function pluginToolName(id: string, name: string): string {
  return `plugin__${id}__${name}`;
}

function isLayout(value: unknown): value is Layout {
  return value === "sheet" || value === "page";
}

function details(plugin: Plugin, layout: Layout = plugin.layout): JsonObject {
  return { plugin: { id: plugin.id, layout } };
}

function toolFor(plugin: Plugin, spec: Plugin["tools"][number]): ToolRegistration {
  const label = `${plugin.name.en} (${plugin.name.zh})`;
  return {
    name: pluginToolName(plugin.id, spec.name),
    description: `${label} plugin: ${spec.description}`,
    parameters: spec.parameters,
    execute: async (args: Record<string, unknown>) => {
      try {
        const dataDir = await pluginDataDir(plugin.id);
        const result = await callPluginTool(plugin, spec.name, args ?? {}, { dataDir, lang: "en" });
        const payload: JsonObject = { ...details(plugin), ...(result.details ?? {}) };
        return { output: [{ type: "text", text: result.text }], details: payload };
      } catch (error) {
        const message = error instanceof PluginError ? error.message : (error as Error).message;
        return {
          output: [{ type: "text", text: `Plugin "${plugin.id}" tool "${spec.name}" failed: ${message}` }],
          isError: true,
          details: details(plugin),
        };
      }
    },
  };
}

const ListPlugins = defineTool({
  name: "list_plugins",
  description: "List the installed UI plugins, their tools and where each panel opens. Call it before using plugin tools.",
  parameters: obj({}),
  execute: async () => {
    const { plugins } = await listPlugins();
    const summary = (plugin: Plugin) => ({
      id: plugin.id,
      name: plugin.name,
      layout: plugin.layout,
      tools: plugin.tools.map((tool) => ({ name: tool.name, description: tool.description })),
    });
    const text = plugins.length
      ? plugins
          .map((plugin) => `- ${plugin.id} — ${plugin.name.en} (${plugin.name.zh}), layout ${plugin.layout}; tools: ${plugin.tools.map((tool) => tool.name).join(", ") || "none"}`)
          .join("\n")
      : "No plugins are installed.";
    return {
      output: [{ type: "text", text }],
      details: { plugins: plugins.map(summary) } as unknown as JsonObject,
    };
  },
});

const OpenPlugin = defineTool({
  name: "open_plugin",
  description: "Open a plugin's panel in the chat UI, so the user can see and use it. Returns the panel id to act on.",
  parameters: obj({ id: str({ description: "Plugin id from list_plugins." }), layout: opt(str({ description: "sheet (drawer) or page (full overlay). Defaults to the plugin's own layout." })) }),
  execute: async ({ id, layout }) => {
    const plugin = (await listPlugins()).plugins.find((entry) => entry.id === id);
    if (!plugin) return { output: [{ type: "text", text: `No plugin named "${id}".` }], isError: true };
    const chosen = isLayout(layout) ? layout : plugin.layout;
    return {
      output: [{ type: "text", text: `Opened ${plugin.name.en} in a ${chosen === "page" ? "full-screen panel" : "side panel"}.` }],
      details: details(plugin, chosen),
    };
  },
});

/** One extension registering every installed plugin tool plus the catalog/open pair. */
export async function createPluginsExtension(): Promise<Extension> {
  const { plugins } = await listPlugins();
  const tools: ToolRegistration[] = [ListPlugins, OpenPlugin];
  for (const plugin of plugins) for (const spec of plugin.tools) tools.push(toolFor(plugin, spec));

  return defineExtension({
    name: "plugins",
    tools,
    sections: [
      section("plugins", () => {
        if (!plugins.length) return undefined;
        const lines = plugins.map(
          (plugin) => `- ${plugin.id} — ${plugin.name.en} (${plugin.name.zh}); panel ${plugin.layout}; tools: ${plugin.tools.map((tool) => tool.name).join(", ") || "none"}`,
        );
        return [
          "The app has plugins: small panels with their own tools. Show one with open_plugin{id} before using its tools, so the user sees it.",
          ...lines,
          "Plugin tool names are plugin__<id>__<tool>. list_plugins repeats this catalog.",
        ].join("\n");
      }),
    ],
  });
}
