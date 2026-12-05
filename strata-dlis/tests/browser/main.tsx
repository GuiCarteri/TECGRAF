import { adminFileSummary } from "@/lib/admin-file";
import React from "react";
import { createRoot } from "react-dom/client";
import { I18nProvider } from "@/lib/i18n/provider";
import { api } from "@/lib/api";
import type { PublicationFile, UserProfile } from "@/lib/api-types";
import { parseLocale, themes, type Theme } from "@/lib/i18n";
import { Shell } from "@/components/strata/shell";
import { Viewer } from "@/components/strata/viewer";
import { Library } from "@/components/strata/library";
import { Account } from "@/components/strata/account";
import { Admin } from "@/components/strata/admin";
import { Publication } from "@/components/strata/publish";
import { Help } from "@/components/strata/help";
import { LoginContent } from "@/components/auth/login-content";
import "@/app/globals.css";
const route = location.pathname.slice(1) || "library";
const profile = ["account", "publish", "viewer"].includes(route) ? (await api<{ user: UserProfile }>("me")).user : null;
const pages: Record<string, React.ReactNode> = {
  library: <Library />,
  viewer: <Viewer owner={profile?.id} publisher={profile ?? undefined} />,
  account: profile && <Account initialUser={profile} />,
  admin: route === "admin" ? <Admin initialFiles={((await api<{files: PublicationFile[]}>("admin/files")).files ?? []).map(adminFileSummary)} initialUsers={(await api<{users: UserProfile[]}>("admin/users")).users ?? []} /> : null,
  publish: profile && <Publication initialUser={profile} />,
};
const locale = parseLocale(
  document.cookie.match(/(?:^|; )strata_locale=([^;]+)/)?.[1],
);
const storedTheme = document.cookie.match(/(?:^|; )strata_theme=([^;]+)/)?.[1] as Theme;
createRoot(document.getElementById("root")!).render(
  <I18nProvider initialLocale={locale} initialTheme={themes.includes(storedTheme) ? storedTheme : "system"}>
    {route === "help" ? (
      <Help />
    ) : route === "login" ? (
      <LoginContent p={{}} />
    ) : (
      <Shell active={route}>{pages[route] || <Library />}</Shell>
    )}
  </I18nProvider>,
);
