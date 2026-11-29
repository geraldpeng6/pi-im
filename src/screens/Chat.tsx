import { RiArrowLeftLine, RiMoreLine, RiPulseLine, RiRefreshLine, RiTimeLine } from "@remixicon/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Avatar } from "@/components/base/avatar/avatar";
import { Button } from "@/components/base/buttons/button";
import { IconButton } from "@/components/base/buttons/icon-button";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { Composer } from "@app/components/Composer";
import { Message } from "@app/components/Message";
import { ToolCard } from "@app/components/ToolCard";
import { api, openStream } from "@app/lib/api";
import { outbox, playPing, uid } from "@app/lib/store";
import { tr, type Lang } from "@app/lib/text";
import type { BotState, PluginInfo } from "@app/lib/bot-types";
import type { ChatItem, ChatLive, ChatTool, Settings, View } from "@app/lib/types";
import { cx } from "@/utils/cx";

const emptyLive: ChatLive = { busy: false, inbox: [], usage: { input: 0, output: 0, total: 0 } };

interface ChatProps {
  bot: BotState;
  settings: Settings;
  lang: Lang;
  plugins: PluginInfo[];
  jumpTo: number | null;
  onNewTask: () => void;
  onOpenRail: () => void;
  onOpenPlugin: (id: string) => void;
  onStreamState: (state: "live" | "retrying" | "dead") => void;
  onPatch: (patch: Partial<BotState>) => void;
  inject: { text: string; n: number };
}

function merge(server: ChatItem[], optimistic: ChatItem[]): ChatItem[] {
  const map = new Map<number, ChatItem>();
  for (const item of server) map.set(item.id, item);
  const seen = new Set(server.map((i) => i.clientId).filter(Boolean));
  for (const item of optimistic) if (!item.clientId || !seen.has(item.clientId)) map.set(item.id, item);
  return [...map.values()].sort((a, b) => (a.at || 0) - (b.at || 0) || a.id - b.id);
}

