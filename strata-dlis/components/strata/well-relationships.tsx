"use client";
import { useState, type ReactNode } from "react";
import {
  Activity,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Database,
  FileText,
  Layers3,
  ListTree,
  Waves,
} from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import type { Branch, TreeFile } from "@/lib/model/well-tree";

export type TreeRow = {
  branch: Branch;
  logical: TreeFile["logicalFiles"][number];
};
export type Counts = ReadonlyArray<readonly [string, string]>;
type Level = "well" | "file" | "logical" | "frame" | "curve";
const icons = {
  well: Database,
  file: FileText,
  logical: Layers3,
  frame: ListTree,
  curve: Activity,
};
function NodeCard({
  level,
  name,
  detail,
  expanded,
  toggle,
  caption,
}: {
  level: Level;
  name: string;
  detail?: ReactNode;
  expanded?: boolean;
  toggle?: () => void;
  caption?: string;
}) {
  const Icon = icons[level];
  const body = (
    <>
      <Icon className="node-icon" size={16} aria-hidden="true" />
      <span className="node-copy">
        <b>{name}</b>
        {caption && <small>{caption}</small>}
      </span>
    </>
  );
  return (
    <div className="flow-node" data-level={level}>
      {toggle ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={toggle}
          title={name}
        >
          {body}
          <ChevronRight className="node-arrow" size={13} aria-hidden="true" />
        </button>
      ) : (
        <div className="node-label">{body}</div>
      )}
      {detail}
    </div>
  );
}

export function Relationships({
  rows,
  well,
  counts,
  related,
}: {
  rows: TreeRow[];
  well: string;
  counts: Counts;
  related: Counts;
}) {
  const { translate: t, number } = useI18n();
  const [mode, setMode] = useState<"preview" | "all" | "none">("preview");
  const [overrides, setOverrides] = useState<Record<string, boolean>>({});
  const open = (key: string) => overrides[key] ?? mode !== "none";
  const toggle = (key: string) =>
    setOverrides((previous) => ({
      ...previous,
      [key]: !(previous[key] ?? mode !== "none"),
    }));
  const groups = new Map<string, TreeRow[]>();
  for (const row of rows) {
    if (!groups.has(row.branch.hash)) groups.set(row.branch.hash, []);
    groups.get(row.branch.hash)!.push(row);
  }
  const levels: [Level, string, string][] = [
    ["well", t("Poço"), "1"],
    ["file", counts[0][0], counts[0][1]],
    ["logical", counts[1][0], counts[1][1]],
    ["frame", counts[2][0], counts[2][1]],
    ["curve", counts[3][0], counts[3][1]],
  ];
  function children<T>(
    key: string,
    items: T[],
    limit: number,
    render: (item: T, index: number) => ReactNode,
  ) {
    if (!items.length) return null;
    const showAll = overrides[key + "/more"] ?? mode === "all";
    const visible = showAll ? items : items.slice(0, limit);
    return <ul className="flow-children">{visible.map(render)}</ul>;
  }
  function more(key: string, total: number, limit: number) {
    if (
      !open(key) ||
      total <= limit ||
      (overrides[key + "/more"] ?? mode === "all")
    )
      return;
    return (
      <button
        className="node-more"
        type="button"
        onClick={() =>
          setOverrides((prev) => ({ ...prev, [key + "/more"]: true }))
        }
      >
        {t("Mais {count}", { count: number(total - limit) })}
      </button>
    );
  }
  type Frame = TreeRow["logical"]["frames"][number];
  function renderCurve(curve: Frame["curves"][number], i: number) {
    return (
      <li key={i} className="flow-entry" data-curve={curve.name ?? ""}>
        <NodeCard
          level="curve"
          name={curve.name || "—"}
          caption={curve.unit || "—"}
        />
      </li>
    );
  }
  function renderFrame(frame: Frame, key: string) {
    return (
      <li className="flow-entry" key={key} data-frame={frame.name ?? ""}>
        <NodeCard
          level="frame"
          detail={more(key, frame.curves.length, 2)}
          name={frame.name || "—"}
          caption={t("{count} curvas", { count: number(frame.curves.length) })}
          expanded={open(key)}
          toggle={frame.curves.length ? () => toggle(key) : undefined}
        />
        {open(key) && frame.curves.length > 0 && (
          <div
            className="flow-leaves"
            role="group"
            aria-label={frame.name || t("Curvas")}
          >
            {children(key, frame.curves, 2, renderCurve)}
          </div>
        )}
      </li>
    );
  }
  function renderLogical({ branch, logical }: TreeRow) {
    const key = branch.hash + "/" + branch.index;
    return (
      <li className="flow-entry" key={key} data-lf={branch.index}>
        <NodeCard
          level="logical"
          detail={more(key, logical.frames.length, 2)}
          name={logical.name || "—"}
          caption={t("Arquivo lógico") + " " + number(branch.index + 1)}
          expanded={open(key)}
          toggle={logical.frames.length ? () => toggle(key) : undefined}
        />
        {open(key) &&
          children(key, logical.frames, 2, (frame, i) =>
            renderFrame(frame, key + "/" + i),
          )}
      </li>
    );
  }
  function renderFile([hash, group]: [string, TreeRow[]]) {
    const file = group[0].branch;
    return (
      <li className="flow-entry" key={hash} data-file={hash}>
        <NodeCard
          level="file"
          detail={more(hash, group.length, 2)}
          name={file.name}
          caption={file.fileId ? t("Biblioteca") : t("Arquivo local")}
          expanded={open(hash)}
          toggle={() => toggle(hash)}
        />
        {open(hash) && children(hash, group, 2, renderLogical)}
      </li>
    );
  }
  function reset(next: "none" | "all") {
    setMode(next);
    setOverrides({});
  }
  return (
    <>
      <div className="model-tools">
        <button type="button" onClick={() => reset("all")}>
          <ChevronsUpDown size={14} />
          {t("Expandir tudo")}
        </button>
        <button type="button" onClick={() => reset("none")}>
          <ChevronsDownUp size={14} />
          {t("Recolher tudo")}
        </button>
      </div>
      <div
        className="flow-viewport"
        role="region"
        aria-label={t("Relações")}
        tabIndex={0}
      >
        <div className="flow-board">
          <div className="flow-headings">
            {levels.map(([level, text, count]) => {
              const Icon = level === "curve" ? Waves : icons[level];
              return (
                <div key={level} data-level={level}>
                  <span className="level-badge">
                    <Icon size={13} />
                  </span>
                  {text}
                  <span className="level-count">{count}</span>
                </div>
              );
            })}
          </div>
          <div className="flow-root">
            <NodeCard
              level="well"
              name={well}
              expanded={open("well")}
              toggle={() => toggle("well")}
              detail={
                <>
                  <dl>
                    {[...counts, ...related].map(([name, n]) => (
                      <div key={name}>
                        <dt>{name}</dt>
                        <dd>{n}</dd>
                      </div>
                    ))}
                  </dl>
                  {more("well", groups.size, 4)}
                </>
              }
            />
            {open("well") && children("well", [...groups], 4, renderFile)}
          </div>
        </div>
      </div>
    </>
  );
}
