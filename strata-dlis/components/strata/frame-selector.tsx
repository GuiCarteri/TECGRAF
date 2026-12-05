"use client";
import type { DlisMetadata } from "@/lib/dlis/types";
import { useI18n } from "@/lib/i18n/provider";

export type FrameScope = { lf: number; frame: string } | null;

export function FrameSelector({
  meta,
  scope,
  change,
}: {
  meta: DlisMetadata;
  scope: FrameScope;
  change: (scope: FrameScope) => void;
}) {
  const { translate: t } = useI18n();
  const lf = scope && meta.logicalFiles[scope.lf];
  return (
    <div className="row inspector-controls">
      <label>
        {t("Arquivo lógico")}
        <select
          aria-label={t("Arquivo lógico")}
          value={scope?.lf ?? ""}
          onChange={(event) => {
            const value = event.target.value;
            const next = meta.logicalFiles[Number(value)];
            change(
              value === ""
                ? null
                : { lf: next.index, frame: next.frames[0]?.key ?? "" },
            );
          }}
        >
          <option value="">{t("Todos os arquivos lógicos")}</option>
          {meta.logicalFiles.map((f) => (
            <option key={f.index} value={f.index}>
              LF {f.index + 1} · {f.id}
            </option>
          ))}
        </select>
      </label>
      {lf && (
        <label>
          {t("Frame de aquisição")}
          <select
            aria-label={t("Frame de aquisição")}
            value={scope.frame}
            disabled={!lf.frames.length}
            onChange={(event) =>
              change({ lf: lf.index, frame: event.target.value })
            }
          >
            {lf.frames.map((f) => (
              <option key={f.key} value={f.key}>
                {f.name} · {f.key}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
