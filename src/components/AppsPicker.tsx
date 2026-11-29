import {
  RiAppStoreLine,
  RiDeleteBin6Line,
  RiDownload2Line,
  RiErrorWarningLine,
  RiPlayLine,
  RiRefreshLine,
  RiStopLine,
  RiTerminalBoxLine,
} from "@remixicon/react";
import { useEffect, useState } from "react";
import { Button } from "@/components/base/buttons/button";
import { Chip, type ChipColor } from "@/components/base/badges/chip";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { AlertDialog, Modal, ModalBody, ModalFooter, ModalHeader } from "@/components/base/modal/modal";
import { Spinner } from "@/components/base/spinner/spinner";
import { Switch } from "@/components/base/switch/switch";
import { deleteApp, fetchAppLogs, fetchAppStatus, fetchApps, installApp, startApp, stopApp } from "@app/lib/apps";
import type { AppCall, AppStatus, CatalogApp, InstalledApp } from "@app/lib/apps";
import { useLanguage, useT } from "@app/lib/i18n";
import { pick } from "@app/lib/text";

export interface AppsPickerProps {
  open: boolean;
  onClose: () => void;
  /** Open an installed app; it must be running or stopped with a port. */
  onOpen: (app: CatalogApp) => void;
}

const STATUS_CHIP: Record<AppStatus, { color: ChipColor; key: "apps.running" | "apps.stopped" | "apps.failed" | "apps.installing" }> = {
  running: { color: "lime", key: "apps.running" },
  stopped: { color: "neutral", key: "apps.stopped" },
  failed: { color: "rose", key: "apps.failed" },
  installing: { color: "yellow", key: "apps.installing" },
};

