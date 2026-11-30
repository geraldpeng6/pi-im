import assert from "node:assert/strict";
import test from "node:test";
import { liveSteps, THINKING_EXCERPT, thinkingStepStatus, toolStepStatus } from "../src/lib/live-steps.ts";
import type { ChatTool } from "../src/lib/types.ts";

function tool(overrides: Partial<ChatTool> = {}): ChatTool {
  return { callId: "call-1", name: "bash", args: '{"command":"ls -la"}', status: "done", ...overrides };
}

test("finished tools map to done", () => {
  assert.equal(toolStepStatus(tool()), "done");
});

test("in-flight statuses map to running", () => {
  for (const status of ["pending", "running", "sleeping", "waiting"] as const) {
    assert.equal(toolStepStatus(tool({ status })), "running", status);
  }
});

test("errors win over the status", () => {
  assert.equal(toolStepStatus(tool({ isError: true })), "error");
  assert.equal(toolStepStatus(tool({ status: "running", isError: true })), "error");
});

test("thinking is current only while no tool runs", () => {
  assert.equal(thinkingStepStatus(undefined), "running");
  assert.equal(thinkingStepStatus([]), "running");
  assert.equal(thinkingStepStatus([tool({ status: "done" })]), "running");
  assert.equal(thinkingStepStatus([tool({ status: "sleeping" })]), "done");
});

test("live steps keep arrival order with stable ids and clipped thinking", () => {
  const thinking = "x".repeat(THINKING_EXCERPT + 40);
  const steps = liveSteps({
    busy: true,
    inbox: [],
    usage: { input: 0, output: 0, total: 0 },
    thinking,
    tools: [tool({ callId: "a", status: "running" }), tool({ callId: "b", isError: true })],
  });

  assert.deepEqual(steps.map((step) => [step.id, step.kind, step.status]), [
    ["thinking", "thinking", "done"],
    ["a", "tool", "running"],
    ["b", "tool", "error"],
  ]);
  assert.equal(steps[0]?.text?.length, THINKING_EXCERPT);
  assert.equal(steps[1]?.text, "ls -la");
});

test("omits the thinking step when there is none", () => {
  const steps = liveSteps({ busy: true, inbox: [], usage: { input: 0, output: 0, total: 0 } });
  assert.deepEqual(steps, []);
});
