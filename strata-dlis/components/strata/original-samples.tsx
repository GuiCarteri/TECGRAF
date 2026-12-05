"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";
import {
  depthIndex,
  metersFactor,
  nearestSample,
  validity,
} from "@/lib/dlis/core.js";
import type {
  DecodedFrame,
  FrameMetadata,
  ChannelMetadata,
} from "@/lib/dlis/types";
import {
  channelCSV,
  downloadLocal,
  originalText,
} from "@/lib/dlis/inspector-export";

export type SampleSource = {
  lf: number;
  frame: FrameMetadata;
  channel: ChannelMetadata;
  depth: string | null;
};
export type SampleHit = {
  source: SampleSource;
  result: DecodedFrame;
  index: number;
  component: number;
};
type Props = {
  source: SampleSource;
  result: DecodedFrame;
  highlighted?: number;
  component: number;
  setComponent: (v: number) => void;
  onPick: (hit: SampleHit) => void;
};
const rowHeight = 36;
export function OriginalSamples({
  source,
  result,
  highlighted,
  component,
  setComponent,
  onPick,
}: Props) {
  const { translate: t, message } = useI18n();
  const { channel, frame, depth } = source;
  const viewport = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState(0),
    [query, setQuery] = useState(""),
    [metric, setMetric] = useState(false);
  const depths = depth ? result.data[depth] : null;
  const unit = frame.channels.find((c) => c.name === depth)?.units;
  const factor = metric ? (metersFactor(unit) ?? 1) : 1;
  const order = useMemo(() => (depths ? depthIndex(depths) : null), [depths]);
  const stride = result.strides[channel.name],
    col = Math.min(component, stride - 1);
  const count = result.frameCount,
    start = Math.max(
      0,
      Math.min(count - 1, Math.floor(offset / rowHeight) - 3),
    );
  const end = Math.min(count, start + 18);
  const [localRow, setLocalRow] = useState<number>();
  const active = highlighted ?? localRow;
  const pick = (index: number) => {
    setLocalRow(index);
    onPick({ source, result, index, component: col });
  };
  useEffect(() => {
    const el = viewport.current;
    if (!el || active === undefined) return;
    const pos = active * rowHeight;
    if (pos < el.scrollTop || pos + rowHeight > el.scrollTop + el.clientHeight)
      el.scrollTop = Math.max(0, pos - rowHeight * 3);
  }, [active]);
  const go = () => {
    if (!query.trim() || !Number.isFinite(Number(query)) || !depths || !order)
      return;
    const n = nearestSample(depths, order, Number(query) / factor);
    if (n !== null) pick(n);
  };
  return (
    <section aria-label={t("Amostras originais")}>
      {!depths && <p>{t("Componente sem profundidade associada")}</p>}
      <div className="row inspector-controls">
        {depths && (
          <>
            <label>
              {t("Ir para profundidade")} ({metric ? "m" : unit})
              <input
                type="number"
                step="any"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") go();
                }}
              />
            </label>
            <button className="button compact" onClick={go}>
              {t("Ir")}
            </button>
            <label>
              <input
                type="checkbox"
                checked={metric}
                onChange={(e) => setMetric(e.target.checked)}
              />{" "}
              {t("Converter para metros")}
            </label>
          </>
        )}
        {stride > 1 && (
          <label>
            {t("Componente")} (0–{stride - 1})
            <input
              type="number"
              min={0}
              max={stride - 1}
              value={col}
              onChange={(e) =>
                setComponent(
                  Math.max(
                    0,
                    Math.min(stride - 1, Math.trunc(+e.target.value)),
                  ),
                )
              }
            />
          </label>
        )}
        <button
          className="button compact"
          onClick={() =>
            downloadLocal(
              channelCSV(result, frame, channel.name, depth),
              "LF" +
                (source.lf + 1) +
                "-" +
                frame.name +
                "-" +
                channel.name +
                ".csv",
            )
          }
        >
          {t("Exportar canal CSV")}
        </button>
      </div>
      <div
        className="sample-viewport"
        tabIndex={0}
        role="region"
        aria-label={t("Amostras originais")}
        ref={viewport}
        onScroll={(e) => setOffset(e.currentTarget.scrollTop)}
      >
        <table className="technical-table" aria-rowcount={count + 1}>
          <thead>
            <tr>
              {[
                t("Amostra"),
                "Frame №",
                depth
                  ? depth + " [" + (metric ? "m" : unit) + "]"
                  : t("Profundidade"),
                channel.name + " [" + channel.units + "]",
                t("Estado"),
              ].map((h, i) => (
                <th scope="col" key={i}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {start > 0 && (
              <tr aria-hidden="true">
                <td colSpan={5} style={{ height: start * rowHeight }} />
              </tr>
            )}
            {Array.from({ length: end - start }, (_, j) => {
              const i = start + j,
                v = result.data[channel.name][i * stride + col];
              const raw = result.original?.[channel.name];
              const text = raw
                ? originalText(raw[i * stride + col])
                : String(v);
              const state =
                raw && !Number.isFinite(v) && raw[i * stride + col] != null
                  ? "Válido"
                  : validity(v);
              return (
                <tr
                  key={i}
                  aria-rowindex={i + 2}
                  data-selected={i === active}
                  onClick={() => pick(i)}
                >
                  <td>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        pick(i);
                      }}
                    >
                      {i}
                    </button>
                  </td>
                  <td>{result.frameNumbers[i]}</td>
                  <td>
                    {depths && validity(depths[i]) === "Válido"
                      ? String(depths[i] * factor)
                      : "—"}
                  </td>
                  <td>{text}</td>
                  <td>{message(state)}</td>
                </tr>
              );
            })}
            {end < count && (
              <tr aria-hidden="true">
                <td colSpan={5} style={{ height: (count - end) * rowHeight }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
