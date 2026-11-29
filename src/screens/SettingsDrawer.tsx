import { RiAddCircleLine, RiBellLine, RiClipboardLine, RiDownload2Line, RiLogoutBoxRLine, RiSoundModuleLine, RiSparklingLine } from "@remixicon/react";
import { useState } from "react";
import { ThemeToggle } from "@/components/application/theme/theme-toggle";
import { Button } from "@/components/base/buttons/button";
import { Drawer, DrawerBody, DrawerFooter, DrawerHeader } from "@/components/base/drawer/drawer";
import { Switch } from "@/components/base/switch/switch";
import { getToken } from "@app/lib/api";
import type { Settings } from "@app/lib/types";
import { tr, type Lang } from "@app/lib/text";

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
  lang: Lang;
  onLang: (lang: Lang) => void;
}

export function SettingsDrawer({ open, onClose, settings, onChange, onLogout, canInstall, installed, onInstall, ios, tokenAuth, lang, onLang }: SettingsProps) {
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
      <DrawerHeader title="Settings" description="Pi IM runs on this Mac." />
      <DrawerBody>
        <div className="space-y-5">
          <section>
            <p className="mb-2 text-caption-2-semibold uppercase tracking-wider text-text-tertiary">{tr(lang, "Language", "语言")}</p>
            <div className="flex gap-1.5">
              <Button variant={lang === "zh" ? "primary" : "secondary"} size="small" className="flex-1" onClick={() => onLang("zh")}>中文</Button>
              <Button variant={lang === "en" ? "primary" : "secondary"} size="small" className="flex-1" onClick={() => onLang("en")}>English</Button>
            </div>
          </section>
          <section>
            <p className="mb-2 text-caption-2-semibold uppercase tracking-wider text-text-tertiary">{tr(lang, "Appearance", "外观")}</p>
            <div className="flex items-center justify-between rounded-2xl border border-border-button-default p-2.5">
              <span className="text-body-2-regular text-text-primary">Theme</span>
              <ThemeToggle appearance="segmented" size="small" />
            </div>
          </section>

          <section>
            <p className="mb-2 text-caption-2-semibold uppercase tracking-wider text-text-tertiary">Notifications</p>
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border-button-default p-2.5">
                <span className="flex items-center gap-2 text-body-2-regular text-text-primary"><RiBellLine className="size-4 text-text-tertiary" /> Reply alerts</span>
                <Switch isSelected={settings.notify && permission === "granted"} onChange={toggleNotify} aria-label="Reply alerts" />
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border-button-default p-2.5">
                <span className="flex items-center gap-2 text-body-2-regular text-text-primary"><RiSoundModuleLine className="size-4 text-text-tertiary" /> Sound</span>
                <Switch isSelected={settings.sound} onChange={(v) => onChange({ ...settings, sound: v })} aria-label="Sound" />
              </label>
              <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-border-button-default p-2.5">
                <span className="flex items-center gap-2 text-body-2-regular text-text-primary"><RiSparklingLine className="size-4 text-text-tertiary" /> Enter sends</span>
                <Switch isSelected={settings.enterSends} onChange={(v) => onChange({ ...settings, enterSends: v })} aria-label="Enter sends" />
              </label>
              <p className="px-1 text-caption-2-regular leading-relaxed text-text-tertiary">Alerts fire while the app is open. iOS delivers them when Pi IM is installed and running.</p>
            </div>
          </section>

          <section>
            <p className="mb-2 text-caption-2-semibold uppercase tracking-wider text-text-tertiary">Install</p>
            {installed ? (
              <p className="rounded-2xl border border-border-button-default p-2.5 text-caption-1-regular text-text-tertiary">Already installed — you're in standalone mode.</p>
            ) : canInstall ? (
              <Button variant="secondary" className="w-full justify-start" leadingIcon={RiDownload2Line} onClick={onInstall}>Install Pi IM</Button>
            ) : ios ? (
              <p className="rounded-2xl border border-border-button-default p-2.5 text-caption-1-regular leading-relaxed text-text-tertiary">In Safari: <b>Share → Add to Home Screen</b>, then open it from the home screen.</p>
            ) : (
              <p className="rounded-2xl border border-border-button-default p-2.5 text-caption-1-regular leading-relaxed text-text-tertiary">Use your browser menu → <b>Install app</b> / <b>Add to Home Screen</b>.</p>
            )}
          </section>

          <section>
            <p className="mb-2 text-caption-2-semibold uppercase tracking-wider text-text-tertiary">Access</p>
            {tokenAuth ? (
              <div className="space-y-2">
                <Button variant="secondary" className="w-full justify-start" leadingIcon={RiClipboardLine} onClick={() => void copy()}>{copied ? "Token copied" : "Copy device token"}</Button>
                <Button variant="ghost" className="w-full justify-start" leadingIcon={RiLogoutBoxRLine} onClick={onLogout}>Lock this device</Button>
              </div>
            ) : (
              <p className="rounded-2xl border border-border-button-default p-2.5 text-caption-1-regular leading-relaxed text-text-tertiary">No token: reachable only over your Tailscale tailnet.</p>
            )}
          </section>

          <p className="text-caption-2-regular leading-relaxed text-text-tertiary">
            Durable Pi keeps the conversation, queued messages and run checkpoints in SQLite. Close the tab mid-answer — the run resumes on this Mac and the transcript catches up when you return.
          </p>
        </div>
      </DrawerBody>
      <DrawerFooter>
        <Button variant="secondary" onClick={onClose}>Done</Button>
      </DrawerFooter>
    </Drawer>
  );
}
