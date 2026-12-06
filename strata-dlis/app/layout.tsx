import "./globals.css";
import { interfaceSettings } from "@/lib/server/preferences";
import { libraryTitle, translate } from "@/lib/i18n";
import { I18nProvider } from "@/lib/i18n/provider";

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { locale, theme, syncAccount } = await interfaceSettings();
  return (
    <html lang={locale} data-theme={theme}>
      <head>
        <title>{libraryTitle(locale)}</title>
        <meta
          name="description"
          content={translate(locale, "Biblioteca e análise rastreável de arquivos DLIS RP66 V1.")}
        />
        <link rel="icon" href="/favicon.svg" />
        <link rel="shortcut icon" href="/favicon.svg" />
        <script
          // Se os scripts não carregarem, a página parece parada. Este aviso torna a falha visível.
          dangerouslySetInnerHTML={{
            __html:
              "setTimeout(function(){var d=document.documentElement;if(d.dataset.hydrated)return;var b=document.createElement('div');b.className='hydration-alert';b.setAttribute('role','alert');b.textContent=" +
              JSON.stringify(
                translate(
                  locale,
                  "A página não terminou de carregar os scripts e por isso não responde. Recarregue com Ctrl+Shift+R. No Codespaces, deixe a porta 5173 como Pública e confira o Console (F12).",
                ),
              ) +
              ";(document.body||d).appendChild(b)},8000)",
          }}
        />
      </head>
      <body className="antialiased">
        <I18nProvider
          initialLocale={locale}
          initialTheme={theme}
          syncAccount={syncAccount}
        >
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
