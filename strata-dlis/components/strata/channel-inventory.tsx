"use client";
import { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n/provider";
import type { FrameMetadata } from "@/lib/dlis/types";
export function description(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "name" in value)
    return description(value.name);
  return value == null ? "" : JSON.stringify(value);
}
export function ChannelInventory({ frame }: { frame: FrameMetadata }) {
  const { translate: t, number, message } = useI18n();
  const [search, setSearch] = useState(""),
    [sort, setSort] = useState({ col: 0, asc: true });
  const headers = [
    t("Canal"),
    t("Descrição"),
    t("Unidade"),
    t("Dimensão"),
    t("Espaçamento"),
    t("Mínimo"),
    t("Máximo"),
    t("Amostras"),
    t("Nulos (%)"),
    t("Valores nulos"),
  ];
  const rows = useMemo(
    () =>
      frame.channels
        .map((c) => {
          const s = c.statistics;
          return [
            c.name,
            description(c.longName),
            c.units,
            c.dimension.join(" × "),
            frame.spacing,
            s?.min,
            s?.max,
            frame.sampleCount,
            s?.count ? (100 * s.missing) / s.count : null,
            s?.sentinels.join(", "),
          ];
        })
        .filter((r) =>
          r
            .slice(0, 3)
            .some((v) =>
              String(v).toLowerCase().includes(search.toLowerCase()),
            ),
        )
        .sort((a, b) => {
          const x = a[sort.col],
            y = b[sort.col];
          return (
            (typeof x === "number" && typeof y === "number"
              ? x - y
              : String(x ?? "").localeCompare(String(y ?? ""), undefined, {
                  numeric: true,
                })) * (sort.asc ? 1 : -1)
          );
        }),
    [frame, search, sort],
  );
  return (
    <>
      {frame.readError && <p role="alert">{message(frame.readError)}</p>}
      <label>
        {t("Buscar canais")}{" "}
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div className="inspector-scroll">
        <table className="technical-table">
          <thead>
            <tr>
              {headers.map((h, i) => (
                <th
                  key={h}
                  scope="col"
                  aria-sort={
                    i === sort.col
                      ? sort.asc
                        ? "ascending"
                        : "descending"
                      : undefined
                  }
                >
                  <button
                    onClick={() =>
                      setSort({ col: i, asc: i !== sort.col || !sort.asc })
                    }
                  >
                    {h}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                {r.map((v, j) => (
                  <td key={j}>
                    {typeof v === "number"
                      ? number(v, { maximumSignificantDigits: 10 })
                      : v || "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
