import { useCallback, useEffect, useRef, useState } from "react";
import { api, getToken, setToken } from "@app/lib/api";
import { defaultSettings, loadSettings, saveSettings } from "@app/lib/store";
import { useT, useLanguage } from "@app/lib/i18n";
import { Chat } from "@app/screens/Chat";
import { Login } from "@app/screens/Login";
import { SettingsDrawer } from "@app/screens/SettingsDrawer";
import { BotRail } from "@app/components/BotRail";
import { AppsPicker } from "@app/components/AppsPicker";
import { PluginHost } from "@app/components/PluginHost";
import type { BotState, TaskMark } from "@app/lib/bot-types";
import { fetchPlugins, type PluginSummary } from "@app/lib/plugin";
import { appToPlugin, fetchApps, type CatalogApp } from "@app/lib/apps";
import type { Settings } from "@app/lib/types";

type Phase = "boot" | "locked" | "ready";
type Connection = "live" | "retrying" | "dead";

interface BeforeInstall { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

function standalone(): boolean {
  return matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

export function App() {
  const [phase, setPhase] = useState<Phase>("boot");
  const [bot, setBot] = useState<BotState>({ id: "bot", title: "Pi", busy: false });
  const [tasks, setTasks] = useState<TaskMark[]>([]);
  const [plugins, setPlugins] = useState<PluginSummary[]>([]);
  const [plugin, setPlugin] = useState<PluginSummary | null>(null);
  const [jumpTo, setJumpTo] = useState<number | null>(null);
  const [rail, setRail] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connection, setConnection] = useState<Connection>("dead");
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const { language: lang, setLanguage } = useLanguage();
  const t = useT();
  const [authMode, setAuthMode] = useState<"token" | "none">("token");
  const [canInstall, setCanInstall] = useState(false);
  const [installed, setInstalled] = useState(false);
  const [installEvent, setInstallEvent] = useState<BeforeInstall | null>(null);
  const [toast, setToast] = useState("");
  const [inject, setInject] = useState({ text: "", n: 0 });
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);

  useEffect(() => {
    setSettings(loadSettings());
    setInstalled(standalone());
    const onPrompt = (event: Event) => { event.preventDefault(); setInstallEvent(event as unknown as BeforeInstall); setCanInstall(true); };
    const onInstalled = () => { setInstalled(true); setCanInstall(false); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => { window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); };
  }, []);

  const loadBot = useCallback(async () => {
    try {
      const data = await api<BotState>("/v1/bot");
      setBot(data);
      setConnection("live");
      return data;
    } catch (error) {
      if ((error as { status?: number }).status === 401) { setPhase("locked"); setConnection("dead"); }
      else setConnection("retrying");
      return null;
    }
  }, []);

