"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Boxes,
  ChevronRight,
  FileText,
  Film,
  Layers,
  MapPin,
  Minus,
  Plus,
  Crosshair,
  Search,
  FolderTree,
  Waypoints,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { api } from "@/lib/api";

type TNode = {
  id: string;
  kind: "collection" | "field" | "well" | "run" | "file" | "frame";
  label: string | null;
  children: TNode[];
  [k: string]: any;
};
type Mode = "vertical" | "horizontal" | "list";
const icons: Record<string, any> = {
  collection: Boxes,
  field: MapPin,
  well: Waypoints,
  run: Layers,
  file: FileText,
  frame: Film,
};
const defaultOpenKinds = new Set(["collection", "field", "well"]);

function pathTo(nodes: TNode[], match: (n: TNode) => boolean, trail: string[] = []): string[] | null {
  for (const n of nodes) {
    if (match(n)) return [...trail, n.id];
    const sub = pathTo(n.children, match, [...trail, n.id]);
    if (sub) return sub;
  }
  return null;
}
function collect(nodes: TNode[], visit: (n: TNode) => void) {
  for (const n of nodes) {
    visit(n);
    collect(n.children, visit);
  }
}

export function TreeView({ focus, compact }: { focus?: string; compact?: boolean }) {
  const { translate } = useI18n();
  const [tree, setTree] = useState<TNode[] | null>(null),
    [error, setError] = useState(""),
    [truncated, setTruncated] = useState(false),
    [open, setOpen] = useState<Set<string>>(new Set()),
    [query, setQuery] = useState(""),
    [mode, setMode] = useState<Mode>("vertical"),
    [zoom, setZoom] = useState(1);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let stop = false;
    api("tree")
      .then((d) => {
        if (stop) return;
        const t = d.tree as TNode[];
        setTree(t);
        setTruncated(!!d.truncated);
        const o = new Set<string>();
        collect(t, (n) => defaultOpenKinds.has(n.kind) && o.add(n.id));
        if (focus) pathTo(t, (n) => n.fileId === focus)?.forEach((id) => o.add(id));
        setOpen(o);
      })
      .catch((e) => !stop && setError(e.message));
    return () => {
      stop = true;
    };
  }, [focus]);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const hit = new Set<string>(),
      keep = new Set<string>();
    if (!q || !tree) return { hit, keep };
    collect(tree, (n) => {
      if ((n.label || "").toLowerCase().includes(q)) hit.add(n.id);
    });
    for (const id of hit) {
      const p = pathTo(tree, (n) => n.id === id);
      p?.forEach((x) => keep.add(x));
    }
    return { hit, keep };
  }, [query, tree]);
  const isOpen = (n: TNode) => open.has(n.id) || matches.keep.has(n.id);
  const toggle = (id: string) =>
    setOpen((s) => {
      const c = new Set(s);
      c.has(id) ? c.delete(id) : c.add(id);
      return c;
    });
  function center() {
    setZoom(1);
    const el = box.current?.querySelector<HTMLElement>("[data-focus='true'], [data-match='true']");
    el?.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" });
    el?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (focus && tree) setTimeout(center, 150);
  }, [focus, tree]);

  function onKey(e: React.KeyboardEvent<HTMLElement>, n: TNode) {
    const all = [...(box.current?.querySelectorAll<HTMLElement>("[data-node]") || [])];
    const i = all.indexOf(e.currentTarget as HTMLElement);
    const go = (el?: HTMLElement) => {
      if (el) {
        e.preventDefault();
        el.focus();
      }
    };
    if (e.key === "ArrowDown") go(all[i + 1]);
    else if (e.key === "ArrowUp") go(all[i - 1]);
    else if (e.key === "ArrowRight" && n.children.length) {
      e.preventDefault();
      isOpen(n) ? go(all[i + 1]) : toggle(n.id);
    } else if (e.key === "ArrowLeft") {
      if (isOpen(n) && n.children.length) {
        e.preventDefault();
        toggle(n.id);
      } else
        go(
          (e.currentTarget as HTMLElement)
            .closest("ul")
            ?.closest("li")
            ?.querySelector<HTMLElement>("[data-node]") ?? undefined,
        );
    } else if (e.key === "Home") go(all[0]);
    else if (e.key === "End") go(all[all.length - 1]);
  }

  const statusLabel = (s: string) =>
    (({
      validated: translate("Validado"),
      pending: translate("Pendente"),
      review: translate("Revisão necessária"),
      draft: translate("Rascunho"),
      archived: translate("Arquivado"),
    }) as Record<string, string>)[s] || s;
  const kindLabel = (k: string) =>
    (({
      collection: translate("Coleção"),
      field: translate("Campo"),
      well: translate("Poço"),
      run: "Run",
      file: translate("Arquivo"),
      frame: translate("Frame"),
    }) as Record<string, string>)[k] || k;

  function renderNode(n: TNode) {
    const Icon = icons[n.kind] || FileText,
      expanded = isOpen(n),
      hasKids = n.children.length > 0,
      isFocus = !!focus && n.fileId === focus,
      isHit = matches.hit.has(n.id);
    return (
      <li
        key={n.id}
        role="treeitem"
        aria-expanded={hasKids ? expanded : undefined}
        aria-label={kindLabel(n.kind) + ": " + (n.label || translate("Não informado"))}
      >
        <div
          className={
            "tree-card kind-" +
            n.kind +
            (isFocus ? " is-focus" : "") +
            (isHit ? " is-match" : "") +
            (n.status ? " status-" + n.status : "")
          }
        >
          <button
            type="button"
            className="tree-btn"
            data-node
            data-focus={isFocus}
            data-match={isHit}
            tabIndex={0}
            onClick={() => hasKids && toggle(n.id)}
            onKeyDown={(e) => onKey(e, n)}
          >
            <Icon size={16} aria-hidden />
            <span className="tree-kind">{kindLabel(n.kind)}</span>
            <b className={n.label ? "" : "tree-empty"}>
              {n.label || translate("Não informado")}
            </b>
            {hasKids && (
              <span className="tree-count">
                {n.children.length}
                <ChevronRight size={14} className={expanded ? "tree-chev open" : "tree-chev"} aria-hidden />
              </span>
            )}
          </button>
          {n.kind === "well" && n.location && n.location !== "unknown" && (
            <small>{n.location === "offshore" ? "Offshore" : "Onshore"}</small>
          )}
          {n.kind === "file" && (
            <div className="tree-meta">
              <span className={"badge" + (n.status === "validated" ? " valid" : " warning")}>
                {statusLabel(n.status)}
              </span>
              {n.mine && <span className="badge">{translate("Meu arquivo")}</span>}
              {n.depth && <small>{n.depth}</small>}
              <span className="channel-tags">
                {(n.types || []).map((t: string) => (
                  <span key={t}>{t}</span>
                ))}
              </span>
              <a className="button compact" href={"/viewer?file=" + n.fileId}>
                {translate("Abrir no visualizador")}
              </a>
            </div>
          )}
          {n.kind === "frame" && (
            <div className="tree-meta">
              <small>
                {translate("Canais")}: {n.channelCount}
              </small>
              <span className="channel-tags">
                {(n.kinds || []).map((t: string) => (
                  <span key={t}>{t}</span>
                ))}
              </span>
            </div>
          )}
        </div>
        {hasKids && expanded && <ul role="group">{n.children.map(renderNode)}</ul>}
      </li>
    );
  }

  return (
    <section className={"tree-section" + (compact ? " compact" : "")} aria-label={translate("Árvore de poços")}>
      <div className="tree-toolbar">
        <label className="tree-search">
          <Search size={15} aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={translate("Buscar poço, campo ou arquivo")}
            aria-label={translate("Buscar poço, campo ou arquivo")}
          />
        </label>
        <div className="tree-group" role="group" aria-label={translate("Árvore")}>
          {(["vertical", "horizontal", "list"] as Mode[]).map((m) => (
            <button
              key={m}
              type="button"
              className={"button compact" + (mode === m ? " primary" : "")}
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
            >
              {m === "list" && <FolderTree size={14} aria-hidden />}
              {m === "vertical" ? translate("Vertical") : m === "horizontal" ? translate("Horizontal") : translate("Lista")}
            </button>
          ))}
        </div>
        <div className="tree-group">
          <button type="button" className="button compact" aria-label={translate("Reduzir")} title={translate("Reduzir")} onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.15).toFixed(2)))}>
            <Minus size={14} />
          </button>
          <button type="button" className="button compact" aria-label={translate("Ampliar")} title={translate("Ampliar")} onClick={() => setZoom((z) => Math.min(1.8, +(z + 0.15).toFixed(2)))}>
            <Plus size={14} />
          </button>
          <button type="button" className="button compact" aria-label={translate("Centralizar")} title={translate("Centralizar")} onClick={center}>
            <Crosshair size={14} />
          </button>
        </div>
        <div className="tree-group">
          <button
            type="button"
            className="button compact"
            onClick={() => {
              const o = new Set<string>();
              if (tree) collect(tree, (n) => n.children.length && o.add(n.id));
              setOpen(o);
            }}
          >
            {translate("Expandir tudo")}
          </button>
          <button type="button" className="button compact" onClick={() => setOpen(new Set())}>
            {translate("Recolher tudo")}
          </button>
        </div>
      </div>
      {!compact && (
        <p className="status-label">
          {translate(
            "Navegue pelas coleções, campos, poços e arquivos. Use as setas do teclado para percorrer e Enter para expandir.",
          )}
        </p>
      )}
      {truncated && <div className="notice warning">{translate("Mostrando só os primeiros 1.000 arquivos.")}</div>}
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {!tree && !error && <div className="notice" role="status">{translate("Carregando a árvore…")}</div>}
      {tree && !tree.length && <div className="notice">{translate("Nenhum arquivo para mostrar na árvore ainda.")}</div>}
      {tree && tree.length > 0 && (
        <div className="tree-viewport" ref={box}>
          <div className={"tree tree-" + mode} style={{ transform: `scale(${zoom})` }}>
            <ul role="tree">{tree.map(renderNode)}</ul>
          </div>
        </div>
      )}
    </section>
  );
}
