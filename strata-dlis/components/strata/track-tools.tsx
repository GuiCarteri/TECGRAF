"use client";
import { useState } from "react";
import { Download, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n/provider";
import { exportTrackPNG, type Track } from "@/lib/dlis/plotting";
import { curveStyle, defaultScale } from "@/lib/dlis/profile-curves";
export function TrackTools({
  track,
  from,
  to,
  agc,
  onRange, onStyle,
}: {
  track: Track;
  from: number;
  to: number;
  agc: boolean;
  onStyle: (style: Pick<Track, "scale" | "inverted" | "color">) => void;
  onRange: (range: number[]) => void;
}) {
  const { translate, message, number } = useI18n();
  const [lo, setLo] = useState(String(track.range[0])),
    [hi, setHi] = useState(String(track.range[1]));
  const automatic = () => {
    const [a, b] = track.rawRange;
    const range = a === b ? [a - 1, b + 1] : [a, b];
    onRange(range);
    setLo(String(range[0]));
    setHi(String(range[1]));
  };
  return (
    <div className="track-tools">
      {track.stride > 1 && (
        <div className="intensity-legend">
          <span>
            {track.kind === "USIT"
              ? [0, 0.3, 2.6, 10].map((value) => number(value)).join(" · ") +
                " MRayl"
              : agc
                ? translate("AGC relativo; não altera os dados")
                : `${number(track.range[0], { maximumSignificantDigits: 3 })} — ${number(track.range[1], { maximumSignificantDigits: 3 })} ${track.channel.units}`}
          </span>
          <i
            style={{
              background:
                track.kind === "USIT"
                  ? "linear-gradient(90deg,#ff0000 0% 3%,#00ffff 3% 26%,#ffffcc 26%,#000 100%)"
                  : "linear-gradient(90deg,#fff,#000)",
            }}
          />
          <small>
            {translate(
              "Cinza: sem dados. Eixo por índice quando não há coordenadas confirmadas.",
            )}
          </small>
        </div>
      )}
      <details><summary>{translate("Aparência da faixa")}</summary>
        <label><input type="checkbox" checked={!!track.inverted} onChange={e => onStyle({inverted:e.target.checked})} /> {translate("Inverter eixo horizontal")}</label>
        {track.stride === 1 && <>
          <label>{translate("Escala")} <select value={track.scale ?? defaultScale(track)} onChange={e => onStyle({scale:e.target.value === "log" ? "log" : "linear"})}>
            <option value="linear">{translate("Linear")}</option><option value="log" disabled={track.rawRange[1] <= 0}>{translate("Logarítmica")}</option>
          </select></label>
          <label>{translate("Cor da curva")} <input type="color" value={track.color ?? curveStyle(track).color} onChange={e => onStyle({color:e.target.value})} /></label>
        </>}
      </details>
      {track.kind !== "USIT" && (
        <details>
          <summary>{translate("Escala visual")}</summary>
          <div className="range-fields">
            <label>
              {translate("Mínimo")}
              <input
                aria-label={`${track.kind} ${translate("Mínimo")}`}
                type="number"
                step="any"
                value={lo}
                onChange={(e) => setLo(e.target.value)}
              />
            </label>
            <label>
              {translate("Máximo")}
              <input
                aria-label={`${track.kind} ${translate("Máximo")}`}
                type="number"
                step="any"
                value={hi}
                onChange={(e) => setHi(e.target.value)}
              />
            </label>
          </div>
          <div className="row">
            <button
              className="button compact"
              onClick={() => {
                const a = Number(lo),
                  b = Number(hi);
                if (
                  lo !== "" &&
                  hi !== "" &&
                  Number.isFinite(a) &&
                  Number.isFinite(b) &&
                  b > a
                )
                  onRange([a, b]);
                else toast.error(translate("Limites de escala inválidos."));
              }}
            >
              {translate("Aplicar")}
            </button>
            <button
              className="icon-button"
              aria-label={translate("Restaurar escala")}
              onClick={automatic}
            >
              <RotateCcw size={14} />
            </button>
          </div>
        </details>
      )}
      <button
        className="button compact"
        disabled={!(to > from)}
        onClick={() =>
          exportTrackPNG(track, from, to, agc).catch((e) =>
            toast.error(message(e.message)),
          )
        }
      >
        <Download size={14} />
        {translate("Exportar gráfico PNG")}
      </button>
    </div>
  );
}