  const loadSidebar = useCallback(async () => {
    const [taskData, pluginData] = await Promise.all([
      api<{ tasks: TaskMark[] }>("/v1/bot/markers").catch(() => ({ tasks: [] })),
      fetchPlugins().catch(() => ({ plugins: [] })),
    ]);
    setTasks(taskData.tasks ?? []);
    setPlugins(pluginData.plugins ?? []);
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
        await loadBot();
        if (cancelled) return;
        setPhase("ready");
        void loadSidebar();
      } catch {
        if (!cancelled) setPhase("locked");
      }
    };
    void boot();
    return () => { cancelled = true; };
  }, [loadBot, loadSidebar]);

  useEffect(() => {
    if (phase !== "ready") return;
    let stopped = false;
    let timer = 0;
    const tick = async () => {
      if (!document.hidden) {
        await loadBot();
        await loadSidebar();
      }
      if (!stopped) timer = window.setTimeout(tick, 5000);
    };
    timer = window.setTimeout(tick, 4000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [phase, loadBot, loadSidebar]);

  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 2600); return () => clearTimeout(t); }, [toast]);

  const newTask = async () => {
    setPlugin(null);
    setRail(false);
    setJumpTo(null);
    try {
      await api("/v1/bot/reset", { method: "POST", body: "{}" });
      await loadBot();
      await loadSidebar();
    } catch { setToast("Reset failed"); }
  };

  const openTask = (entryId: number) => { setJumpTo(entryId); setRail(false); };
  const openPlugin = (id: string) => {
    const found = plugins.find((p) => p.id === id);
    if (found) { setPlugin(found); setRail(false); return; }
    void fetchPlugins().then(async (data) => {
      setPlugins(data.plugins);
      const next = data.plugins.find((p) => p.id === id);
      if (next) { setPlugin(next); return; }
      const apps = await fetchApps();
      const app = apps.apps.find((entry) => entry.id === id);
      const shape = app?.installed ? appToPlugin(app) : null;
      if (shape) { setPlugin(shape); setRail(false); }
      else setToast("Plugin not found");
    }).catch(() => setToast("Plugin not found"));
  };
  const openApp = (app: CatalogApp) => {
    const pluginShape = appToPlugin(app);
    if (!pluginShape) return;
    setPlugin(pluginShape);
    setAppsOpen(false);
    setRail(false);
  };
  const updateSettings = (next: Settings) => { setSettings(next); saveSettings(next); };

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === "accepted") { setInstalled(true); setCanInstall(false); }
  };
  const lock = () => { setToken(null); setPhase("locked"); setPlugin(null); setRail(false); setAppsOpen(false); };
  const active = phase === "ready";

  if (phase === "boot") return <div className="grid min-h-dvh place-items-center bg-background-secondary-default text-caption-1-regular text-text-tertiary">opening…</div>;
  if (phase === "locked") return <Login onDone={() => setPhase("ready")} />;

  return (
    <div className="relative flex h-dvh overflow-hidden bg-background-secondary-default text-text-primary">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60rem_40rem_at_20%_-10%,color-mix(in_oklch,var(--color-accent-400)_12%,transparent),transparent_60%),radial-gradient(50rem_35rem_at_100%_110%,color-mix(in_oklch,var(--color-emerald-400)_9%,transparent),transparent_60%)]" />
      <div className="relative z-10 flex h-full w-full p-0 sm:p-3 md:gap-3">
        <aside className="hidden h-full w-[320px] shrink-0 overflow-hidden rounded-3xl border border-border-button-default bg-background-primary-default/72 shadow-xl backdrop-blur-2xl md:block">
          <BotRail bot={bot} tasks={tasks} plugins={plugins} lang={lang} connection={connection} onNewTask={() => void newTask()} onOpenTask={openTask} onOpenPlugin={openPlugin} onOpenApps={() => setAppsOpen(true)} onSettings={() => setSettingsOpen(true)} />
        </aside>

        {rail ? (
          <div className="absolute inset-0 z-30 bg-background-primary-default md:hidden">
            <BotRail bot={bot} tasks={tasks} plugins={plugins} lang={lang} connection={connection} onNewTask={() => void newTask()} onOpenTask={openTask} onOpenPlugin={openPlugin} onOpenApps={() => setAppsOpen(true)} onSettings={() => setSettingsOpen(true)} onClose={() => setRail(false)} />
          </div>
        ) : null}

        <main className="relative flex h-full min-w-0 flex-1 overflow-hidden bg-background-primary-default md:rounded-3xl md:border md:border-border-button-default md:shadow-xl">
          {active ? (
            <Chat
              bot={bot}
              settings={settings}
              lang={lang}
              plugins={plugins}
              jumpTo={jumpTo}
              onNewTask={() => void newTask()}
              onOpenRail={() => setRail(true)}
              onOpenPlugin={openPlugin}
              onStreamState={setConnection}
              onPatch={(patch) => setBot((prev) => ({ ...prev, ...patch }))}
              inject={inject}
            />
          ) : null}
        </main>

        {canInstall && !installed ? (
          <button type="button" onClick={() => void install()} className="fixed bottom-[max(4.75rem,calc(env(safe-area-inset-bottom)+4rem))] left-1/2 z-30 -translate-x-1/2 rounded-full border border-border-button-default bg-background-primary-default/90 px-4 py-2 text-caption-1-semibold shadow-lg backdrop-blur">
            {lang === "zh" ? "安装 Pi IM" : "Install Pi IM"}
          </button>
        ) : null}
        {toast ? <div className="fixed left-1/2 top-5 z-50 -translate-x-1/2 rounded-full bg-neutral-950 px-4 py-2 text-caption-1-medium text-white shadow-xl">{toast}</div> : null}

        {plugin ? (
          <PluginHost
            plugin={plugin}
            lang={lang}
            theme={document.documentElement.classList.contains("dark") ? "dark" : "light"}
            labels={{ loading: t("plugin.loading"), error: t("plugin.error"), retry: t("plugin.retry"), close: t("plugin.close") }}
            onClose={() => setPlugin(null)}
            onSay={(text) => setInject((prev) => ({ text, n: prev.n + 1 }))}
          />
        ) : null}

        <AppsPicker open={appsOpen} onClose={() => setAppsOpen(false)} onOpen={openApp} />

        <SettingsDrawer
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          settings={settings}
          onChange={updateSettings}
          onLogout={lock}
          canInstall={canInstall}
          installed={installed}
          onInstall={() => void install()}
          ios={ios}
          tokenAuth={authMode === "token"}
        />
      </div>
    </div>
  );
}
