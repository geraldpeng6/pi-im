import type { ConversationView } from "@earendil-works/pi-durable";
import type { AssistantMessage, ToolResultMessage, UserMessage } from "@earendil-works/pi-ai";

export interface ChatTool {
  callId: string;
  name: string;
  args: string;
  status: "pending" | "running" | "sleeping" | "waiting" | "done";
  output?: string;
  isError?: boolean;
  result?: string;
  durationMs?: number;
  plugin?: { id: string; layout?: string };
}

export interface ChatItem {
  id: number;
  role: "user" | "assistant" | "system";
  at: number;
  text?: string;
  thinking?: string;
  tools?: ChatTool[];
  system?: string;
  kind: string;
  byTaskId?: number;
  clientId?: string;
}

export interface ChatLive {
  busy: boolean;
  attempt?: number;
  retryAt?: number;
  retryError?: string;
  text?: string;
  thinking?: string;
  tools?: ChatTool[];
  inbox: { id: number; mode: string; content?: string }[];
  runFailure?: { reason: string; detail?: string };
  compaction?: { blocking: boolean; reason: string };
  usage: { input: number; output: number; total: number };
}

export interface ChatSnapshot {
  thread: { id: string; title: string; hue: number; model: string };
  items: ChatItem[];
  before?: number;
  live: ChatLive;
  agent: { model?: string; thinkingLevel?: string };
}

const LIMIT = 4000;

