"use client";
import { DraftEditor } from "./draft-editor";
import { LoadingPanel } from "./controls";
import { useI18n } from "@/lib/i18n/provider";
import { useState, useEffect } from "react";
import {
  Settings2,
  UserRound,
  ArrowUpRight,
  History,
  Bookmark,
  LogOut,
  Download,
  Upload,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
} from "@/components/ui/table";
import type { AccountData, UserProfile } from "@/lib/api-types";
import { api } from "@/lib/api";
import { themes, themeLabels, type Theme } from "@/lib/i18n";
import { useHydrated } from "./use-hydrated";
import { DeletePublication } from "./delete-publication";
type Sections = Omit<AccountData, "user">;
export function Account({ initialUser }: { initialUser: UserProfile }) {
  const { translate, message, locale, theme, setTheme } = useI18n();
  const hydrated = useHydrated();
  const [data, setData] = useState<Partial<Sections>>({});
  const [failures, setFailures] = useState<
    Partial<Record<keyof Sections, string>>
  >({});
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([
      controller.signal,
      AbortSignal.timeout(30000),
    ]);
    async function load<K extends keyof Sections>(key: K, path: string) {
      try {
        const result = await api<Pick<Sections, K>>(path, { signal });
        if (!controller.signal.aborted)
          setData((previous) => ({ ...previous, [key]: result[key] }));
      } catch (e) {
        if (!controller.signal.aborted)
          setFailures((previous) => ({
            ...previous,
            [key]: e instanceof Error ? e.message : "NETWORK_ERROR",
          }));
      }
    }
    void load("analyses", "analyses");
    void load("history", "history");
    void load("files", "my-files");
    void load("exports", "exports");
    return () => controller.abort();
  }, []);
  function sectionStatus(key: keyof Sections) {
    if (failures[key]) return <p role="alert">{message(failures[key])}</p>;
    if (!data[key])
      return <LoadingPanel label={translate("Carregando sua conta…")} />;
    return null;
  }
  return (
    <div className="standard-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">{translate("SEU TRABALHO")}</div>
          <h1>
            {translate("Minha conta")}
            <span className="title-period">.</span>
          </h1>
          <p>
            {translate("Análises, publicações e histórico em um só lugar.")}
          </p>
        </div>
        <a className="button primary" href="/viewer">
          {translate("Abrir visualizador")}
          <ArrowUpRight size={16} />
        </a>
      </div>
      {error && <div className="notice error">{message(error)}</div>}
      <div className="account-grid">
        <aside className="panel">
          <div className="profile-icon">
            <UserRound size={27} />
          </div>
          <h2>{initialUser.name}</h2>
          <p className="status-label" style={{ overflowWrap: "anywhere" }}>
            {initialUser.email}
          </p>
          <span className="badge" style={{ marginTop: 16 }}>
            {
              {
                user: translate("Usuário"),
                publisher: translate("Publicador"),
                admin: translate("Administrador"),
              }[initialUser.role]
            }
          </span>
          <section
            className="account-settings"
            id="settings"
            aria-labelledby="settings-title"
          >
            <h3 id="settings-title">
              <Settings2 size={16} />
              {translate("Ajustes da conta")}
            </h3>
            <label htmlFor="account-theme">{translate("Aparência")}</label>
            <select
              id="account-theme"
              className="pick theme-select"
              value={theme}
              disabled={!hydrated}
              onChange={(e) => setTheme(e.target.value as Theme)}
            >
              {themes.map((mode) => (
                <option key={mode} value={mode}>
                  {translate(themeLabels[mode])}
                </option>
              ))}
            </select>
          </section>
          <div className="stack" style={{ marginTop: 30 }}>
            {initialUser.role === "admin" && (
              <a className="button" href="/admin">
                {translate("Administração")}
              </a>
            )}
            <a className="button" href="/publish">
              <Upload size={16} />
              {translate("Publicar DLIS")}
            </a>
            <button
              className="button"
              onClick={async () => {
                try {
                  await api("auth/logout", { method: "POST" });
                  window.location.replace(new URL("/", window.location.origin));
                } catch (e) {
                  setError(
                    e instanceof Error ? e.message : translate("AUTH_FAILED"),
                  );
                }
              }}
            >
              <LogOut size={16} />
              {translate("Sair da conta")}
            </button>
            <p className="status-label">
              {translate("Cadastro e recuperação de acesso por e-mail.")}
            </p>
          </div>
        </aside>
        <section>
          <Tabs defaultValue="analyses">
            <TabsList className="account-tabs">
              <TabsTrigger value="drafts">
                {translate("Meus rascunhos")}
              </TabsTrigger>
              <TabsTrigger value="analyses">
                <Bookmark size={15} />
                {translate("Análises")}
              </TabsTrigger>
              <TabsTrigger value="history">
                <History size={15} />
                {translate("Histórico")}
              </TabsTrigger>
              <TabsTrigger value="files">
                <Upload size={15} />
                {translate("Publicações")}
              </TabsTrigger>
              <TabsTrigger value="exports">
                <Download size={15} />
                {translate("Exportações")}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="drafts">
              <DraftEditor owner={initialUser.id} />
            </TabsContent>
            <TabsContent value="analyses">
              <div className="panel">
                <h2>{translate("Análises salvas")}</h2>
                {!data.analyses ? (
                  sectionStatus("analyses")
                ) : !data.analyses.length ? (
                  <p className="status-label">
                    {translate(
                      "Nenhuma análise salva. Abra um DLIS, fixe pontos e salve.",
                    )}
                  </p>
                ) : (
                  data.analyses.map((a) => {
                    const h = data.history?.find((h) => h.hash === a.hash);
                    return (
                      <div className="account-item" key={a.id}>
                        <div>
                          <b>{a.name}</b>
                          <p>{a.file_name}</p>
                          <small>
                            {new Date(a.updated_at).toLocaleString(locale)}
                          </small>
                        </div>
                        {h?.file_id ? (
                          <a
                            className="button compact"
                            href={"/viewer?file=" + h.file_id}
                          >
                            {translate("Reabrir")}
                            <ArrowUpRight size={14} />
                          </a>
                        ) : (
                          <span className="status-label">
                            {translate(
                              "Abra o mesmo arquivo local no visualizador para recuperar os pontos.",
                            )}
                          </span>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </TabsContent>
            <TabsContent value="history">
              <div className="panel">
                <h2>{translate("Arquivos acessados")}</h2>
                {!data.history ? (
                  sectionStatus("history")
                ) : !data.history.length ? (
                  <p className="status-label">
                    {translate("Nenhum arquivo acessado.")}
                  </p>
                ) : (
                  data.history.map((h) => (
                    <div className="account-item" key={h.id}>
                      <div>
                        <b>{h.file_name}</b>
                        <p>{new Date(h.accessed_at).toLocaleString(locale)}</p>
                        <small className="hash">{h.hash}</small>
                      </div>
                      {h.file_id && (
                        <a
                          className="button compact"
                          href={"/viewer?file=" + h.file_id}
                        >
                          {translate("Reabrir")}
                        </a>
                      )}
                    </div>
                  ))
                )}
              </div>
            </TabsContent>
            <TabsContent value="files">
              <div className="panel">
                <h2>{translate("Minhas publicações")}</h2>
                {!data.files ? (
                  sectionStatus("files")
                ) : !data.files.length ? (
                  <p className="status-label">
                    {translate("Nenhum arquivo enviado.")}
                  </p>
                ) : (
                  data.files.map((f) => (
                    <div className="account-item" key={f.id}>
                      <div>
                        <b>{f.well || f.original_name}</b>
                        <p>
                          {f.collection} · {f.original_name}
                        </p>
                        <span className="badge">
                          {
                            {
                              draft: translate("Rascunho"),
                              pending: translate("Pendente"),
                              review: translate("Revisão necessária"),
                              validated: translate("Validado"),
                              archived: translate("Arquivado"),
                              deleting: translate("Exclusão pendente"),
                            }[f.status]
                          }
                        </span>
                        {f.review_note && <p>{f.review_note}</p>}
                      </div>
                      {f.status === "draft" && (
                        <a
                          className="button compact primary"
                          href={"/publish?draft=" + f.id}
                        >
                          {translate("Continuar edição")}
                        </a>
                      )}
                      <a
                        className="button compact"
                        href={"/viewer?file=" + f.id}
                      >
                        {translate("Visualizar")}
                      </a>
                      <DeletePublication
                        id={f.id}
                        name={f.original_name}
                        onDeleted={(id) =>
                          setData((current) => ({
                            ...current,
                            files: current.files?.filter(
                              (file) => file.id !== id,
                            ),
                            history: current.history?.map((entry) =>
                              entry.file_id === id
                                ? { ...entry, file_id: null }
                                : entry,
                            ),
                          }))
                        }
                      />
                    </div>
                  ))
                )}
              </div>
            </TabsContent>
            <TabsContent value="exports">
              <div className="panel">
                <h2>{translate("Registro de exportações")}</h2>
                {!data.exports ? (
                  sectionStatus("exports")
                ) : !data.exports.length ? (
                  <p className="status-label">
                    {translate("Nenhuma exportação registrada.")}
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{translate("Data")}</TableHead>
                        <TableHead>{translate("Formato")}</TableHead>
                        <TableHead>{translate("Pontos")}</TableHead>
                        <TableHead>SHA-256</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.exports.map((e) => (
                        <TableRow key={e.id}>
                          <TableCell>
                            {new Date(e.created_at).toLocaleString(locale)}
                          </TableCell>
                          <TableCell>{e.format.toUpperCase()}</TableCell>
                          <TableCell>{e.count}</TableCell>
                          <TableCell className="hash">
                            {e.hash.slice(0, 16)}…
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </section>
      </div>
    </div>
  );
}
