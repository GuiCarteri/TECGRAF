"use client";
import { useId } from "react";
import { useI18n } from "@/lib/i18n/provider";
import { languageNames, locales, parseLocale } from "@/lib/i18n";
import { useHydrated } from "./use-hydrated";

export function LanguageSelector() {
  const { locale, setLocale, translate, syncAccount } = useI18n();
  const id = useId();
  const hydrated = useHydrated();
  if (!hydrated)
    return (
      <details className="language-selector locale-fallback">
        <summary aria-label={translate("language")}>
          {languageNames[locale]}
        </summary>
        <form action="/api/locale" method={syncAccount ? "post" : "get"}>
          {locales.map((code) => (
            <button
              key={code}
              type="submit"
              name="lang"
              value={code}
              lang={code}
            >
              {languageNames[code]}
            </button>
          ))}
        </form>
      </details>
    );
  return (
    <div className="language-selector">
      <label htmlFor={id} className="sr-only">
        {translate("language")}
      </label>
      <select
        id={id}
        name="lang"
        value={locale}
        onChange={(e) => setLocale(parseLocale(e.target.value))}
      >
        {locales.map((code) => (
          <option key={code} value={code} lang={code}>
            {languageNames[code]}
          </option>
        ))}
      </select>
    </div>
  );
}
