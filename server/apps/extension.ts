import { defineExtension, defineTool, section } from "@earendil-works/pi-durable";
import type { Extension, JsonObject, ToolRegistration } from "@earendil-works/pi-durable";
import { obj, str } from "@earendil-works/pi-schema";
import { appsService } from "./runtime.ts";
import { AppError, type AppsService } from "./service.ts";

function details(id: string): JsonObject {
  return { plugin: { id, layout: "page" } };
}

function reason(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const ListApps = defineTool({
  name: "list_apps",
  description: "List the container apps in the catalog, whether each is installed, and its status. Call it before install_app or open_app.",
  parameters: obj({}),
  execute: async () => {
    const { apps, failures } = await (await appsService()).list("localhost");
    const text = apps.length
      ? apps
          .map((app) => `- ${app.id} — ${app.name.en} (${app.name.zh}); ${app.installed ? `${app.installed.status} on port ${app.installed.port}` : "not installed"}`)
          .join("\n")
      : "No apps are in the catalog.";
    return {
      output: [{ type: "text", text: failures.length ? `${text}\nBroken catalog entries: ${failures.map((failure) => `${failure.id}: ${failure.message}`).join("; ")}` : text }],
      details: { apps, failures } as unknown as JsonObject,
    };
  },
});

const InstallApp = defineTool({
  name: "install_app",
  description: "Install the app with this id from the catalog (pulls its image, starts it) and open it full-page. Call list_apps first.",
  parameters: obj({ id: str({ description: "App id from list_apps." }) }),
  execute: async ({ id }) => {
    const service = await appsService();
    try {
      const app = await service.install(id);
      return {
        output: [{ type: "text", text: `Installed and opened ${id} on port ${app.port}.` }],
        details: { ...details(id), app } as unknown as JsonObject,
      };
    } catch (error) {
      return {
        output: [{ type: "text", text: `Could not install "${id}": ${reason(error)}` }],
        isError: true,
        details: details(id),
      };
    }
  },
});

const OpenApp = defineTool({
  name: "open_app",
  description: "Open an installed app full-page in the chat UI, starting it first if it is stopped. Returns the panel id to act on.",
  parameters: obj({ id: str({ description: "App id from list_apps." }) }),
  execute: async ({ id }) => {
    const service = await appsService();
    try {
      const found = await find(service, id);
      if (!found) return { output: [{ type: "text", text: `App "${id}" is not installed. Use install_app first.` }], isError: true };
      if (found.status !== "running") await service.start(id);
      return {
        output: [{ type: "text", text: `Opened ${id} in a full-screen panel.` }],
        details: details(id),
      };
    } catch (error) {
      return { output: [{ type: "text", text: `Could not open "${id}": ${reason(error)}` }], isError: true };
    }
  },
});

/** `service.get` throws for unknown ids; the extension only needs a boolean. */
async function find(service: AppsService, id: string) {
  try {
    return service.get(id);
  } catch (error) {
    if (error instanceof AppError && error.code === "not_found") return undefined;
    throw error;
  }
}

const tools: ToolRegistration[] = [ListApps, InstallApp, OpenApp];

export async function createAppsExtension(): Promise<Extension> {
  const { apps } = await (await appsService()).list("localhost");

  return defineExtension({
    name: "apps",
    tools,
    sections: [
      section("apps", () => {
        const installed = apps.filter((app) => app.installed);
        if (!apps.length) return undefined;
        return [
          "The user can install container apps: small web UIs that open full-page.",
          ...(installed.length ? [`Installed: ${installed.map((app) => `${app.id} (${app.installed?.status})`).join(", ")}.`] : []),
          "Use list_apps, then install_app{id} or open_app{id}; opening returns a full-screen panel.",
        ].join("\n");
      }),
    ],
  });
}
