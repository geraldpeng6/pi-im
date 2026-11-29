import { APP_PORT_BASE, APPS_CATALOG_FILE, APPS_FILE } from "../config.ts";
import { loadCatalog } from "./catalog.ts";
import { createDocker } from "./docker.ts";
import { AppsService, probePort } from "./service.ts";
import { AppStore } from "./store.ts";

let opening: Promise<AppsService> | undefined;

/** Shared runtime; opens the store and reconciles once per process. */
export function appsService(): Promise<AppsService> {
  opening ??= (async () => {
    const service = new AppsService({
      docker: createDocker(),
      store: await AppStore.open(APPS_FILE),
      catalog: () => loadCatalog(APPS_CATALOG_FILE),
      probe: probePort,
      basePort: APP_PORT_BASE,
    });
    await service.reconcile();
    return service;
  })().catch((error: unknown) => {
    opening = undefined;
    throw error;
  });
  return opening;
}
