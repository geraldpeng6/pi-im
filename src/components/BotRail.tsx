import { BotIcon, CirclePlusIcon, PaperclipIcon, SettingsIcon, StoreIcon } from "@app/components/KubaiIcon";
import { Button } from "@/components/base/buttons/button";
import { IconButton } from "@/components/base/buttons/icon-button";
import { pick, tr, type Lang } from "@app/lib/text";
import { useT } from "@app/lib/i18n";
import { cx } from "@/utils/cx";
import type { BotState, TaskMark } from "@app/lib/bot-types";
import type { PluginSummary } from "@app/lib/plugin";

interface BotRailProps {
  bot: BotState;
  tasks: TaskMark[];
  plugins: PluginSummary[];
  lang: Lang;
  connection: "live" | "retrying" | "dead";
  onNewTask: () => void;
  onOpenApps: () => void;
  onOpenTask: (entryId: number) => void;
  onOpenPlugin: (id: string) => void;
  onSettings: () => void;
  onClose?: () => void;
}

export function BotRail({ bot, tasks, plugins, lang, connection, onNewTask, onOpenTask, onOpenPlugin, onOpenApps, onSettings, onClose }: BotRailProps) {
  const t = useT();
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <header className="px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"><BotIcon className="size-7" animated="bob" /></span>
          <div className="min-w-0 flex-1">
            <h1 className="text-title-2-semibold tracking-tight text-text-primary">Pi</h1>
            <p className="flex items-center gap-1.5 text-caption-2-regular text-text-tertiary">
              <span className={cx("size-1.5 rounded-full", connection === "live" ? "bg-emerald-500" : connection === "retrying" ? "bg-amber-500 animate-pulse" : "bg-red-500")} />
              {bot.busy ? tr(lang, "working", "工作中") : tr(lang, "durable bot · this Mac", "持久 bot · 本机")}
            </p>
          </div>
          <IconButton aria-label={tr(lang, "Settings", "设置")} icon={SettingsIcon} onClick={onSettings} />
          {onClose ? <IconButton aria-label={tr(lang, "Close", "关闭")} icon={CirclePlusIcon} className="rotate-45 md:hidden" onClick={onClose} /> : null}
        </div>
        <Button variant="primary" className="mt-4 w-full justify-center" leadingIcon={CirclePlusIcon} onClick={onNewTask}>{tr(lang, "New task", "新任务")}</Button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <p className="px-2 pb-1 pt-2 text-caption-2-semibold uppercase tracking-wider text-text-tertiary">{tr(lang, "Tasks", "任务")}</p>
        {!tasks.length ? <p className="px-2 py-1 text-caption-1-regular text-text-tertiary">{tr(lang, "One continuous chat. A new task starts a fresh context.", "一个连续对话；新任务会开启新上下文。")}</p> : null}
        {tasks.slice(0, 12).map((task) => (
          <button key={task.id} type="button" onClick={() => onOpenTask(task.id)} className="mb-0.5 flex w-full items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-background-secondary-default">
            <PaperclipIcon className="size-3.5 shrink-0 text-text-quaternary" />
            <span className="min-w-0 flex-1 truncate text-caption-1-regular text-text-secondary">{task.title}</span>
            <span className="shrink-0 text-caption-2-regular text-text-tertiary">{new Date(task.at || Date.now()).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
          </button>
        ))}

        <p className="px-2 pb-1 pt-4 text-caption-2-semibold uppercase tracking-wider text-text-tertiary">{tr(lang, "Plugins", "插件")}</p>
        {!plugins.length ? <p className="px-2 py-1 text-caption-1-regular text-text-tertiary">{tr(lang, "Drop a folder in plugins/ to add one.", "把插件放进 plugins/ 即可添加。")}</p> : null}
        {plugins.map((plugin) => (
          <button key={plugin.id} type="button" onClick={() => onOpenPlugin(plugin.id)} className="mb-0.5 flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-background-secondary-default">
            <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-background-secondary-default text-text-secondary">
              {plugin.icon ? <img src={`/plugins/${plugin.id}/${plugin.icon}`} alt="" className="size-4" /> : <BotIcon className="size-4" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-caption-1-semibold text-text-primary">{pick(lang, plugin.name)}</span>
              <span className="block truncate text-caption-2-regular text-text-tertiary">{pick(lang, plugin.description)}</span>
            </span>
          </button>
        ))}

        <p className="px-2 pb-1 pt-4 text-caption-2-semibold uppercase tracking-wider text-text-tertiary">{t("apps.title")}</p>
        <button type="button" onClick={onOpenApps} className="mb-0.5 flex min-h-11 w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left hover:bg-background-secondary-default">
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-background-secondary-default text-text-secondary">
            <StoreIcon className="size-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-caption-1-semibold text-text-primary">{t("apps.store")}</span>
            <span className="block truncate text-caption-2-regular text-text-tertiary">{t("apps.storeHint")}</span>
          </span>
        </button>
      </div>

      <footer className="flex items-center justify-between border-t border-border-button-default/60 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-caption-2-regular text-text-tertiary">
        <span>{tr(lang, "durable · survives restarts", "持久 · 重启不丢")}</span>
        <button type="button" onClick={onSettings} className="inline-flex items-center gap-1 hover:text-text-secondary"><SettingsIcon className="size-3.5" /> {tr(lang, "settings", "设置")}</button>
      </footer>
    </div>
  );
}
