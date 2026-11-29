export interface BotState {
  id: string;
  title: string;
  busy: boolean;
  failure?: string;
}

export interface TaskMark {
  id: number;
  at: number;
  title: string;
}

export interface PluginInfo {
  id: string;
  name: { en: string; zh: string };
  description: { en: string; zh: string };
  icon?: string;
  layout: "sheet" | "page";
  tools: { name: string; description: string }[];
}
