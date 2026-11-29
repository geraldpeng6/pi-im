import { RiArrowRightLine, RiClipboardLine, RiLock2Line } from "@remixicon/react";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/base/buttons/button";
import { Input } from "@/components/base/input/input";
import { api, setToken } from "@app/lib/api";
import { PiMark } from "@app/screens/ThreadList";
import { cx } from "@/utils/cx";

export function Login({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const token = value.trim();
    if (!token || busy) return;
    setBusy(true);
    setError("");
    setToken(token);
    try {
      await api("/v1/session");
      onDone();
    } catch (err) {
      setToken(null);
      setError((err as Error).message || "Could not reach the agent.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center bg-background-secondary-default px-5 py-10">
      <form onSubmit={submit} className={cx("w-full max-w-sm rounded-3xl border border-border-button-default bg-background-primary-default p-6 shadow-xl", busy && "opacity-80")}>
        <div className="mb-6 flex items-center gap-3">
          <span className="grid size-11 place-items-center rounded-2xl bg-neutral-950 text-white dark:bg-white dark:text-neutral-950"><PiMark className="size-6" /></span>
          <div>
            <h1 className="text-title-2-semibold text-text-primary">Pi IM</h1>
            <p className="text-caption-1-regular text-text-tertiary">Sign in to your Mac</p>
          </div>
        </div>

        <label className="mb-1.5 block text-caption-1-semibold text-text-secondary" htmlFor="token">Device token</label>
        <Input
          id="token"
          type="password"
          value={value}
          onChange={setValue}
          placeholder="Paste the token printed by the server"
          autoFocus
          autoComplete="current-password"
        />
        <p className="mt-1.5 text-caption-2-regular leading-relaxed text-text-tertiary">
          It is in <code className="rounded bg-background-secondary-default px-1 py-px font-mono">data/token</code> on the Mac, or printed when the server starts. The token never leaves this device.
        </p>
        {error ? <p className="mt-2 text-caption-1-regular text-red-500">{error}</p> : null}

        <Button type="submit" variant="primary" className="mt-5 w-full" disabled={!value.trim() || busy} leadingIcon={RiLock2Line} trailingIcon={RiArrowRightLine}>
          {busy ? "Checking…" : "Unlock"}
        </Button>
        <button
          type="button"
          className="mt-3 inline-flex w-full items-center justify-center gap-1 text-caption-2-regular text-text-tertiary hover:text-text-secondary"
          onClick={() => void navigator.clipboard?.readText().then((text) => setValue(text.trim())).catch(() => undefined)}
        >
          <RiClipboardLine className="size-3.5" /> paste from clipboard
        </button>
      </form>
    </main>
  );
}
