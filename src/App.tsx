import { useCallback, useEffect, useRef, useState } from "react";
import { api, getToken, setToken } from "@app/lib/api";
import { defaultSettings, loadSettings, saveSettings } from "@app/lib/store";
import { Chat } from "@app/screens/Chat";
import { Login } from "@app/screens/Login";
import { SettingsDrawer } from "@app/screens/SettingsDrawer";
import { ThreadList } from "@app/screens/ThreadList";
import type { Settings, Thread } from "@app/lib/types";

type Phase = "boot" | "locked" | "ready";
type Connection = "live" | "retrying" | "dead";

interface BeforeInstall {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: string }>;
}

function standalone(): boolean {
  return matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function App() {
  const [phase, setPhase] = useState<Phase>("boot");
  const [threads, setThreads] = useState<Thread[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [connection, setConnection] = useState<Connection>("dead");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstall | null>(null);
  const [toast, setToast] = useState("");
  const [authMode, setAuthMode] = useState<"token" | "none">("token");
  const activeRef = useRef<string | null>(null);
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    setSettings(loadSettings());
    setInstalled(standalone());
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as unknown as BeforeInstall);
      setCanInstall(true);
    };
    const onInstalled = () => { setInstalled(true); setCanInstall(false); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => { activeRef.current = activeId; }, [activeId]);

  const loadThreads = useCallback(async () => {
    try {
      const data = await api<{ threads: Thread[] }>("/v1/threads");
      setThreads(data.threads);
      setConnection("live");
      return data.threads;
    } catch (error) {
      if ((error as { status?: number }).status === 401) {
        setPhase("locked");
        setConnection("dead");
      } else {
        setConnection("retrying");
      }
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const boot = async () => {
      try {
        const session = await api<{ auth?: string }>("/v1/session");
        const mode = session.auth === "none" ? "none" : "token";
        setAuthMode(mode);
        if (mode === "token" && !getToken()) return setPhase("locked");
        if (cancelled) return;
        setPhase("ready");
        const rows = await loadThreads();
        if (cancelled) return;
        if (new URLSearchParams(location.search).get("new") === "1") {
          history.replaceState({}, "", "/");
          await newThread();
        } else if (rows?.length) setActiveId((current) => current ?? (matchMedia("(min-width: 768px)").matches ? rows[0]!.id : null));
      } catch {
        if (!cancelled) setPhase("locked");
      }
    };
    void boot();
    return () => { cancelled = true; };
  }, [loadThreads]);

  useEffect(() => {
    if (phase !== "ready") return;
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      if (document.hidden) { timer = window.setTimeout(tick, 6000); return; }
      const rows = await loadThreads();
      if (!stopped) {
        if (rows && activeRef.current) {
          const thread = rows.find((t) => t.id === activeRef.current);
          if (thread?.unread) {
            void api(`/v1/threads/${thread.id}/seen`, { method: "POST" }).catch(() => {});
            setThreads((prev) => prev.map((t) => (t.id === thread.id ? { ...t, unread: 0 } : t)));
          }
        }
        timer = window.setTimeout(tick, 3000);
      }
    };
    timer = window.setTimeout(tick, 2000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [phase, loadThreads]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  const open = (id: string) => {
    setActiveId(id);
    setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, unread: 0 } : t)));
    if (history.state?.thread !== id) history.pushState({ thread: id }, "");
  };

  useEffect(() => {
    const onPop = () => setActiveId(typeof history.state?.thread === "string" ? history.state.thread : null);
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const newThread = async () => {
    try {
      const data = await api<{ thread: Thread }>("/v1/threads", { method: "POST", body: "{}" });
      setThreads((prev) => [data.thread, ...prev]);
      open(data.thread.id);
    } catch {
      setToast("Could not create a chat.");
    }
  };

  const patch = (id: string, change: Partial<Thread>) => setThreads((prev) => prev.map((t) => (t.id === id ? { ...t, ...change } : t)));

  const remove = async (id: string) => {
    setThreads((prev) => prev.filter((t) => t.id !== id));
    setActiveId(null);
    history.replaceState({}, "");
    try {
      await api(`/v1/threads/${id}`, { method: "DELETE" });
      setToast("Chat deleted.");
    } catch {
      setToast("Delete failed.");
    }
  };

  const updateSettings = (next: Settings) => { setSettings(next); saveSettings(next); };

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") { setInstalled(true); setCanInstall(false); }
  };

  const lock = () => {
    setToken(null);
    setPhase("locked");
    setThreads([]);
    setActiveId(null);
  };

  const active = threads.find((t) => t.id === activeId) ?? null;

  if (phase === "boot") {
    return <div className="grid min-h-dvh place-items-center bg-background-secondary-default text-caption-1-regular text-text-tertiary">opening…</div>;
  }
  if (phase === "locked") return <Login onDone={() => setPhase("ready")} />;

  return (
    <div className="relative flex h-dvh overflow-hidden bg-background-secondary-default text-text-primary">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60rem_40rem_at_20%_-10%,color-mix(in_oklch,var(--color-accent-400)_12%,transparent),transparent_60%),radial-gradient(50rem_35rem_at_100%_110%,color-mix(in_oklch,var(--color-emerald-400)_9%,transparent),transparent_60%)]" />
      <div className="relative z-10 flex h-full w-full p-0 sm:p-3 md:gap-3">
        <aside className={`hidden h-full w-[350px] shrink-0 overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default/72 shadow-xl backdrop-blur-2xl md:block ${active ? "" : "md:block"}`}>
          <ThreadList threads={threads} activeId={activeId} connection={connection} onOpen={open} onNew={() => void newThread()} onSettings={() => setSettingsOpen(true)} query={query} onQuery={setQuery} authMode={authMode} />
        </aside>

        {!active ? (
          <div className="h-full w-full md:hidden">
            <ThreadList threads={threads} activeId={activeId} connection={connection} onOpen={open} onNew={() => void newThread()} onSettings={() => setSettingsOpen(true)} query={query} onQuery={setQuery} authMode={authMode} />
          </div>
        ) : null}

        {active ? (
          <main className="absolute inset-0 z-20 flex h-full overflow-hidden bg-background-primary-default md:relative md:inset-auto md:z-auto md:flex-1 md:rounded-3xl md:border md:border-border-button-default md:shadow-xl">
            <Chat
              key={active.id}
              thread={active}
              settings={settings}
              onBack={() => { setActiveId(null); history.replaceState({}, ""); }}
              onPatch={(change) => patch(active.id, change)}
              onDelete={() => void remove(active.id)}
              onStreamState={(state) => setConnection(state)}
            />
          </main>
        ) : (
          <main className="hidden min-w-0 flex-1 items-center justify-center rounded-3xl border border-border-button-default bg-background-primary-default/40 md:flex">
            <div className="max-w-sm p-8 text-center">
              <p className="text-title-3-semibold">Pick a chat</p>
              <p className="mt-1 text-body-2-regular text-text-tertiary">Or start a new one. Pi keeps working after you close the tab.</p>
            </div>
          </main>
        )}

        {canInstall && !installed && !active ? (
          <button type="button" onClick={() => void install()} className="fixed bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4rem))] left-1/2 z-30 -translate-x-1/2 rounded-full border border-border-button-default bg-background-primary-default/90 px-4 py-2 text-caption-1-semibold shadow-lg backdrop-blur">
            Install Pi IM
          </button>
        ) : null}

        {toast ? <div className="fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded-full bg-neutral-950 px-4 py-2 text-caption-1-medium text-white shadow-xl">{toast}</div> : null}

        <SettingsDrawer
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          settings={settings}
          onChange={updateSettings}
          onLogout={lock}
          tokenAuth={authMode === "token"}
          canInstall={canInstall}
          installed={installed}
          onInstall={() => void install()}
          ios={ios}
        />
      </div>
    </div>
  );
}
