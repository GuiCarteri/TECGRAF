"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  draftSchema,
  type DraftDocument,
  type Revision,
} from "@/lib/draft-document";
import {
  localDrafts,
  saveLocal,
  syncDrafts,
  type DraftEntry,
} from "@/lib/local-workspace";
import { useI18n } from "@/lib/i18n/provider";

export function DraftEditor({
  owner,
  snapshot,
  onRestore,
}: {
  owner: string;
  snapshot?: DraftDocument;
  onRestore?: (doc: DraftDocument) => Promise<void>;
}) {
  const { translate: t, message } = useI18n();
  const [entries, setEntries] = useState<DraftEntry[]>([]),
    [active, setActive] = useState(""),
    [notes, setNotes] = useState(""),
    [title, setTitle] = useState(""),
    [error, setError] = useState("");
  const latest = useRef<Revision | null>(null),
    queue = useRef(Promise.resolve()),
    inFlight = useRef(false);
  const refresh = useCallback(
    async () => setEntries(await localDrafts(owner)),
    [owner],
  );
  const synchronize = useCallback(async () => {
    if (inFlight.current || !navigator.onLine) return;
    inFlight.current = true;
    try {
      await syncDrafts(owner);
      await refresh();
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "NETWORK_ERROR");
    } finally {
      inFlight.current = false;
    }
  }, [owner, refresh]);
  useEffect(() => {
    void Promise.resolve()
      .then(refresh)
      .then(synchronize)
      .catch(() => setError("NETWORK_ERROR"));
    window.addEventListener("online", synchronize);
    return () => window.removeEventListener("online", synchronize);
  }, [refresh, synchronize]);
  const commit = useCallback(
    (id: string, doc: DraftDocument, published: boolean) => {
      queue.current = queue.current
        .then(async () => {
          const prior = latest.current?.id === id ? latest.current : null;
          if (
            prior?.published === published &&
            JSON.stringify(prior.document) === JSON.stringify(doc)
          )
            return;
          const saved = await saveLocal(
            owner,
            id,
            doc,
            published,
            prior?.mutation,
          );
          latest.current = saved;
          await refresh();
          void synchronize();
        })
        .catch((e) => setError(e.message));
      return queue.current;
    },
    [owner, refresh, synchronize],
  );
  const documentText =
    snapshot && JSON.stringify({ ...snapshot, title, notes });
  useEffect(() => {
    if (!active || !documentText) return;
    const save = () => void commit(active, JSON.parse(documentText), false);
    const timer = setTimeout(save, 650);
    window.addEventListener("pagehide", save);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", save);
    };
  }, [documentText, active, commit]);
  async function start(doc: DraftDocument) {
    const id = crypto.randomUUID();
    await commit(id, doc, false);
    setNotes(doc.notes);
    setTitle(doc.title);
    setActive(id);
  }
  async function restore(doc: DraftDocument, resume?: Revision) {
    if (!onRestore || snapshot?.hash !== doc.hash) {
      setError(t("Abra o DLIS original no visualizador."));
      return;
    }
    setActive("");
    try {
      await onRestore(doc);
      if (resume) {
        latest.current = resume;
        setTitle(doc.title);
        setNotes(doc.notes);
        setActive(resume.id);
      } else await start(doc);
    } catch (e) {
      setError(e instanceof Error ? e.message : "UNKNOWN_ERROR");
    }
  }
  function download(doc: DraftDocument) {
    const href = URL.createObjectURL(
      new Blob([JSON.stringify(doc, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = href;
    a.download = "strata-draft.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  function importDraft() {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = async () => {
      try {
        const f = input.files?.[0];
        if (!f) return;
        if (f.size > 4000000) throw Error("INVALID_INPUT");
        const doc = draftSchema.parse(JSON.parse(await f.text()));
        if (onRestore) await restore(doc);
        else await start(doc);
      } catch {
        setError(t("Arquivo JSON inválido."));
      }
    };
    input.click();
  }
  return (
    <section className="panel draft-editor">
      <h2>{t("Meus rascunhos")}</h2>
      <div className="row">
        {snapshot && (
          <button
            className="button"
            onClick={() =>
              start({ ...snapshot, title: snapshot.fileName, notes: "" })
            }
          >
            {t("Novo rascunho")}
          </button>
        )}
        <button className="button" onClick={importDraft}>
          {t("Importar JSON")}
        </button>
        <button className="button" onClick={synchronize}>
          {t("Sincronizar")}
        </button>
      </div>
      {active && snapshot && (
        <div>
          <label className="form-field">
            {t("Título")}
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={240}
            />
          </label>
          <label className="form-field">
            {t("Anotações")}
            <textarea
              value={notes}
              maxLength={100000}
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
        </div>
      )}
      {error && <p role="alert">{message(error)}</p>}
      {entries.map((entry) => {
        const last = entry.versions.at(-1)!;
        return (
          <article key={entry.id}>
            <h3>{last.document.title || last.document.fileName}</h3>
            <p>
              {last.pending
                ? t("Salvo neste navegador")
                : last.published
                  ? t("Publicado")
                  : t("Privado")}{" "}
              · {last.document.fileName}
            </p>
            <button
              className="button"
              onClick={async () => {
                await queue.current;
                setActive("");
                const current =
                  latest.current?.id === entry.id ? latest.current : last;
                latest.current = current;
                await commit(
                  entry.id,
                  active === entry.id && documentText
                    ? JSON.parse(documentText)
                    : current.document,
                  !last.published,
                );
              }}
            >
              {last.published ? t("Voltar para rascunho") : t("Publicar")}
            </button>
            {last.published && !last.pending && (
              <a
                className="button"
                href={
                  "/api/shared-drafts/" +
                  entry.id +
                  "?author=" +
                  encodeURIComponent(owner)
                }
              >
                {t("Abrir publicação")}
              </a>
            )}
            {onRestore && !last.published && (
              <button
                className="button"
                onClick={() => restore(last.document, last)}
              >
                {t("Continuar edição")}
              </button>
            )}
            <details>
              <summary>
                {t("Histórico de versões")} ({entry.versions.length})
              </summary>
              {entry.versions
                .slice()
                .reverse()
                .map((v) => (
                  <div className="row" key={v.mutation}>
                    <span>{v.revision}</span>
                    <button
                      className="button"
                      onClick={() => download(v.document)}
                    >
                      {t("Exportar JSON")}
                    </button>
                    {onRestore && (
                      <button
                        className="button"
                        onClick={() => restore(v.document)}
                      >
                        {t("Restaurar cópia")}
                      </button>
                    )}
                  </div>
                ))}
            </details>
          </article>
        );
      })}
      {!entries.length && <p>{t("Nenhum rascunho salvo.")}</p>}
    </section>
  );
}
