import "@fontsource-variable/inter";
import "@/styles/globals.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@app/App";
import { applyTheme, THEME_STORAGE_KEY } from "@/components/application/theme/theme-toggle";

document.documentElement.style.setProperty("--font-inter", "Inter Variable");
try { if (!localStorage.getItem(THEME_STORAGE_KEY)) applyTheme(matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); } catch {}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}
