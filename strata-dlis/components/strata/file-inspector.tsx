"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/provider";
import { defaultDepthChannel, metersFactor } from "@/lib/dlis/core.js";
import { downloadLocal } from "@/lib/dlis/inspector-export";
import { formatBytes } from "@/lib/api";
import type { DecodedFrame, DlisMetadata, ObjectSet } from "@/lib/dlis/types";
import type { LogPoint } from "@/lib/dlis/points";
import type { FrameScope } from "./frame-selector";
import { ChannelInventory, description } from "./channel-inventory";
import { OriginalSamples, type SampleHit } from "./original-samples";

function Disclosure({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{title}</summary>
      {open && children}
    </details>
  );
}
function ObjectTree({ sets }: { sets: ObjectSet[] }) {
  return sets.map((set, i) => (
    <Disclosure
      key={i}
      title={set.type + " " + set.name + " (" + set.objects.length + ")"}
    >
      {set.objects.map((obj, j) => (
        <Disclosure
          key={j}
          title={[obj.name.origin, obj.name.copy, obj.name.name].join("/")}
        >
          <pre>{JSON.stringify(obj.attributes, null, 2)}</pre>
        </Disclosure>
      ))}
    </Disclosure>
  ));
}

type Props = {
  file: File;
  meta: DlisMetadata;
  scope: FrameScope;
  point: LogPoint | null;
  choices: Record<string, string>;
  toggle: (id: string) => void;
  selected: string;
  onSelect: (id: string) => void;
  onPick: (hit: SampleHit) => void;
  decode: (
    lf: number,
    frame: string,
    channels: string[],
  ) => Promise<DecodedFrame>;
};
export function FileInspector({
  file,
  meta,
  scope,
  point,
  selected,
  choices,
  toggle,
  onSelect,
  onPick,
  decode,
}: Props) {
  const { translate: t, message, locale } = useI18n();
  const [samples, setSamples] = useState(false),
    [component, setComponent] = useState(0);
  const [loaded, setLoaded] = useState<{
    id: string;
    result?: DecodedFrame;
    error?: string;
  }>();
  const sources = useMemo(
    () =>
      meta.logicalFiles.flatMap((lf) =>
        lf.frames.flatMap((frame) => {
          if (scope && (scope.lf !== lf.index || scope.frame !== frame.key))
            return [];
          const depth = defaultDepthChannel(frame) as string | null;
          return frame.channels.map((channel) => ({
            lf: lf.index,
            frame,
            channel,
            depth,
            id: [lf.index, frame.key, channel.key].join("|"),
          }));
        }),
      ),
    [meta, scope],
  );
  const source =
    sources.find((s) => s.id === selected) ??
    sources.find((s) => s.channel.kind === "GR") ??
    sources[0];
  const lf = meta.logicalFiles[scope?.lf ?? source?.lf ?? 0];
  const frame = source?.frame ?? lf?.frames.find((f) => f.key === scope?.frame);
  useEffect(() => {
    if (!samples || !source) return;
    let current = true;
    const channels = [
      ...new Set([
        source.channel.name,
        ...(source.depth ? [source.depth] : []),
      ]),
    ];
    decode(source.lf, source.frame.key, channels).then(
      (result) => {
        if (current) setLoaded({ id: source.id, result });
      },
      (error) => {
        if (current) setLoaded({ id: source.id, error: error.message });
      },
    );
    return () => {
      current = false;
    };
  }, [samples, source, decode]);
  const summary = useMemo(() => {
    const origins = meta.logicalFiles.flatMap(
      (f) => f.origins ?? (f.origin ? [f.origin] : []),
    );
    const unique = (values: unknown[]) =>
      [...new Set(values.filter((v) => v != null && v !== ""))].join(", ") ||
      "—";
    let low = Infinity,
      high = -Infinity;
    for (const f of meta.logicalFiles)
      for (const fr of f.frames) {
        const d = fr.channels.find((c) => c.name === defaultDepthChannel(fr));
        const factor = metersFactor(d?.units);
        if (
          factor != null &&
          d?.statistics?.min != null &&
          d.statistics.max != null
        ) {
          low = Math.min(low, d.statistics.min * factor);
          high = Math.max(high, d.statistics.max * factor);
        }
      }
    return {
      frames: meta.logicalFiles.reduce((a, f) => a + f.frames.length, 0),
      channels: meta.logicalFiles.reduce(
        (a, f) => a + (f.channelCount ?? 0),
        0,
      ),
      well: unique(origins.map((o) => o.wellName)),
      field: unique(origins.map((o) => o.fieldName)),
      company: unique(origins.map((o) => o.company)),
      run: unique(origins.map((o) => o.runNumber)),
      pass: unique(origins.map((o) => o.descentNumber)),
      date: unique(origins.map((o) => o.creationTime)),
      tools: unique(
        meta.logicalFiles.flatMap((f) => f.tools?.map((o) => o.name) ?? []),
      ),
      depth: Number.isFinite(low) ? low + " – " + high + " m" : "—",
    };
  }, [meta]);
  const match =
    point &&
    source &&
    point.logicalFileIndex === source.lf &&
    point.frameKey === source.frame.key &&
    point.channelKey === source.channel.key;
  const rows = [
    [t("Arquivo"), file.name],
    [t("Tamanho"), formatBytes(file.size, locale)],
    [t("Arquivos lógicos"), meta.logicalFiles.length],
    ["Frames", summary.frames],
    [t("Canais"), summary.channels],
    [t("Poço"), summary.well],
    [t("Campo"), summary.field],
    [t("Empresa"), summary.company],
    ["Run", summary.run],
    [t("Passada"), summary.pass],
    [t("Profundidade"), summary.depth],
    [t("Data"), summary.date],
    [t("Ferramentas"), summary.tools],
  ];
  return (
    <section className="panel inspector">
      <h2>{t("Resumo do arquivo")}</h2>
      <dl className="meta-grid">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <button
        className="button compact"
        onClick={() =>
          downloadLocal(
            new Blob(
              [
                JSON.stringify(
                  { name: file.name, size: file.size, ...meta },
                  null,
                  2,
                ),
              ],
              { type: "application/json" },
            ),
            file.name + ".json",
          )
        }
      >
        {t("Exportar metadados JSON")}
      </button>
      {source && (
        <label>
          {t("Canal para inspeção")}{" "}
          <select
            value={source.id}
            onChange={(e) => {
              setComponent(0);
              onSelect(e.target.value);
            }}
          >
            {sources.map((s) => (
              <option key={s.id} value={s.id}>
                LF {s.lf + 1} · {s.frame.name} · {s.channel.name} [
                {s.channel.units}]
              </option>
            ))}
          </select>
        </label>
      )}
      {source &&
        source.channel.kind === "OTHER" &&
        source.depth &&
        source.channel.statistics?.min != null && (
          <div className="row">
            <span>{t("Outros canais")}</span>
            <button
              className="button compact"
              onClick={() => toggle(source.id)}
            >
              {Object.values(choices).includes(source.id)
                ? t("Ocultar faixa")
                : t("Mostrar na faixa")}
            </button>
          </div>
        )}
      {frame && (
        <Disclosure title={t("Tabela de canais") + " · " + frame.name}>
          <ChannelInventory frame={frame} />
        </Disclosure>
      )}
      {source && (
        <details onToggle={(e) => setSamples(e.currentTarget.open)}>
          <summary>{t("Amostras originais")}</summary>
          {samples &&
            (loaded?.id !== source.id ? (
              <p role="status">{t("Carregando…")}</p>
            ) : loaded.error ? (
              <p role="alert">{message(loaded.error)}</p>
            ) : (
              loaded.result && (
                <OriginalSamples
                  key={source.id}
                  source={source}
                  result={loaded.result}
                  component={match ? point.componentIndex : component}
                  setComponent={(n) => {
                    setComponent(n);
                    if (match)
                      onPick({
                        source,
                        result: loaded.result!,
                        index: point.sampleIndex,
                        component: n,
                      });
                  }}
                  highlighted={match ? point.sampleIndex : undefined}
                  onPick={onPick}
                />
              )
            ))}
        </details>
      )}
      {lf && (
        <Disclosure title={t("Parâmetros") + " · LF " + (lf.index + 1)}>
          <table className="technical-table">
            <thead>
              <tr>
                {[t("Nome"), t("Descrição"), t("Unidade"), t("Valores")].map(
                  (k) => (
                    <th scope="col" key={k}>
                      {k}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {lf.parameters.map((p, i) => (
                <tr key={i}>
                  <td>{p.name}</td>
                  <td>{description(p.longName)}</td>
                  <td>{p.units}</td>
                  <td>{p.values.map(description).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Disclosure>
      )}
      {lf && (
        <Disclosure
          title={t("Ferramentas e equipamentos") + " · LF " + (lf.index + 1)}
        >
          <table className="technical-table">
            <thead>
              <tr>
                {[t("Tipo"), t("Nome"), t("Atributos")].map((k) => (
                  <th scope="col" key={k}>
                    {k}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lf.objectSets
                ?.filter((s) => ["TOOL", "EQUIPMENT"].includes(s.type))
                .flatMap((s, i) =>
                  s.objects.map((o, j) => (
                    <tr key={i + "-" + j}>
                      <td>{s.type}</td>
                      <td>{o.name.name}</td>
                      <td>
                        {o.attributes
                          .filter((a) => a.value?.length)
                          .map(
                            (a) =>
                              a.label +
                              " = " +
                              a.value!.map(description).join(", ") +
                              " " +
                              a.units,
                          )
                          .join(" · ")}
                      </td>
                    </tr>
                  )),
                )}
            </tbody>
          </table>
        </Disclosure>
      )}
      <Disclosure title={t("Estrutura do DLIS")}>
        <Disclosure title={t("Rótulo da unidade de armazenamento (SUL)")}>
          <pre>{JSON.stringify(meta.storageLabel, null, 2)}</pre>
        </Disclosure>
        {meta.logicalFiles.map((f) => (
          <Disclosure
            key={f.index}
            title={"LF " + (f.index + 1) + " · " + f.id}
          >
            <ObjectTree sets={f.objectSets ?? []} />
          </Disclosure>
        ))}
      </Disclosure>
    </section>
  );
}
