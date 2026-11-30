import { AppearanceIcon, BellIcon, ChevronRightIcon, CircleCheckIcon, DownloadIcon, FileTextIcon, GlobeIcon, InfoIcon, LockIcon, SendIcon } from "@app/components/KubaiIcon";
import { useState } from "react";
import { ThemeToggle } from "@/components/application/theme/theme-toggle";
import { Button } from "@/components/base/buttons/button";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { SegmentedControl, SegmentedControlItem } from "@/components/base/segmented-control/segmented-control";
import { Switch } from "@/components/base/switch/switch";
import { getToken } from "@app/lib/api";
import { useLanguage, useT } from "@app/lib/i18n";
import type { Settings } from "@app/lib/types";


interface SettingsProps {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onChange: (settings: Settings) => void;
  onLogout: () => void;
  canInstall: boolean;
  installed: boolean;
  onInstall: () => void;
  ios: boolean;
  tokenAuth: boolean;
}

export function SettingsDrawer({ open, onClose, settings, onChange, onLogout, canInstall, installed, onInstall, ios, tokenAuth }: SettingsProps) {
  const t = useT();
  const { language, setLanguage } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [permission, setPermission] = useState(typeof Notification !== "undefined" ? Notification.permission : "denied");

  const toggleNotify = async (on: boolean) => {
    if (on && typeof Notification !== "undefined" && Notification.permission === "default") {
      const result = await Notification.requestPermission();
      setPermission(result);
      onChange({ ...settings, notify: result === "granted" });
    } else {
      onChange({ ...settings, notify: on });
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(getToken() ?? "");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  return (
    <Drawer isOpen={open} onOpenChange={(v) => !v && onClose()} placement="end" size="sm">
      <DrawerHeader title={t("settings.title")} description={t("settings.description")} />
      <DrawerBody>
        <div className="space-y-5">
          <section>
            <p className="mb-2 flex items-center gap-1.5 text-caption-2-semibold uppercase tracking-wider text-text-tertiary"><AppearanceIcon className="size-3.5" /> {t("settings.appearance")}</p>
            <div className="flex items-center justify-between rounded-2xl border border-border-button-default p-2.5">
              <span className="flex items-center gap-2 text-body-2-regular text-text-primary"><AppearanceIcon className="size-4 text-text-tertiary" /> {t("settings.theme")}</span>
              <ThemeToggle appearance="segmented" size="small" />
            </div>
            <div className="mt-2 flex items-center justify-between rounded-2xl border border-border-button-default p-2.5">
              <span className="flex items-center gap-2 text-body-2-regular text-text-primary"><GlobeIcon className="size-4 text-text-tertiary" /> {t("language.label")}</span>
              <SegmentedControl
                aria-label={t("language.label")}
                selectedKeys={new Set([language])}
                onSelectionChange={(keys) => {
                  const [next] = [...keys];
                  if (next === "zh" || next === "en") setLanguage(next);
                }}
              >
                <SegmentedControlItem id="zh">{t("language.zh")}</SegmentedControlItem>
                <SegmentedControlItem id="en">{t("language.en")}</SegmentedControlItem>
              </SegmentedControl>
            </div>
          </section>

          <section>
            <p className="mb-2 flex items-center gap-1.5 text-caption-2-semibold uppercase tracking-wider text-text-tertiary"><BellIcon className="size-3.5" /> {t("settings.notifications")}</p>
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border-button-default p-2.5">
                <span className="flex items-center gap-2 text-body-2-regular text-text-primary"><BellIcon className="size-4 text-text-tertiary" animated="shake" /> {t("settings.replyAlerts")}</span>
                <Switch isSelected={settings.notify && permission === "granted"} onChange={toggleNotify} aria-label={t("settings.replyAlerts")} />
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border-button-default p-2.5">
                <span className="flex items-center gap-2 text-body-2-regular text-text-primary"><BellIcon className="size-4 text-text-tertiary" /> {t("settings.sound")}</span>
                <Switch isSelected={settings.sound} onChange={(v) => onChange({ ...settings, sound: v })} aria-label={t("settings.sound")} />
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border-button-default p-2.5">
                <span className="flex items-center gap-2 text-body-2-regular text-text-primary"><SendIcon className="size-4 text-text-tertiary" /> {t("settings.enterSends")}</span>
                <Switch isSelected={settings.enterSends} onChange={(v) => onChange({ ...settings, enterSends: v })} aria-label={t("settings.enterSends")} />
              </label>
              <p className="flex gap-1.5 px-1 text-caption-2-regular leading-relaxed text-text-tertiary"><InfoIcon className="mt-0.5 size-3.5 shrink-0" /> {t("settings.alertsHelp")}</p>
            </div>
          </section>

          <section>
            <p className="mb-2 flex items-center gap-1.5 text-caption-2-semibold uppercase tracking-wider text-text-tertiary"><DownloadIcon className="size-3.5" /> {t("settings.install")}</p>
            {installed ? (
              <p className="flex gap-1.5 rounded-2xl border border-border-button-default p-2.5 text-caption-1-regular text-text-tertiary"><CircleCheckIcon className="mt-0.5 size-3.5 shrink-0" /> {t("settings.installed")}</p>
            ) : canInstall ? (
              <Button variant="secondary" className="w-full justify-start" leadingIcon={DownloadIcon} onClick={onInstall}>{t("settings.installAction")}</Button>
            ) : ios ? (
              <p className="flex gap-1.5 rounded-2xl border border-border-button-default p-2.5 text-caption-1-regular leading-relaxed text-text-tertiary"><InfoIcon className="mt-0.5 size-3.5 shrink-0" /> <span>{t("settings.iosBefore")} <b>{t("settings.iosBold")}</b>{t("settings.iosAfter")}</span></p>
            ) : (
              <p className="flex gap-1.5 rounded-2xl border border-border-button-default p-2.5 text-caption-1-regular leading-relaxed text-text-tertiary"><InfoIcon className="mt-0.5 size-3.5 shrink-0" /> <span>{t("settings.browserBefore")} <b>{t("settings.browserFirst")}</b> {t("settings.browserMiddle")} <b>{t("settings.browserSecond")}</b>{t("settings.browserAfter")}</span></p>
            )}
          </section>

          <section>
            <p className="mb-2 flex items-center gap-1.5 text-caption-2-semibold uppercase tracking-wider text-text-tertiary"><LockIcon className="size-3.5" /> {t("settings.access")}</p>
            {tokenAuth ? (
              <div className="space-y-2">
                <Button variant="secondary" className="w-full justify-start" leadingIcon={FileTextIcon} onClick={() => void copy()}>{copied ? t("settings.tokenCopied") : t("settings.copyToken")}</Button>
                <Button variant="ghost" className="w-full justify-start" leadingIcon={ChevronRightIcon} onClick={onLogout}>{t("settings.lock")}</Button>
              </div>
            ) : (
              <p className="flex gap-1.5 rounded-2xl border border-border-button-default p-2.5 text-caption-1-regular leading-relaxed text-text-tertiary"><InfoIcon className="mt-0.5 size-3.5 shrink-0" /> {t("settings.noToken")}</p>
            )}
          </section>

          <p className="flex gap-1.5 text-caption-2-regular leading-relaxed text-text-tertiary">
            <InfoIcon className="mt-0.5 size-3.5 shrink-0" /> {t("settings.durableHelp")}
          </p>
        </div>
      </DrawerBody>
      <DrawerFooter>
        <Button variant="secondary" leadingIcon={CircleCheckIcon} onClick={onClose}>{t("settings.done")}</Button>
      </DrawerFooter>
    </Drawer>
  );
}
