export type Lang = "zh" | "en";

export function currentLang(): Lang {
  try {
    const saved = localStorage.getItem("pi-im-lang");
    if (saved === "zh" || saved === "en") return saved;
    return navigator.language.toLowerCase().startsWith("zh") ? "zh" : "en";
  } catch {
    return "en";
  }
}

export function tr(lang: Lang, en: string, zh: string): string {
  return lang === "zh" ? zh : en;
}

export function pick(lang: Lang, value: { en: string; zh: string } | string | undefined): string {
  if (!value) return "";
  if (typeof value === "string") return value;
  return value[lang] || value.en;
}
