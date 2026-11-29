import { RiArrowLeftLine, RiMoreLine, RiPushpin2Fill, RiPushpin2Line, RiRefreshLine, RiTimeLine } from "@remixicon/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AgentThinking } from "@/components/application/agent-thinking/agent-thinking";
import { Avatar } from "@/components/base/avatar/avatar";
import { Button } from "@/components/base/buttons/button";
import { IconButton } from "@/components/base/buttons/icon-button";
import { Counter } from "@/components/base/badges/counter";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Input } from "@/components/base/input/input";
import { Skeleton } from "@/components/base/skeleton/skeleton";
import { Composer } from "@app/components/Composer";
import { Message } from "@app/components/Message";
import { ToolCard } from "@app/components/ToolCard";
import { api, getToken, openStream } from "@app/lib/api";
import { dayLabel, hueStyle, initials, outbox, playPing, uid } from "@app/lib/store";
import { cx } from "@/utils/cx";
import type { ChatItem, ChatLive, ChatTool, Settings, Thread, View } from "@app/lib/types";

const emptyLive: ChatLive = { busy: false, inbox: [], usage: { input: 0, output: 0, total: 0 } };

interface ChatProps {
  thread: Thread;
  settings: Settings;
  onBack: () => void;
  onPatch: (patch: Partial<Thread>) => void;
  onDelete: () => void;
  onStreamState: (state: "live" | "retrying" | "dead") => void;
}

function merge(server: ChatItem[], optimistic: ChatItem[]): ChatItem[] {
  const map = new Map<number, ChatItem>();
  for (const item of server) map.set(item.id, item);
  const seen = new Set(server.map((i) => i.clientId).filter(Boolean));
  for (const item of optimistic) if (!item.clientId || !seen.has(item.clientId)) map.set(item.id, item);
  return [...map.values()].sort((a, b) => (a.at || 0) - (b.at || 0) || a.id - b.id);
}