function strip(text: string) {
  return text.replace(/\*\*/g, "").replace(/`/g, "").replace(/^#+\s*/gm, "");
}

function clip(text: string, limit = LIMIT) {
  return text.length > limit ? text.slice(0, limit) + "\n…" : text;
}

function blockText(content: UserMessage["content"] | AssistantMessage["content"] | ToolResultMessage["content"]): string {
  if (typeof content === "string") return content;
  return content
    .map((block) => {
      if (block.type === "text") return block.text;
      if (block.type === "image") return `[image ${block.mimeType}]`;
      return "";
    })
    .join("\n");
}

export function normalize(view: ConversationView, thread: { id: string; title: string; hue: number; model: string }, times: (id: number) => number | undefined): ChatSnapshot {
  const items: ChatItem[] = [];
  const results = new Map<string, ToolResultMessage>();
  const knownCalls = new Set<string>();
  const callArgs = new Map<string, string>();
  for (const entry of view.entries) {
    if (entry.kind === "pi.assistant") {
      for (const msg of entry.model ?? []) {
        if (msg.role !== "assistant") continue;
        for (const block of msg.content) {
          if (block.type !== "toolCall") continue;
          knownCalls.add(block.id);
          callArgs.set(block.id, clip(JSON.stringify(block.arguments ?? {}), 1200));
        }
      }
    }
    if (entry.kind !== "pi.tool-result") continue;
    for (const msg of entry.model ?? []) {
      if (msg.role === "toolResult") results.set(msg.toolCallId, msg);
    }
  }

  for (const entry of view.entries) {
    const at = times(entry.id) ?? 0;
    if (entry.kind === "pi.user" || entry.kind === "app.chat") {
      const msg = entry.model?.find((m) => m.role === "user");
      const data = entry.data as { text?: string; at?: number; clientId?: string } | undefined;
      items.push({
        id: entry.id,
        role: "user",
        at: data?.at ?? at,
        text: clip(data?.text ?? (msg ? blockText(msg.content) : "")),
        kind: entry.kind,
        clientId: data?.clientId,
      });
      continue;
    }
    if (entry.kind === "pi.assistant") {
      const msg = entry.model?.find((m) => m.role === "assistant") as AssistantMessage | undefined;
      if (!msg) continue;
      const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      const thinking = msg.content.filter((b) => b.type === "thinking").map((b) => b.thinking).join("\n");
      const tools = msg.content.filter((b) => b.type === "toolCall").map((b) => {
        const call = b as Extract<AssistantMessage["content"][number], { type: "toolCall" }>;
        const result = results.get(call.id);
        return {
          callId: call.id,
          name: call.name,
          args: clip(JSON.stringify(call.arguments ?? {}), 1200),
          status: "done" as const,
          result: result ? clip(blockText(result.content)) : undefined,
          isError: result?.isError,
          plugin: (result?.details as { plugin?: { id: string; layout?: string } } | undefined)?.plugin,
        };
      });
      items.push({
        id: entry.id,
        role: "assistant",
        at: (entry.data as { at?: number } | undefined)?.at ?? at,
        text: clip(text),
        thinking: thinking ? clip(thinking) : undefined,
        tools: tools.length ? tools : undefined,
        kind: entry.kind,
        byTaskId: entry.byTaskId,
      });
      continue;
    }
    if (entry.kind === "pi.tool-result") {
      const msg = entry.model?.find((m) => m.role === "toolResult") as ToolResultMessage | undefined;
      if (!msg || knownCalls.has(msg.toolCallId)) continue;
      items.push({
        id: entry.id,
        role: "assistant",
        at: (entry.data as { at?: number } | undefined)?.at ?? at,
        kind: entry.kind,
        tools: [{ callId: msg.toolCallId, name: msg.toolName, args: "", status: "done", result: clip(blockText(msg.content)), isError: msg.isError }],
      });
      continue;
    }
    if (entry.kind === "pi.compaction") {
      const msg = entry.model?.find((m) => m.role === "user");
      items.push({ id: entry.id, role: "system", at, system: "compacted", text: msg ? clip(blockText(msg.content), 2000) : undefined, kind: entry.kind });
      continue;
    }
    if (entry.kind === "pi.reset") {
      items.push({ id: entry.id, role: "system", at, system: "reset", kind: entry.kind });
    }
  }

  const liveDoc = view.docs["pi.live"] as
    | {
        run?: { turns?: number };
        generation?: { attempt?: number; retry?: { at: number; error: string }; message?: AssistantMessage };
        tools?: ChatTool[];
        inbox?: { id: number; mode: string }[];
        runFailure?: { reason: string; detail?: string };
        compaction?: { blocking: boolean; reason: string };
      }
    | undefined;
  const inboxDoc = view.docs["pi.inbox"] as { items?: { id: number; mode: string; content?: string }[] } | undefined;
  const usageDoc = view.docs["pi.usage"] as { models?: Record<string, { input?: number; output?: number; totalTokens?: number }> } | undefined;
  const agentDoc = view.docs["pi.agent"] as { model?: { provider: string; modelId: string }; thinkingLevel?: string } | undefined;

  const usage = { input: 0, output: 0, total: 0 };
  for (const u of Object.values(usageDoc?.models ?? {})) {
    usage.input += u.input ?? 0;
    usage.output += u.output ?? 0;
    usage.total += u.totalTokens ?? (u.input ?? 0) + (u.output ?? 0);
  }

  const gen = liveDoc?.generation?.message;
  const live: ChatLive = {
    busy: Boolean(liveDoc?.run),
    attempt: liveDoc?.generation?.attempt,
    retryAt: liveDoc?.generation?.retry?.at,
    retryError: liveDoc?.generation?.retry?.error,
    text: gen ? clip(gen.content.filter((b) => b.type === "text").map((b) => b.text).join("\n")) : undefined,
    thinking: gen ? clip(gen.content.filter((b) => b.type === "thinking").map((b) => b.thinking).join("\n")) : undefined,
    tools: liveDoc?.tools?.map((tool) => ({ ...tool, args: tool.args || callArgs.get(tool.callId) || "", plugin: (tool as { details?: { plugin?: { id: string; layout?: string } } }).details?.plugin })),
    inbox: (inboxDoc?.items ?? liveDoc?.inbox ?? []).map((i) => ({ id: i.id, mode: i.mode, content: (i as { content?: string }).content })),
    runFailure: liveDoc?.runFailure,
    compaction: liveDoc?.compaction,
    usage,
  };

  return {
    thread,
    items,
    before: view.before,
    live,
    agent: {
      model: agentDoc?.model ? `${agentDoc.model.provider}/${agentDoc.model.modelId}` : undefined,
      thinkingLevel: agentDoc?.thinkingLevel,
    },
  };
}
