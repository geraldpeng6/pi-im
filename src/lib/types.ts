export interface Thread {
  id: string;
  conversationId: number;
  title: string;
  createdAt: number;
  lastAt: number;
  preview: string;
  unread: number;
  pinned: boolean;
  model: string;
  hue: number;
  named: boolean;
  busy?: boolean;
  failure?: string;
}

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
  endAt?: number;
  optimistic?: boolean;
  queued?: boolean;
  failed?: boolean;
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

export interface View {
  type: "view";
  thread: { id: string; title: string; hue: number; model: string };
  items: ChatItem[];
  before?: number;
  live: ChatLive;
  agent: { model?: string; thinkingLevel?: string };
}

export interface Settings {
  notify: boolean;
  sound: boolean;
  enterSends: boolean;
}
