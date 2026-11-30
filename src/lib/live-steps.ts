import type { ExecutionStep, ExecutionStepStatus } from "../components/ExecutionFold";
import type { ChatLive, ChatTool } from "./types";
import { summarizeArgs } from "./tool-text";

const ACTIVE: Record<ChatTool["status"], boolean> = { pending: true, running: true, sleeping: true, waiting: true, done: false };

/** Thinking excerpt length in the fold headline; expanded detail keeps the full text. */
export const THINKING_EXCERPT = 160;

export function isToolActive(tool: ChatTool): boolean {
  return ACTIVE[tool.status];
}

/** A tool step: running while active, error wins over every status. */
export function toolStepStatus(tool: ChatTool): ExecutionStepStatus {
  if (tool.isError) return "error";
  return isToolActive(tool) ? "running" : "done";
}

/** Thinking is the current step only while no tool is in flight. */
export function thinkingStepStatus(tools: readonly ChatTool[] | undefined): ExecutionStepStatus {
  return tools?.some(isToolActive) ? "done" : "running";
}

/** One thinking step plus one step per tool call, in arrival order. */
export function liveSteps(live: ChatLive): ExecutionStep[] {
  const tools = live.tools ?? [];
  const steps: ExecutionStep[] = [];
  if (live.thinking) {
    steps.push({ id: "thinking", kind: "thinking", text: live.thinking.slice(0, THINKING_EXCERPT), status: thinkingStepStatus(tools) });
  }
  for (const tool of tools) {
    steps.push({ id: tool.callId, kind: "tool", name: tool.name, text: summarizeArgs(tool.args), status: toolStepStatus(tool) });
  }
  return steps;
}
