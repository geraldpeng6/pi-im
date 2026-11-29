import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en } from "@app/locales/en";
import { zh } from "@app/locales/zh";

export type Language = "zh" | "en";
export type TranslationKey = keyof typeof en;
export type TranslationVars = Record<string, string | number>;

export const LANG_STORAGE_KEY = "pi-im-lang";

const dictionaries: Record<Language, Record<TranslationKey, string>> = { en, zh };

export function detectLanguage(): Language {
  try {
    const stored = localStorage.getItem(LANG_STORAGE_KEY);
    if (stored === "zh" || stored === "en") return stored;
  } catch {
    /* private mode */
  }
  return typeof navigator !== "undefined" && /^zh/i.test(navigator.language) ? "zh" : "en";
}

export function translate(language: Language, key: TranslationKey, vars?: TranslationVars): string {
  const value = dictionaries[language][key] ?? en[key] ?? key;
  if (!vars) return value;
  return value.replace(/\{(\w+)\}/g, (match: string, name: string) => (name in vars ? String(vars[name]) : match));
}

interface LanguageContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: TranslationKey, vars?: TranslationVars) => string;
}

const fallback: LanguageContextValue = {
  language: "en",
  setLanguage: () => undefined,
  t: (key, vars) => translate("en", key, vars),
};

const LanguageContext = createContext<LanguageContextValue>(fallback);

export function LanguageProvider({ children, initial }: { children: ReactNode; initial?: Language }) {
  const [language, setLanguageState] = useState<Language>(() => initial ?? detectLanguage());

  useEffect(() => {
    document.documentElement.lang = language === "zh" ? "zh-CN" : "en";
    try {
      localStorage.setItem(LANG_STORAGE_KEY, language);
    } catch {
      /* private mode */
    }
  }, [language]);

  const setLanguage = useCallback((next: Language) => setLanguageState(next), []);
  const t = useCallback((key: TranslationKey, vars?: TranslationVars) => translate(language, key, vars), [language]);
  const value = useMemo(() => ({ language, setLanguage, t }), [language, setLanguage, t]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useT() {
  return useContext(LanguageContext).t;
}

export function useLanguage() {
  const { language, setLanguage } = useContext(LanguageContext);
  return { language, setLanguage };
}
