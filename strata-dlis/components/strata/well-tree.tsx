"use client";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  Database,
  FileText,
  FolderTree,
  Layers3,
  Network,
  Table2,
} from "lucide-react";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n/provider";
import { fileModel, type LogicalFile } from "@/lib/model/file-model";
import {
  compactTree,
  treeBundle,
  wellKey,
  type Branch,
  type TreeFile,
  type TreeIndex,
} from "@/lib/model/well-tree";
import { getLocal, putLocal } from "@/lib/local-workspace";
import { DlisClient } from "@/lib/dlis/client";
import { useHydrated } from "./use-hydrated";

type FileMap = Record<string, TreeFile>;
const emptyIndex: TreeIndex = {
  branches: [],
  interpretations: [],
  reports: [],
};
async function readSource(source: File) {
  if (/\.json$/i.test(source.name)) {
    if (source.size > 16 * 1024 * 1024) throw Error("Dados inválidos.");
    const result = treeBundle.safeParse(JSON.parse(await source.text()));
    if (!result.success) throw Error("Dados inválidos.");
    return result.data.files;
  }
  if (!/\.dlis$/i.test(source.name)) throw Error("Dados inválidos.");
  const client = new DlisClient();
  try {
    const meta = await client.parse(source);
    return [
      compactTree(
        meta.hash,
        source.name,
        fileModel(meta.hash, meta).logicalFiles,
      ),
    ];
  } finally {
    client.destroy();
  }
}
type TreeRow = { branch: Branch; logical: TreeFile["logicalFiles"][number] };
function Relationships({ rows }: { rows: TreeRow[] }) {
  const { translate: t, number } = useI18n();
  const groups = new Map<string, TreeRow[]>();
  for (const row of rows) {
    const group = groups.get(row.branch.hash);
    if (group) group.push(row);
    else groups.set(row.branch.hash, [row]);
  }
  return [...groups].map(([hash, group]) => (
    <details key={hash} data-file={hash} open>
      <summary>
        <FileText size={17} />
        {group[0].branch.name}
      </summary>
      {group.map(({ branch, logical }) => (
        <details
          className="model-lf"
          data-lf={branch.index}
          key={branch.index}
          open
        >
          <summary>
            <Layers3 size={16} />
            {t("Arquivo lógico")} {number(branch.index + 1)} ·{" "}
            {logical.name || "—"}
          </summary>
          {logical.frames.map((f, i) => (
            <details className="model-frame" key={i} data-frame={f.name ?? ""}>
              <summary>
                <Activity size={16} />
                {f.name || "—"}
                <small>
                  {number(f.curves.length)} {t("Curvas")}
                </small>
              </summary>
              <div className="model-curves">
                {f.curves.map((c, j) => (
                  <div key={j} data-curve={c.name ?? ""}>
                    <b>{c.name || "—"}</b>
                    <span>{c.unit || "—"}</span>
                  </div>
                ))}
              </div>
            </details>
          ))}
        </details>
      ))}
    </details>
  ));
}
function CurveTable({ rows }: { rows: TreeRow[] }) {
  const { translate: t } = useI18n();
  return (
    <div className="model-scroll">
      <table>
        <thead>
          <tr>
            {[
              t("Arquivo"),
              t("Arquivo lógico"),
              t("Frame"),
              t("Curva"),
              t("Unidade"),
            ].map((v) => (
              <th key={v}>{v}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.flatMap(({ branch, logical }) =>
            logical.frames.flatMap((f, i) =>
              f.curves.map((c, j) => (
                <tr key={[branch.hash, branch.index, i, j].join("/")}>
                  <td>{branch.name}</td>
                  <td>{logical.name || "—"}</td>
                  <td>{f.name || "—"}</td>
                  <td>{c.name || "—"}</td>
                  <td>{c.unit || "—"}</td>
                </tr>
              )),
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}
export function WellTree({ owner }: { owner: string }) {
  const { translate: t, message, number } = useI18n();
  const [index, setIndex] = useState(emptyIndex),
    [local, setLocal] = useState<FileMap>({}),
    [remote, setRemote] = useState<FileMap>({});
  const [selected, setSelected] = useState(""),
    [table, setTable] = useState(false),
    [busy, setBusy] = useState(false);
  const [initial, setInitial] = useState(true),
    [indexError, setIndexError] = useState(""),
    [branchError, setBranchError] = useState(""),
    [importErrors, setImportErrors] = useState<string[]>([]),
    [retry, setRetry] = useState(0);
  const root = useRef<HTMLDivElement>(null),
    hydrated = useHydrated(),
    key = "well-model/" + owner;
  useEffect(() => {
    let live = true;
    const ac = new AbortController();
    Promise.all([
      api<TreeIndex>("well-tree", { signal: ac.signal })
        .then((v) => {
          if (live) {
            setIndex(v);
            setIndexError("");
          }
        })
        .catch((e) => {
          if (live) setIndexError(e.message);
        }),
      getLocal<FileMap>(key)
        .then((v) => {
          if (live) setLocal(v ?? {});
        })
        .catch((e) => {
          if (live) setImportErrors([e.message]);
        }),
    ]).finally(() => {
      if (live) setInitial(false);
    });
    return () => {
      live = false;
      ac.abort();
    };
  }, [key, retry]);
  const indexed = new Set(index.branches.map((b) => b.hash));
  const branches = [
    ...index.branches,
    ...Object.values(local)
      .filter((f) => !indexed.has(f.hash))
      .flatMap((f) =>
        f.logicalFiles.map((lf, index): Branch => ({
          hash: f.hash,
          name: f.name,
          index,
          well: lf.well,
        })),
      ),
  ];
  const wells = new Map(branches.map((b) => [wellKey(b), b.well]));
  const choices = [...wells.keys()].sort((a, b) =>
    (wells.get(a) ?? "").localeCompare(wells.get(b) ?? ""),
  );
  const current = wells.has(selected) ? selected : choices[0];
  const chosen = branches.filter((b) => wellKey(b) === current),
    hashes = new Set(chosen.map((b) => b.hash));
  const models = { ...remote, ...local };
  const missing = JSON.stringify(
    chosen
      .filter((b) => b.fileId && !models[b.hash])
      .map((b) => [b.hash, b.fileId, b.name]),
  );
  useEffect(() => {
    let live = true;
    const ac = new AbortController();
    async function load() {
      const loaded: FileMap = {};
      for (const [hash, id, name] of JSON.parse(missing) as string[][]) {
        if (loaded[hash]) continue;
        const v = await api<{ logicalFiles: LogicalFile[] }>(
          "files/" + encodeURIComponent(id) + "/model",
          { signal: ac.signal },
        );
        if (!live) return;
        loaded[hash] = compactTree(hash, name, v.logicalFiles);
      }
      if (live && Object.keys(loaded).length)
        setRemote((prev) => ({ ...prev, ...loaded }));
    }
    load()
      .then(() => {
        if (live) setBranchError("");
      })
      .catch((e) => {
        if (live) setBranchError(e.message);
      });
    return () => {
      live = false;
      ac.abort();
    };
  }, [missing, retry]);
  async function addFiles(files: File[]) {
    setBusy(true);
    const failures: string[] = [],
      added: FileMap = {};
    try {
      for (const f of files) {
        try {
          for (const tree of await readSource(f)) added[tree.hash] = tree;
        } catch (e) {
          failures.push(
            f.name +
              " · " +
              message(e instanceof Error ? e.message : "UNKNOWN_ERROR"),
          );
        }
      }
      const first = Object.values(added)[0];
      if (first) {
        await navigator.locks.request(key, async () => {
          const next = { ...(await getLocal<FileMap>(key)), ...added };
          await putLocal(key, next);
          setLocal(next);
        });
        setSelected(
          wellKey(
            index.branches.find((b) => b.hash === first.hash) ?? {
              well: first.logicalFiles[0].well,
            },
          ),
        );
      }
    } catch (e) {
      failures.push(message(e instanceof Error ? e.message : "UNKNOWN_ERROR"));
    } finally {
      setImportErrors(failures);
      setBusy(false);
    }
  }
  const rows = chosen.flatMap((branch) => {
    const logical = models[branch.hash]?.logicalFiles[branch.index];
    return logical ? [{ branch, logical }] : [];
  });
  const frames = rows.flatMap((r) => r.logical.frames);
  const counters = [
    [t("Arquivos"), hashes.size],
    [t("Arquivos lógicos"), chosen.length],
    [t("Frames"), frames.length],
    [t("Curvas"), frames.reduce((s, f) => s + f.curves.length, 0)],
  ] as const;
  const related = [
    {
      title: t("Interpretações"),
      items: index.interpretations
        .filter((a) => hashes.has(a.hash))
        .map((a) => a.name),
    },
    {
      title: t("Relatórios"),
      items: index.reports
        .filter((a) => hashes.has(a.source_hash))
        .map((a) => a.title),
    },
  ];
  function expand(open: boolean) {
    root.current?.querySelectorAll("details").forEach((node) => {
      node.open = open;
    });
  }
  return (
    <div className="standard-page well-model">
      <header className="model-title">
        <div>
          <h1>{t("Modelo de dados do poço")}</h1>
          <p>{t("Explore a origem de cada curva no arquivo DLIS.")}</p>
        </div>
        <label className="button model-import">
          {t("Adicionar DLIS ou modelo JSON")}
          <input
            type="file"
            accept=".dlis,.json"
            multiple
            disabled={!hydrated || initial || busy}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void addFiles(files);
            }}
          />
        </label>
      </header>
      {(initial || busy) && <p role="status">{t("Carregando…")}</p>}
      {importErrors.map((v, i) => (
        <p role="alert" key={i}>
          {v}
        </p>
      ))}
      {(branchError || indexError) && (
        <p role="alert">
          {message(branchError || indexError)}{" "}
          <button className="button" onClick={() => setRetry((n) => n + 1)}>
            {t("Tentar novamente")}
          </button>
        </p>
      )}
      {!initial && !choices.length && (
        <p className="panel">
          {t("Adicione um DLIS ou importe um modelo para explorar seus poços.")}
        </p>
      )}
      {!!choices.length && (
        <div className="model-layout">
          <aside className="model-sidebar">
            <h2>
              <Database size={18} />
              {t("Poços")}
            </h2>
            {choices.map((k) => (
              <button
                key={k}
                aria-pressed={current === k}
                onClick={() => setSelected(k)}
              >
                <FolderTree size={16} />
                {wells.get(k) || "—"}
              </button>
            ))}
          </aside>
          <div className="model-body">
            <h2>{wells.get(current) || "—"}</h2>
            <div className="model-stats">
              {counters.map(([title, value], i) => (
                <div key={title}>
                  <strong>
                    {i > 1 && rows.length < chosen.length ? "…" : number(value)}
                  </strong>
                  <span>{title}</span>
                </div>
              ))}
            </div>
            <div className="model-actions">
              <button
                className="button"
                aria-pressed={!table}
                onClick={() => setTable(false)}
              >
                <Network size={16} />
                {t("Relações")}
              </button>
              <button
                className="button"
                aria-pressed={table}
                onClick={() => setTable(true)}
              >
                <Table2 size={16} />
                {t("Tabela de curvas")}
              </button>
              {!table && (
                <>
                  <button className="button" onClick={() => expand(true)}>
                    {t("Expandir tudo")}
                  </button>
                  <button className="button" onClick={() => expand(false)}>
                    {t("Recolher tudo")}
                  </button>
                </>
              )}
            </div>
            <div ref={root} key={current} className="model-relations">
              {rows.length < chosen.length && !branchError && (
                <p role="status">{t("Carregando…")}</p>
              )}
              {table ? (
                <CurveTable rows={rows} />
              ) : (
                <Relationships rows={rows} />
              )}
            </div>
            <div className="model-related">
              {related.map(({ title, items }) => (
                <section key={title}>
                  <h3>{title}</h3>
                  {items.length ? (
                    <ul>
                      {items.map((v, i) => (
                        <li key={i}>{v}</li>
                      ))}
                    </ul>
                  ) : (
                    <p>{t("Nenhum registro vinculado a estes arquivos.")}</p>
                  )}
                </section>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