/** Catalog store for Docker-backed app UIs; installing and starting stay on this sheet. */
export function AppsPicker({ open, onClose, onOpen }: AppsPickerProps) {
  const t = useT();
  const { language } = useLanguage();
  const [apps, setApps] = useState<CatalogApp[] | null>(null);
  const [failures, setFailures] = useState<{ id: string; message: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState<CatalogApp | null>(null);
  const [removeData, setRemoveData] = useState(false);
  const [logsFor, setLogsFor] = useState<CatalogApp | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setFailed(false);
    fetchApps()
      .then((data) => {
        if (!live) return;
        setApps(data.apps);
        setFailures(data.failures ?? []);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [open, nonce]);

  if (!open) return null;

  const patch = (id: string, installed: InstalledApp | undefined) => {
    setApps((list) => list?.map((app) => (app.id === id ? { ...app, installed } : app)) ?? list);
  };

  const reloadOne = async (id: string, fallback: InstalledApp | undefined) => {
    const status = await fetchAppStatus(id);
    if (status.ok) {
      patch(id, status.value);
      if (status.value.status === "failed" && status.value.error) setErrors((prev) => ({ ...prev, [id]: status.value.error ?? "" }));
    } else {
      patch(id, fallback);
    }
  };

  const mutate = async (app: CatalogApp, action: () => Promise<AppCall<InstalledApp>>, optimistic?: AppStatus) => {
    setBusy((prev) => ({ ...prev, [app.id]: true }));
    setErrors((prev) => ({ ...prev, [app.id]: "" }));
    if (optimistic) patch(app.id, { id: app.id, port: app.installed?.port ?? 0, status: optimistic });
    const reply = await action();
    setBusy((prev) => ({ ...prev, [app.id]: false }));
    if (!reply.ok) {
      setErrors((prev) => ({ ...prev, [app.id]: reply.error.message }));
      await reloadOne(app.id, app.installed);
      return;
    }
    patch(app.id, reply.value);
    if (reply.value.status === "failed" && reply.value.error) {
      setErrors((prev) => ({ ...prev, [app.id]: reply.value.error ?? "" }));
    }
  };

  const uninstall = async () => {
    if (!confirming) return;
    const app = confirming;
    setErrors((prev) => ({ ...prev, [app.id]: "" }));
    const reply = await deleteApp(app.id, removeData);
    setConfirming(null);
    if (!reply.ok) {
      setErrors((prev) => ({ ...prev, [app.id]: reply.error.message }));
      await reloadOne(app.id, app.installed);
      return;
    }
    patch(app.id, undefined);
  };

  const installLabel = (app: CatalogApp) => {
    if (busy[app.id] || app.installed?.status === "installing") {
      return (
        <span className="flex items-center gap-1.5">
          <Spinner className="size-3.5" />
          {t("apps.installing")}
        </span>
      );
    }
    return t("apps.install");
  };

  return (
    <>
      <Modal isOpen onOpenChange={(value) => !value && onClose()} size="lg">
        <ModalHeader title={t("apps.title")} description={t("apps.description")} icon={RiAppStoreLine} closeLabel={t("apps.close")} />
        <ModalBody className="min-h-24">
          {failed ? (
            <div className="flex flex-col items-center gap-2 p-4 text-center">
              <p className="text-body-2-regular text-text-secondary">{t("apps.error")}</p>
              <Button size="small" variant="secondary" onClick={() => setNonce((value) => value + 1)}>
                {t("apps.retry")}
              </Button>
            </div>
          ) : !apps ? (
            <div className="grid place-items-center p-6">
              <Spinner />
            </div>
          ) : apps.length === 0 ? (
            <p className="p-4 text-center text-body-2-regular text-text-tertiary">{t("apps.empty")}</p>
          ) : (
            <>
              {location.protocol === "https:" ? (
                <p className="mb-2 rounded-xl border border-border-button-default p-2 text-caption-1-regular text-text-tertiary">{t("apps.httpsHint")}</p>
              ) : null}
              {failures.length ? (
                <ul className="mb-2 rounded-xl border border-border-error-default p-2 text-caption-1-regular text-text-error-primary">
                  {failures.map((failure) => (
                    <li key={failure.id} className="flex items-start gap-1.5">
                      <RiErrorWarningLine className="mt-0.5 size-3.5 shrink-0" />
                      <span className="min-w-0 break-words">
                        <bdi>{failure.id}</bdi> · {failure.message}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <ul className="flex flex-col gap-2">
                {apps.map((app) => {
                  const status = app.installed?.status;
                  const chip = status ? STATUS_CHIP[status] : undefined;
                  const working = Boolean(busy[app.id]);
                  const installing = working || status === "installing";
                  return (
                    <li key={app.id} className="rounded-2xl border border-border-button-default p-3">
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-background-secondary-default text-text-secondary">
                          {app.icon ? <img src={app.icon} alt="" className="size-5 rounded" /> : <RiAppStoreLine className="size-4" />}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 truncate text-body-2-medium text-text-primary">{pick(language, app.name)}</span>
                            {chip && status ? (
                              <Chip variant="caption" color={chip.color}>
                                {t(chip.key)}
                              </Chip>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-caption-1-regular text-text-tertiary">{pick(language, app.description)}</p>
                          {errors[app.id] || app.installed?.error ? (
                            <p className="mt-1 break-words text-caption-1-regular text-text-error-primary">{errors[app.id] || app.installed?.error}</p>
                          ) : null}

                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            {status === "running" ? (
                              <>
                                <Button size="small" className="h-11" leadingIcon={RiAppStoreLine} onClick={() => onOpen(app)}>
                                  {t("apps.open")}
                                </Button>
                                <Button size="small" variant="secondary" className="h-11" leadingIcon={RiTerminalBoxLine} onClick={() => setLogsFor(app)}>
                                  {t("apps.logs")}
                                </Button>
                                <Button size="small" variant="secondary" className="h-11" leadingIcon={RiStopLine} disabled={working} onClick={() => void mutate(app, () => stopApp(app.id))}>
                                  {t("apps.stop")}
                                </Button>
                              </>
                            ) : status === "stopped" ? (
                              <>
                                <Button size="small" variant="secondary" className="h-11" leadingIcon={RiPlayLine} disabled={working} onClick={() => void mutate(app, () => startApp(app.id))}>
                                  {t("apps.start")}
                                </Button>
                                <Button size="small" variant="secondary" className="h-11" leadingIcon={RiTerminalBoxLine} onClick={() => setLogsFor(app)}>
                                  {t("apps.logs")}
                                </Button>
                              </>
                            ) : status === "failed" ? (
                              <>
                                <Button size="small" variant="secondary" className="h-11" leadingIcon={RiRefreshLine} disabled={working} onClick={() => void mutate(app, () => installApp(app.id), "installing")}>
                                  {t("apps.retry")}
                                </Button>
                                <Button size="small" variant="secondary" className="h-11" leadingIcon={RiTerminalBoxLine} onClick={() => setLogsFor(app)}>
                                  {t("apps.logs")}
                                </Button>
                              </>
                            ) : (
                              <Button size="small" className="h-11" leadingIcon={RiDownload2Line} disabled={installing} onClick={() => void mutate(app, () => installApp(app.id), "installing")}>
                                {installLabel(app)}
                              </Button>
                            )}
                            {status ? (
                              <Button
                                size="small"
                                variant="ghost"
                                className="h-11"
                                leadingIcon={RiDeleteBin6Line}
                                disabled={working}
                                onClick={() => {
                                  setRemoveData(false);
                                  setConfirming(app);
                                }}
                              >
                                {t("apps.uninstall")}
                              </Button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </ModalBody>
        <ModalFooter>
          <Button size="small" variant="secondary" leadingIcon={RiRefreshLine} onClick={() => setNonce((value) => value + 1)}>
            {t("apps.refresh")}
          </Button>
        </ModalFooter>
      </Modal>

      <AlertDialog
        isOpen={Boolean(confirming)}
        onOpenChange={(value) => !value && setConfirming(null)}
        title={confirming ? t("apps.uninstallTitle", { name: pick(language, confirming.name) }) : ""}
        description={t("apps.uninstallBody")}
        confirmLabel={t("apps.uninstall")}
        cancelLabel={t("apps.cancel")}
        onConfirm={uninstall}
      >
        <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border-button-default p-2.5">
          <span className="text-body-2-regular text-text-primary">{t("apps.removeData")}</span>
          <Switch isSelected={removeData} onChange={setRemoveData} aria-label={t("apps.removeData")} />
        </label>
      </AlertDialog>

      {logsFor ? <AppLogs app={logsFor} onClose={() => setLogsFor(null)} /> : null}
    </>
  );
}

function AppLogs({ app, onClose }: { app: CatalogApp; onClose: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const [logs, setLogs] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    setLogs(null);
    fetchAppLogs(app.id)
      .then((reply) => {
        if (!live) return;
        if (reply.ok) setLogs(reply.value);
        else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [app.id, nonce]);

  return (
    <Drawer isOpen onOpenChange={(value) => !value && onClose()} placement="end" size="lg" aria-label={t("apps.logsTitle", { name: pick(language, app.name) })}>
      <DrawerHeader title={t("apps.logsTitle", { name: pick(language, app.name) })} />
      <DrawerBody className="p-0">
        {failed ? (
          <div className="flex flex-col items-center gap-2 p-6 text-center">
            <p className="text-body-2-regular text-text-secondary">{t("apps.logsError")}</p>
            <Button size="small" variant="secondary" onClick={() => setNonce((value) => value + 1)}>
              {t("apps.retry")}
            </Button>
          </div>
        ) : logs === null ? (
          <div className="grid place-items-center p-6">
            <Spinner />
          </div>
        ) : (
          <pre className="min-h-full overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-caption-1-regular text-text-secondary" dir="ltr">
            {logs.trim() || t("apps.logsEmpty")}
          </pre>
        )}
      </DrawerBody>
      <DrawerFooter>
        <Button size="small" variant="secondary" leadingIcon={RiRefreshLine} onClick={() => setNonce((value) => value + 1)}>
          {t("apps.refresh")}
        </Button>
      </DrawerFooter>
    </Drawer>
  );
}