export function Chat({ bot, settings, lang, plugins, jumpTo, onNewTask, onOpenRail, onOpenPlugin, onStreamState, onPatch, inject }: ChatProps) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [live, setLive] = useState<ChatLive>(emptyLive);
  const [draft, setDraft] = useState("");
  const [menu, setMenu] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(true);
  const optimistic = useRef<ChatItem[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const openedPlugins = useRef<Set<string>>(new Set());
  const lastCount = useRef(0);

  const scrollBottom = () => requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight }));

  const openToolPlugins = useCallback((list: ChatItem[]) => {
    for (const item of list) for (const tool of item.tools ?? []) {
      if (tool.plugin && !openedPlugins.current.has(tool.callId)) {
        openedPlugins.current.add(tool.callId);
        onOpenPlugin(tool.plugin.id);
      }
    }
    for (const tool of live.tools ?? []) {
      if (tool.plugin && !openedPlugins.current.has(tool.callId)) {
        openedPlugins.current.add(tool.callId);
        onOpenPlugin(tool.plugin.id);
      }
    }
  }, [live.tools, onOpenPlugin]);

  const apply = useCallback((view: View, replace: boolean) => {
    if (replace || atBottom.current) { atBottom.current = true; scrollBottom(); }
    setLive(view.live ?? emptyLive);
    setLoading(false);
    setItems((prev) => {
      const next = merge([...prev.filter((i) => !i.optimistic), ...view.items], optimistic.current);
      if (replace) openToolPlugins(view.items);
      else openToolPlugins(view.items);
      return next;
    });
    if (view.before === undefined) setHasOlder(false);
  }, [openToolPlugins]);

  const applyRef = useRef(apply);
  useEffect(() => { applyRef.current = apply; }, [apply]);

  useEffect(() => {
    setLoading(true);
    setItems([]);
    setHasOlder(true);
    optimistic.current = [];
    openedPlugins.current.clear();
    const close = openStream("/v1/bot/stream", {
      onSnapshot: (view) => applyRef.current(view, true),
      onView: (view) => applyRef.current(view, false),
      onList: () => {},
      onState: onStreamState,
    });
    void outbox.all().then((rows) => {
      const pending = rows.map<ChatItem>((row) => ({ id: -row.at, role: "user", at: row.at, text: row.content, kind: "app.chat", clientId: row.requestId, queued: true, optimistic: true }));
      if (pending.length) {
        optimistic.current = pending;
        setItems((prev) => merge(prev, pending));
        for (const row of rows) void flushOne(row);
      }
    });
    return close;
  }, []);

  useEffect(() => {
    if (atBottom.current) scrollBottom();
  }, [items, live.text, live.tools]);

  useEffect(() => {
    if (!inject.n || !inject.text) return;
    setDraft((prev) => (prev ? `${prev} ${inject.text}` : inject.text));
    requestAnimationFrame(() => (document.querySelector('textarea[aria-label]') as HTMLTextAreaElement | null)?.focus());
  }, [inject.n]);

  useEffect(() => {
    if (!jumpTo) return;
    const el = document.querySelector(`[data-entry="${jumpTo}"]`);
    el?.scrollIntoView({ block: "start", behavior: "smooth" });
    el?.classList.add("ring-2", "ring-accent-400/40");
    const timer = setTimeout(() => el?.classList.remove("ring-2", "ring-accent-400/40"), 1600);
    return () => clearTimeout(timer);
  }, [jumpTo]);

  useEffect(() => {
    if (!settings.notify || typeof Notification === "undefined" || Notification.permission !== "granted" || !document.hidden) return;
    const last = items.at(-1);
    if (last && last.role === "assistant" && items.length > lastCount.current && !last.optimistic) {
      new Notification("Pi", { body: (last.text ?? "…").slice(0, 140), tag: "bot" });
      if (settings.sound) playPing();
    }
  }, [items.length]);

  useEffect(() => { lastCount.current = items.length; }, [items.length]);

  const send = async (text: string, mode: "steer" | "followUp") => {
    const requestId = uid();
    const item: ChatItem = { id: -Date.now(), role: "user", at: Date.now(), text, kind: "app.chat", clientId: requestId, optimistic: true, queued: true };
    optimistic.current = [...optimistic.current, item];
    setItems((prev) => merge(prev, [item]));
    atBottom.current = true;
    await outbox.put({ requestId, threadId: "bot", content: text, at: item.at });
    await flushOne({ requestId, threadId: "bot", content: text, at: item.at }, mode);
  };

  const flushOne = async (row: { requestId: string; threadId: string; content: string; at: number }, mode: "steer" | "followUp" = "steer") => {
    try {
      await api("/v1/bot/messages", { method: "POST", body: JSON.stringify({ content: row.content, requestId: row.requestId, whenBusy: mode }) });
      await outbox.remove(row.requestId);
      setItems((prev) => prev.map((i) => (i.clientId === row.requestId ? { ...i, queued: false, failed: false } : i)));
    } catch (error) {
      if ((error as { status?: number }).status && (error as { status: number }).status < 500) {
        await outbox.remove(row.requestId);
        setItems((prev) => prev.map((i) => (i.clientId === row.requestId ? { ...i, queued: false, failed: true } : i)));
      }
    }
  };

  useEffect(() => {
    const online = () => void outbox.all().then((rows) => { for (const row of rows) void flushOne(row); });
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, []);

  const stop = () => void api("/v1/bot/abort", { method: "POST" }).catch(() => {});
  const retry = (item: ChatItem) => { setItems((prev) => prev.filter((i) => i.id !== item.id)); void send(item.text ?? "", "steer"); };

  const loadOlder = async () => {
    const first = items.find((i) => !i.optimistic);
    if (!first || loadingOlder || !hasOlder) return;
    setLoadingOlder(true);
    try {
      const data = await api<{ items: ChatItem[] }>(`/v1/bot/messages?before=${first.id}&limit=40`);
      if (!data.items.length) setHasOlder(false);
      else setItems((prev) => merge([...data.items, ...prev.filter((i) => !i.optimistic)], optimistic.current));
    } finally { setLoadingOlder(false); }
  };

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 60) void loadOlder();
  };

  const groups = useMemoGroups(collapseRuns(items), lang);

  const streaming = live.busy && Boolean(live.text || live.thinking || live.tools?.length);
  const idleThinking = live.busy && !streaming;

  return (
    <section className="relative flex h-full min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden bg-background-secondary-default/40">
      <header className="z-10 flex items-center gap-2 border-b border-border-button-default/70 bg-background-primary-default/85 px-2 py-2 backdrop-blur-xl sm:px-3">
        <IconButton size="small" aria-label="Menu" icon={RiArrowLeftLine} onClick={onOpenRail} className="shrink-0 border-0 bg-transparent shadow-none md:hidden" />
        <Avatar size="md" initials="P" className="size-8 bg-neutral-950 text-caption-1-semibold text-white dark:bg-white dark:text-neutral-950" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-body-2-semibold text-text-primary">Pi</p>
          <p className="flex items-center gap-1.5 text-caption-2-regular text-text-tertiary">
            <span className={cx("size-1.5 rounded-full", live.busy ? "bg-emerald-500 animate-pulse" : "bg-text-quaternary")} />
            {live.busy ? tr(lang, "working", "工作中") : tr(lang, "durable bot", "持久 bot")}
            {plugins.length ? <span>· {plugins.length} {tr(lang, "plugins", "插件")}</span> : null}
          </p>
        </div>
        <IconButton size="small" aria-label="Plugins" icon={RiPulseLine} onClick={() => setMenu(true)} className="shrink-0 border-0 bg-transparent shadow-none" />
        <IconButton size="small" aria-label="Menu" icon={RiMoreLine} onClick={onNewTask} className="hidden shrink-0 border-0 bg-transparent shadow-none sm:inline-flex" />
      </header>

      <div ref={scroller} onScroll={onScroll} role="log" aria-label="Conversation" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-4 sm:px-5">
        <div className="mx-auto max-w-3xl">
          {loading ? <div className="space-y-4 pt-6"><Skeleton className="h-16 w-2/3 rounded-2xl" /><Skeleton className="h-10 w-1/3 rounded-2xl" /><Skeleton className="ml-auto h-9 w-1/3 rounded-2xl" /></div> : null}
          {!loading && !hasOlder ? <div className="pb-4 text-center text-caption-2-regular text-text-tertiary">{tr(lang, "start of the conversation", "对话从这里开始")}</div> : null}
          {loadingOlder ? <div className="pb-3 text-center text-caption-2-regular text-text-tertiary">{tr(lang, "loading earlier…", "加载更早…")}</div> : null}

          {groups.map((group) => (
            <div key={group.day}>
              <div className="my-3 text-center"><span className="rounded-full bg-background-secondary-default px-2.5 py-1 text-caption-2-medium text-text-tertiary">{group.day}</span></div>
              {group.items.map((item, index) => {
                const prev = group.items[index - 1];
                const next = group.items[index + 1];
                return (
                  <div key={item.id} data-entry={item.id} className="rounded-2xl transition-shadow">
                    <Message item={item} showAvatar={!prev || prev.role !== item.role} showMeta={!next || next.role !== item.role} title="Pi" hue={bot.id === "bot" ? 265 : 265} lang={lang} onRetry={retry} />
                  </div>
                );
              })}
            </div>
          ))}

          {live.inbox.length ? (
            <div className="mb-3 space-y-1.5 rounded-2xl border border-dashed border-border-button-default bg-background-primary-default/60 p-2">
              <div className="flex items-center gap-1 px-1 text-caption-2-medium text-text-tertiary"><RiTimeLine className="size-3" /> {tr(lang, "queued", "排队中")}</div>
              {live.inbox.map((row) => (
                <div key={row.id} className="flex items-center gap-2 rounded-xl bg-background-secondary-default px-2.5 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-caption-1-regular text-text-secondary">{row.content}</span>
                  <button type="button" className="text-caption-2-regular text-text-tertiary hover:text-red-500" onClick={() => void api(`/v1/bot/messages/${row.id}`, { method: "DELETE" }).catch(() => {})}>{tr(lang, "withdraw", "撤回")}</button>
                </div>
              ))}
            </div>
          ) : null}

          {live.runFailure ? (
            <div className="mb-3 flex items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50/80 px-3 py-2 text-caption-1-regular text-red-700 dark:bg-red-950/30">
              <span className="capitalize">{live.runFailure.reason.replaceAll("_", " ")}</span>
              <button type="button" className="ml-1 inline-flex items-center gap-1 font-medium" onClick={() => { const last = [...items].reverse().find((i) => i.role === "user"); if (last) retry(last); }}><RiRefreshLine className="size-3.5" /> {tr(lang, "retry", "重试")}</button>
            </div>
          ) : null}

          {streaming ? (
            <div className="flex gap-2">
              <div className="w-7 shrink-0 pt-0.5"><Avatar size="md" initials="P" className="size-7 bg-neutral-950 text-caption-1-semibold text-white dark:bg-white dark:text-neutral-950" /></div>
              <div className="min-w-0 max-w-[84%] space-y-1.5">
                {live.tools?.length ? live.tools.map((tool: ChatTool) => <ToolCard key={tool.callId} tool={tool} />) : null}
                {live.thinking ? <div className="line-clamp-4 whitespace-pre-wrap rounded-xl border border-dashed border-border-button-default px-3 py-2 text-caption-1-regular italic text-text-tertiary">{live.thinking}</div> : null}
                {live.text ? <div className="rounded-2xl rounded-bl-md border border-border-button-default bg-background-primary-default px-3.5 py-2.5 text-body-regular leading-relaxed shadow-sm"><span className="whitespace-pre-wrap break-words">{live.text}</span><span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-accent-500 align-middle" /></div> : null}
              </div>
            </div>
          ) : null}

          {idleThinking ? <div className="flex gap-2 pb-2"><AgentThinking variant="infinity" label={tr(lang, "thinking", "思考中")} showTimer className="pt-1.5" /></div> : null}
          <div className="h-2" />
        </div>
      </div>

      <Composer threadId="bot" busy={live.busy} draft={draft} onDraft={setDraft} onSend={send} onStop={stop} enterSends={settings.enterSends} lang={lang} />

      <Drawer isOpen={menu} onOpenChange={setMenu} placement="bottom" size="md">
        <DrawerHeader title={tr(lang, "Plugins", "插件")} description={tr(lang, "Open a panel, or ask Pi to use one.", "打开面板，或让 Pi 使用插件。")} />
        <DrawerBody>
          {plugins.length ? plugins.map((plugin) => (
            <Button key={plugin.id} variant="secondary" className="mb-1.5 w-full justify-start" onClick={() => { setMenu(false); onOpenPlugin(plugin.id); }}>{plugin.name[lang]}</Button>
          )) : <p className="text-caption-1-regular text-text-tertiary">{tr(lang, "No plugins installed.", "未安装插件。")}</p>}
        </DrawerBody>
        <DrawerFooter><Button variant="secondary" onClick={() => setMenu(false)}>{tr(lang, "Close", "关闭")}</Button></DrawerFooter>
      </Drawer>
    </section>
  );
}

function collapseRuns(items: ChatItem[]): ChatItem[] {
  const out: ChatItem[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (item.role === "assistant" && last?.role === "assistant") {
      out[out.length - 1] = {
        ...last,
        text: [last.text, item.text].filter(Boolean).join("\n\n") || undefined,
        thinking: [last.thinking, item.thinking].filter(Boolean).join("\n\n") || undefined,
        tools: [...(last.tools ?? []), ...(item.tools ?? [])],
        endAt: item.at,
      };
      continue;
    }
    out.push({ ...item });
  }
  return out;
}

function useMemoGroups(items: ChatItem[], lang: Lang) {
  return useMemo(() => {
    const groups: { day: string; items: ChatItem[] }[] = [];
    for (const item of items) {
      const label = new Date(item.at || Date.now()).toLocaleDateString(lang === "zh" ? "zh-CN" : "en", { weekday: "short", month: "short", day: "numeric" });
      const last = groups.at(-1);
      if (last?.day === label) last.items.push(item);
      else groups.push({ day: label, items: [item] });
    }
    return groups;
  }, [items, lang]);
}
