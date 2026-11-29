import { createPluginsExtension } from "../server/plugins/extension.ts";
void (async () => {
  const e = await createPluginsExtension();
  console.log(e.tools?.map((t) => t.name).join("\n"));
})();
