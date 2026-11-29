import { createProvider, type Model } from "@earendil-works/pi-ai";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { MAGPIE_BASE, MODEL_ID, MODEL_PROVIDER } from "./config.ts";

const model: Model<"openai-completions"> = {
  id: MODEL_ID,
  name: "Pi",
  api: "openai-completions",
  provider: MODEL_PROVIDER,
  baseUrl: MAGPIE_BASE,
  input: ["text", "image"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  reasoning: true,
  thinkingLevelMap: { off: "none", minimal: "minimal", low: "low", medium: "medium", high: "high", xhigh: "xhigh" },
  contextWindow: 400_000,
  maxTokens: 16_000,
};

export const magpieProvider = createProvider({
  id: MODEL_PROVIDER,
  name: "Magpie",
  baseUrl: MAGPIE_BASE,
  auth: {
    apiKey: {
      name: "Magpie gateway key",
      resolve: async () => ({ auth: { apiKey: process.env.MAGPIE_API_KEY ?? "local" }, source: "gateway" }),
    },
  },
  models: [model],
  api: { "openai-completions": openAICompletionsApi() },
});