export function Chat({ thread, settings, onBack, onPatch, onDelete, onStreamState }: ChatProps) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [live, setLive] = useState<ChatLive>(emptyLive);
  const [agent, setAgent] = useState<View["agent"]>({});
  const [draft, setDraft] = useState("");
  const [menu, setMenu] = useState(false);
  const [rename, setRename] = useState(false);
  const [name, setName] = useState(thread.title);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(true);
  const optimistic = useRef<ChatItem[]>([]);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const lastCount = useRef(0);

  const scrollBottom = () => requestAnimationFrame(() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight }));

  const apply = useCallback((view: View, replace: boolean) => {
    if (replace || atBottom.current) { atBottom.current = true; scrollBottom(); }
    setLive(view.live ?? emptyLive);
    setAgent(view.agent ?? {});
    setItems((prev) => merge([...prev.filter((i) => !i.optimistic), ...view.items], optimistic.current));
    setLoading(false);
    if (view.before === undefined) setHasOlder(false);
    const title = view.thread?.title;
    if (title && title !== thread.title) onPatch({ title });
  }, [onPatch, thread.title]);

  useEffect(() => {
    setLoading(true);
    setItems([]);
    setHasOlder(true);
    optimistic.current = [];
    void api(`/v1/threads/${thread.id}/seen`, { method: "POST" }).catch(() => {});
    const close = openStream(thread.id, {
      onSnapshot: (view) => apply(view, true),
      onView: (view) => apply(view, false),
      onList: (raw) => {
        const next = raw as Thread;
        if (next?.title) onPatch({ title: next.title, preview: next.preview, unread: 0, pinned: next.pinned });
      },
      onState: onStreamState,
    });
    void outbox.all().then((rows) => {
      const mine = rows.filter((row) => row.threadId === thread.id).map<ChatItem>((row) => ({
        id: -row.at, role: "user", at: row.at, text: row.content, kind: "app.chat", clientId: row.requestId, queued: true, optimistic: true,
      }));
      if (mine.length) {
        optimistic.current = mine;
        setItems((prev) => merge(prev, mine));
      }
    });
    return close;
  }, [thread.id]);

  useEffect(() => {
    if (atBottom.current) scrollBottom();
  }, [items, live.text, live.tools]);

  useEffect(() => {
    if (!settings.notify || typeof Notification === "undefined" || Notification.permission !== "granted" || !document.hidden) return;
    const last = items.at(-1);
    if (last && last.role === "assistant" && items.length > lastCount.current && !last.optimistic) {
      new Notification(thread.title, { body: (last.text ?? "Pi replied").slice(0, 140), tag: thread.id });
      if (settings.sound) playPing();
    }
  }, [items.length]);

  useEffect(() => {
    lastCount.current = items.length;
  }, [items.length]);

  const send = async (text: string, mode: "steer" | "followUp") => {
    const requestId = uid();
    const item: ChatItem = { id: -Date.now(), role: "user", at: Date.now(), text, kind: "app.chat", clientId: requestId, optimistic: true, queued: true };
    optimistic.current = [...optimistic.current, item];
    setItems((prev) => merge(prev, [item]));
    atBottom.current = true;
    await outbox.put({ requestId, threadId: thread.id, content: text, at: item.at, token: getToken() ?? undefined });
    void navigator.serviceWorker?.ready.then((registration) => (registration as ServiceWorkerRegistration & { sync?: { register(tag: string): Promise<void> } }).sync?.register("flush-outbox")).catch(() => {});
    await flushOne({ requestId, threadId: thread.id, content: text, at: item.at }, mode);
  };

  const flushOne = async (row: { requestId: string; threadId: string; content: string; at: number }, mode: "steer" | "followUp" = "steer") => {
    try {
      await api(`/v1/threads/${thread.id}/messages`, {
        method: "POST",
        body: JSON.stringify({ content: row.content, requestId: row.requestId, whenBusy: mode, clientId: row.requestId }),
      });
      await outbox.remove(row.requestId);
      setItems((prev) => prev.map((i) => (i.clientId === row.requestId ? { ...i, queued: false, optimistic: true, failed: false } : i)));
    } catch (error) {
      const status = (error as { status?: number }).status;
      if (status && status < 500) {
        await outbox.remove(row.requestId);
        setItems((prev) => prev.map((i) => (i.clientId === row.requestId ? { ...i, queued: false, failed: true } : i)));
      }
    }
  };

  useEffect(() => {
    const online = () => {
      void outbox.all().then((rows) => {
        for (const row of rows) if (row.threadId === thread.id) void flushOne(row);
      });
    };
    window.addEventListener("online", online);
    return () => window.removeEventListener("online", online);
  }, [thread.id]);

  const stop = () => void api(`/v1/threads/${thread.id}/abort`, { method: "POST" }).catch(() => {});

  const retry = (item: ChatItem) => {
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    void send(item.text ?? "", "steer");
  };

  const loadOlder = async () => {
    const first = items.find((i) => !i.optimistic);
    if (!first || loadingOlder || !hasOlder) return;
    setLoadingOlder(true);
    try {
      const data = await api<{ items: ChatItem[]; next?: string }>(`/v1/threads/${thread.id}/messages?before=${first.id}&limit=40`);
      if (!data.items.length) setHasOlder(false);
      else setItems((prev) => merge([...data.items, ...prev.filter((i) => !i.optimistic)], optimistic.current));
      if (!data.next) setHasOlder(false);
    } finally {
      setLoadingOlder(false);
    }
  };

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (el.scrollTop < 60) void loadOlder();
  };

  const patchTitle = async () => {
    const title = name.trim();
    if (!title) return;
    setRename(false);
    onPatch({ title, named: true });
    await api(`/v1/threads/${thread.id}`, { method: "PATCH", body: JSON.stringify({ title }) }).catch(() => {});
  };

  const togglePin = async () => {
    const pinned = !thread.pinned;
    onPatch({ pinned });
    setMenu(false);
    await api(`/v1/threads/${thread.id}`, { method: "PATCH", body: JSON.stringify({ pinned }) }).catch(() => {});
  };

  const groups = useMemo(() => {
    const list: { day: string; items: ChatItem[] }[] = [];
    for (const item of items) {
      const label = dayLabel(item.at || Date.now());
      const last = list.at(-1);
      if (last?.day === label) last.items.push(item);
      else list.push({ day: label, items: [item] });
    }
    return list;
  }, [items]);

  const streaming = live.busy && Boolean(live.text || live.thinking || live.tools?.length);
  const idleThinking = live.busy && !streaming;

  return (
    <section className="relative flex h-full min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden bg-background-secondary-default/40">
      <header className="z-10 flex items-center gap-2 border-b border-border-button-default/70 bg-background-primary-default/85 px-2 py-2 backdrop-blur-xl sm:px-3">
        <IconButton size="small" aria-label="Back to chats" icon={RiArrowLeftLine} onClick={onBack} className="shrink-0 border-0 bg-transparent shadow-none md:hidden" />
        <button type="button" onClick={() => { setName(thread.title); setRename(true); }} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-1 py-0.5 text-left hover:bg-background-secondary-default/60">
          <Avatar size="md" initials={initials(thread.title)} style={hueStyle(thread.hue)} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate text-body-2-semibold text-text-primary">{thread.title}</span>
              {thread.pinned ? <RiPushpin2Fill className="size-3 shrink-0 text-text-tertiary" /> : null}
            </span>
            <span className="flex items-center gap-1.5 text-caption-2-regular text-text-tertiary">
              <span className={cx("size-1.5 rounded-full", live.busy ? "bg-emerald-500 animate-pulse" : "bg-text-quaternary")} />
              {live.busy ? "working" : "durable agent"}
              {agent.model ? <span className="truncate">· {agent.model.split("/").at(-1)}</span> : null}
            </span>
          </span>
        </button>
        {thread.pinned ? <Counter color="neutral" className="hidden sm:inline-flex">pinned</Counter> : null}
        <IconButton size="small" aria-label="Chat menu" icon={RiMoreLine} onClick={() => setMenu(true)} className="shrink-0 border-0 bg-transparent shadow-none" />
      </header>

      <div ref={scroller} onScroll={onScroll} role="log" aria-label="Conversation" aria-live="polite" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-4 sm:px-5">
        <div className="mx-auto max-w-3xl">
          {loading ? (
            <div className="space-y-4 pt-6">
              <Skeleton className="h-16 w-2/3 rounded-2xl" />
              <Skeleton className="ml-auto h-10 w-1/3 rounded-2xl" />
              <Skeleton className="h-24 w-3/4 rounded-2xl" />
            </div>
          ) : null}
          {!loading && !hasOlder && items.length ? <div className="pb-4 text-center text-caption-2-regular text-text-tertiary">start of the chat</div> : null}
          {loadingOlder ? <div className="pb-3 text-center text-caption-2-regular text-text-tertiary">loading earlier…</div> : null}
          {!loading && !items.length ? (
            <div className="flex h-[55vh] flex-col items-center justify-center gap-2 text-center">
              <Avatar size="lg" initials={initials(thread.title)} style={hueStyle(thread.hue)} className="size-14 text-title-2-semibold" />
              <p className="text-title-3-semibold text-text-primary">{thread.title}</p>
              <p className="max-w-xs text-body-2-regular text-text-tertiary">Say hello. Pi works on this Mac and keeps going after you close the tab.</p>
            </div>
          ) : null}
          {groups.map((group) => (
            <div key={group.day}>
              <div className="my-3 text-center"><span className="rounded-full bg-background-secondary-default px-2.5 py-1 text-caption-2-medium text-text-tertiary">{group.day}</span></div>
              {group.items.map((item, index) => {
                const prev = group.items[index - 1];
                const next = group.items[index + 1];
                const showAvatar = !prev || prev.role !== item.role;
                const showMeta = !next || next.role !== item.role;
                return <Message key={item.id} item={item} showAvatar={showAvatar} showMeta={showMeta} title={thread.title} hue={thread.hue} onRetry={retry} />;
              })}
            </div>
          ))}

          {live.inbox.length ? (
            <div className="mb-3 space-y-1.5 rounded-2xl border border-dashed border-border-button-default bg-background-primary-default/60 p-2">
              <div className="flex items-center gap-1 px-1 text-caption-2-medium text-text-tertiary"><RiTimeLine className="size-3" /> queued {live.inbox.length > 1 ? `(${live.inbox.length})` : ""}</div>
              {live.inbox.map((row) => (
                <div key={row.id} className="flex items-center gap-2 rounded-xl bg-background-secondary-default px-2.5 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-caption-1-regular text-text-secondary">{row.content}</span>
                  <button type="button" className="text-caption-2-regular text-text-tertiary hover:text-red-500" onClick={() => void api(`/v1/threads/${thread.id}/messages/${row.id}`, { method: "DELETE" }).catch(() => {})}>withdraw</button>
                </div>
              ))}
            </div>
          ) : null}

          {live.runFailure ? (
            <div className="mb-3 flex items-center justify-center gap-2 rounded-2xl border border-red-200 bg-red-50/80 px-3 py-2 text-caption-1-regular text-red-700 dark:bg-red-950/30">
              <span className="capitalize">{live.runFailure.reason.replaceAll("_", " ")}</span>
              {live.runFailure.detail ? <span className="truncate opacity-80">{live.runFailure.detail}</span> : null}
              <button type="button" className="ml-1 inline-flex items-center gap-1 font-medium" onClick={() => {
                const last = [...items].reverse().find((i) => i.role === "user");
                if (last) retry(last);
              }}><RiRefreshLine className="size-3.5" /> retry</button>
            </div>
          ) : null}

          {streaming ? (
            <div className="flex gap-2">
              <div className="w-7 shrink-0 pt-0.5"><Avatar size="md" initials={initials(thread.title)} style={hueStyle(thread.hue)} className="size-7 text-caption-1-semibold" /></div>
              <div className="min-w-0 max-w-[84%] space-y-1.5">
                {live.tools?.length ? live.tools.map((tool: ChatTool) => <ToolCard key={tool.callId} tool={tool} />) : null}
                {live.thinking ? <div className="rounded-xl border border-dashed border-border-button-default px-3 py-2 text-caption-1-regular italic text-text-tertiary">{live.thinking.slice(-600)}</div> : null}
                {live.text ? <div className="rounded-2xl rounded-bl-md border border-border-button-default bg-background-primary-default px-3.5 py-2.5 text-body-regular leading-relaxed shadow-sm"><span className="whitespace-pre-wrap break-words">{live.text}</span><span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-accent-500 align-middle" /></div> : null}
                {live.retryAt ? <div className="text-caption-2-regular text-amber-600">retrying in {Math.max(0, Math.ceil((live.retryAt - Date.now()) / 1000))}s · {live.retryError}</div> : null}
              </div>
            </div>
          ) : null}

          {idleThinking ? (
            <div className="flex gap-2 pb-2">
              <div className="w-7 shrink-0 pt-0.5"><Avatar size="md" initials={initials(thread.title)} style={hueStyle(thread.hue)} className="size-7 text-caption-1-semibold" /></div>
              <AgentThinking variant="infinity" label="thinking" showTimer className="pt-1.5" />
            </div>
          ) : null}
          <div className="h-2" />
        </div>
      </div>

      <Composer
        threadId={thread.id}
        busy={live.busy}
        draft={draft}
        onDraft={setDraft}
        onSend={send}
        onStop={stop}
        enterSends={settings.enterSends}
      />

      <Drawer isOpen={menu} onOpenChange={setMenu} placement="bottom" size="md">
        <DrawerHeader title="Chat" description={thread.title} />
        <DrawerBody>
          <div className="flex flex-col gap-1.5">
            <Button variant="secondary" className="justify-start" leadingIcon={RiPushpin2Line} onClick={() => void togglePin()}>{thread.pinned ? "Unpin chat" : "Pin chat"}</Button>
            <Button variant="secondary" className="justify-start" leadingIcon={RiRefreshLine} onClick={() => { setMenu(false); setName(thread.title); setRename(true); }}>Rename</Button>
            <Button variant="danger" onClick={() => { setMenu(false); setConfirmDelete(true); }}>Delete chat</Button>
          </div>
        </DrawerBody>
        <DrawerFooter>
          <Button variant="secondary" onClick={() => setMenu(false)}>Close</Button>
        </DrawerFooter>
      </Drawer>

      <Modal isOpen={rename} onOpenChange={setRename}>
        <ModalHeader title="Rename chat" description="A short name for this conversation." />
        <ModalBody>
          <Input aria-label="Chat name" value={name} onChange={setName} autoFocus />
        </ModalBody>
        <ModalFooter>
          <Button variant="secondary" onClick={() => setRename(false)}>Cancel</Button>
          <Button onClick={() => void patchTitle()}>Save</Button>
        </ModalFooter>
      </Modal>

      <Modal isOpen={confirmDelete} onOpenChange={setConfirmDelete}>
        <ModalHeader title="Delete chat?" description="The transcript stays on disk; the chat leaves your list." />
        <ModalFooter>
          <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Cancel</Button>
          <Button variant="danger" onClick={() => { setConfirmDelete(false); onDelete(); }}>Delete</Button>
        </ModalFooter>
      </Modal>
    </section>
  );
}
