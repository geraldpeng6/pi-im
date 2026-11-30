import { BotIcon, CircleAlertIcon, CirclePlusIcon, LockIcon, PaperclipIcon, SettingsIcon } from "@app/components/KubaiIcon";
import { Avatar } from "@/components/base/avatar/avatar";
import { Button } from "@/components/base/buttons/button";
import { IconButton } from "@/components/base/buttons/icon-button";
import { Counter } from "@/components/base/badges/counter";
import { SearchField } from "@/components/base/search-field/search-field";
import { clock, hueStyle, initials } from "@app/lib/store";
import { useT } from "@app/lib/i18n";
import { cx } from "@/utils/cx";
import type { Thread } from "@app/lib/types";

interface ThreadListProps {
  threads: Thread[];
  activeId: string | null;
  connection: "live" | "retrying" | "dead";
  onOpen: (id: string) => void;
  onNew: () => void;
  onSettings: () => void;
  query: string;
  onQuery: (value: string) => void;
  authMode: "token" | "none";
}

export function ThreadList({ threads, activeId, connection, onOpen, onNew, onSettings, query, onQuery, authMode }: ThreadListProps) {
  const t = useT();
  const term = query.trim().toLowerCase();
  const shown = term ? threads.filter((t) => `${t.title} ${t.preview}`.toLowerCase().includes(term)) : threads;
  const unread = threads.reduce((sum, t) => sum + t.unread, 0);

  return (
    <section className="flex h-full min-h-0 w-full flex-col">
      <header className="px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="grid size-10 place-items-center rounded-2xl bg-neutral-950 text-white shadow-lg dark:bg-white dark:text-neutral-950">
              <PiMark className="size-6" />
            </span>
            <div>
              <h1 className="flex items-center gap-1.5 text-title-2-semibold tracking-tight text-text-primary">Pi
                {unread ? <Counter color="primary">{unread > 99 ? "99+" : unread}</Counter> : null}
              </h1>
              <p className="flex items-center gap-1 text-caption-2-regular text-text-tertiary">
                <span className={cx("size-1.5 rounded-full", connection === "live" ? "bg-emerald-500" : connection === "retrying" ? "bg-amber-500 animate-pulse" : "bg-red-500")} />
                {connection === "live" ? t("threadList.live") : connection === "retrying" ? t("threadList.retrying") : t("threadList.offline")}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <IconButton aria-label={t("threadList.newChat")} icon={CirclePlusIcon} onClick={onNew} />
            <IconButton aria-label={t("threadList.settings")} icon={SettingsIcon} onClick={onSettings} className="" />
          </div>
        </div>
        <SearchField aria-label={t("threadList.search")} placeholder={t("threadList.search")} value={query} onChange={onQuery} />
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {!threads.length ? (
          <div className="mx-2 mt-6 rounded-3xl border border-dashed border-border-button-default p-6 text-center">
            <p className="text-body-2-semibold text-text-primary">{t("threadList.noChats")}</p>
            <p className="mt-1 text-caption-1-regular text-text-tertiary">{t("threadList.noChatsHint")}</p>
            <Button className="mt-3" size="small" onClick={onNew} leadingIcon={CirclePlusIcon}>{t("threadList.newChat")}</Button>
          </div>
        ) : null}
        {term && !shown.length && threads.length ? <p className="px-3 py-6 text-center text-caption-1-regular text-text-tertiary">{t("threadList.noMatches", { query })}</p> : null}

        {shown.map((thread) => (
          <button
            key={thread.id}
            type="button"
            onClick={() => onOpen(thread.id)}
            className={cx(
              "group mb-0.5 flex w-full items-center gap-3 rounded-2xl px-2.5 py-2.5 text-left transition-colors",
              activeId === thread.id ? "bg-background-primary-default shadow-sm ring-1 ring-border-button-default" : "hover:bg-background-primary-default/70",
            )}
          >
            <div className="relative shrink-0">
              <Avatar size="lg" initials={initials(thread.title)} style={hueStyle(thread.hue)} className="size-11 text-body-2-semibold" />
              {thread.busy ? <span className="absolute -bottom-0.5 -right-0.5 size-3.5 rounded-full border-2 border-background-primary-default bg-emerald-500"><span className="block size-full animate-ping rounded-full bg-emerald-500/60" /></span> : null}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1">
                {activeId === thread.id ? <BotIcon className="size-3 shrink-0" animated="bob" /> : null}
                <span className={cx("min-w-0 flex-1 truncate text-body-2-semibold", thread.unread ? "text-text-primary" : "text-text-primary")}>{thread.title}</span>
                {thread.pinned ? <PaperclipIcon className="size-3 shrink-0 text-text-quaternary" /> : null}
                <span className="shrink-0 text-caption-2-regular text-text-tertiary">{clock(thread.lastAt)}</span>
              </div>
              <div className="flex items-center gap-1.5">
                {thread.failure && !thread.busy ? <CircleAlertIcon className="size-3 shrink-0 text-amber-500" animated="shake" /> : null}
                <span className={cx("min-w-0 flex-1 truncate text-caption-1-regular", thread.unread ? "font-medium text-text-secondary" : "text-text-tertiary")}>
                  {thread.preview || t("threadList.noMessages")}
                </span>
                {thread.unread ? <Counter color="primary" className="shrink-0">{thread.unread > 99 ? "99+" : thread.unread}</Counter> : null}
              </div>
            </div>
          </button>
        ))}
      </div>

      <footer className="flex items-center justify-between border-t border-border-button-default/60 px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-caption-2-regular text-text-tertiary">
        <span className="inline-flex items-center gap-1"><LockIcon className="size-3.5" /> {t("threadList.local")} · {authMode === "none" ? t("threadList.tailnetOnly") : t("threadList.bearerToken")}</span>
        <button type="button" onClick={onSettings} className="hidden items-center gap-1 hover:text-text-secondary sm:inline-flex"><SettingsIcon className="size-3.5" /> {t("threadList.footerSettings")}</button>
      </footer>
    </section>
  );
}

export function PiMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden>
      <path d="M5 5.5h9.2a4.3 4.3 0 1 1 0 8.6H9.4V19H5V5.5Zm4.4 3.6v1.4h4.6a0.7 0.7 0 1 0 0-1.4H9.4Z" fill="currentColor" />
      <circle cx="18.6" cy="17.2" r="1.4" fill="currentColor" />
    </svg>
  );
}
