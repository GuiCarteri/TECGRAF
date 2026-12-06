"use client";
import { useEffect, useRef, useState } from "react";
import { useHydrated } from "./use-hydrated";
import { useI18n } from "@/lib/i18n/provider";
import type { CatalogFile } from "@/lib/catalog";

const tracks = [
  { name: "GR", unit: "gAPI", color: "#57e8ae", max: 150 },
  { name: "RHOB", unit: "g/cm³", color: "#ffa28d", max: 3 },
  { name: "NPHI", unit: "v/v", color: "#91c9ff", max: 0.6 },
];
const bound = (n: number, min: number, max: number) =>
  Math.max(min, Math.min(n, max));
function reading(depth: number, track: number) {
  const d = depth * (1 + track * 0.17);
  return (
    0.48 +
    0.19 * Math.sin(d * 0.14) +
    0.1 * Math.sin(d * 0.53) +
    0.07 * Math.sin(d * 1.8) +
    0.055 * Math.cos(d * 0.032)
  );
}
function Demo() {
  const hydrated = useHydrated();
  const { translate: t, number } = useI18n();
  const [start, setStart] = useState(1200),
    [span, setSpan] = useState(100);
  const drag = useRef<{ y: number; depth: number } | null>(null);
  function move(n: number) {
    setStart(bound(n, 1000, 1800 - span));
  }
  function zoom(n: number) {
    const next = bound(n, 20, 300);
    setSpan(next);
    setStart(bound(start + (span - next) / 2, 1000, 1800 - next));
  }
  return (
    <section
      className="strata-instrument"
      id="profile-demo"
      aria-label={t("Perfil sintético interativo")}
    >
      <div className="log-head">
        <b>{t("Perfil sintético interativo")}</b>
        <span>
          {number(start, { maximumFractionDigits: 0 })}–
          {number(start + span, { maximumFractionDigits: 0 })} m
        </span>
      </div>
      <div className="log-names">
        {tracks.map((tr) => (
          <span key={tr.name} style={{ color: tr.color }}>
            {tr.name} <small>{tr.unit}</small>
          </span>
        ))}
      </div>
      <svg
        viewBox="0 0 500 290"
        role="img"
        aria-label={t("Perfil sintético interativo")}
        onPointerDown={(e) => {
          drag.current = { y: e.clientY, depth: start };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onPointerMove={(e) => {
          if (drag.current)
            move(
              drag.current.depth -
                ((e.clientY - drag.current.y) * span) /
                  e.currentTarget.getBoundingClientRect().height,
            );
        }}
      >
        <rect width="500" height="290" fill="transparent" pointerEvents="all" />
        {Array.from({ length: 6 }, (_, i) => (
          <g key={i}>
            <path d={`M48 ${8 + i * 54}h448`} stroke="#314956" />
            <text x="2" y={13 + i * 54} fill="#b8cbd4" fontSize="12">
              {number(start + (i * span) / 5, { maximumFractionDigits: 0 })}
            </text>
          </g>
        ))}
        {tracks.map((tr, k) => (
          <g key={tr.name}>
            <path d={`M${52 + k * 148} 0v290`} stroke="#38515d" />
            <path
              data-curve
              pathLength={1}
              fill="none"
              stroke={tr.color}
              strokeWidth="2.3"
              d={Array.from(
                { length: 221 },
                (_, i) =>
                  (i ? "L" : "M") +
                  (
                    52 +
                    k * 148 +
                    reading(start + (i * span) / 220, k) * 141
                  ).toFixed(2) +
                  " " +
                  (8 + (i * 270) / 220).toFixed(2),
              ).join(" ")}
            />
          </g>
        ))}
      </svg>
      <div className="log-controls">
        <button
          disabled={!hydrated}
          onClick={() => zoom(span / 1.5)}
          aria-label={t("Ampliar")}
        >
          ＋
        </button>
        <button
          disabled={!hydrated}
          onClick={() => zoom(span * 1.5)}
          aria-label={t("Reduzir")}
        >
          −
        </button>
        <input
          aria-label={t("Profundidade")}
          type="range"
          disabled={!hydrated}
          min={1000}
          max={1800 - span}
          value={start}
          onChange={(e) => move(+e.target.value)}
        />
      </div>
    </section>
  );
}
function catalogMetrics(files: CatalogFile[]) {
  const wells = new Set<string>();
  let channels = 0,
    meters = 0;
  for (const f of files) {
    for (const well of f.summary?.wells.length ? f.summary.wells : [f.well])
      if (well) wells.add(well);
    channels += f.summary?.channels.length ?? 0;
    let end = -Infinity;
    for (const [a, b] of [...(f.summary?.ranges ?? [])].sort(
      (a, b) => a[0] - b[0],
    )) {
      meters += Math.max(0, b - Math.max(end, a));
      end = Math.max(end, b);
    }
  }
  return [wells.size, channels, meters];
}
const chapters = [
  [
    "Catálogo",
    "Encontre poços, ferramentas e curvas nos arquivos publicados.",
    "#catalog",
    "catalog",
  ],
  [
    "Visualizador",
    "Compare as respostas das curvas na mesma profundidade.",
    "/viewer",
    "viewer",
  ],
  [
    "Árvore de poços",
    "Veja a relação entre os poços de cimentação em uma árvore interativa.",
    "/wells",
    "tree",
  ],
  [
    "Meus rascunhos",
    "Guarde interpretações e retome a leitura pela versão salva.",
    "/account",
    "drafts",
  ],
  [
    "Galeria da pasta local",
    "Explore arquivos no navegador, direto da sua pasta.",
    "/viewer",
    "gallery",
  ],
] as const;
/** Ilustrações animadas (CSS) dos cartões: decorativas, sem dados reais. */
function Art({ kind }: { kind: (typeof chapters)[number][3] }) {
  return (
    <div className={"tile-art art-" + kind} aria-hidden="true">
      {kind === "catalog" &&
        [0, 1, 2, 3].map((i) => <i key={i} style={{ "--i": i } as React.CSSProperties} />)}
      {kind === "viewer" && (
        <svg viewBox="0 0 160 120" preserveAspectRatio="none">
          {[18, 54, 90].map((x, i) => (
            <path
              key={x}
              d={`M${x} 0 q ${14 + i * 4} 15 0 30 t 0 30 t 0 30 t 0 30 t 0 30`}
              style={{ "--i": i } as React.CSSProperties}
            />
          ))}
        </svg>
      )}
      {kind === "tree" && (
        <svg viewBox="0 0 160 120">
          <path d="M80 18v26M80 44H34v26M80 44h46v26M34 70v32M126 70v32" />
          {[
            [80, 18],
            [34, 70],
            [126, 70],
            [34, 102],
            [126, 102],
          ].map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r="8" style={{ "--i": i } as React.CSSProperties} />
          ))}
        </svg>
      )}
      {kind === "drafts" &&
        [0, 1, 2].map((i) => <i key={i} style={{ "--i": i } as React.CSSProperties} />)}
      {kind === "gallery" &&
        Array.from({ length: 8 }, (_, i) => (
          <i key={i} style={{ "--i": i } as React.CSSProperties} />
        ))}
    </div>
  );
}
export function Landing({
  files,
  ready,
}: {
  files: CatalogFile[];
  ready: boolean;
}) {
  const { translate: t, number } = useI18n();
  const root = useRef<HTMLDivElement>(null),
    metrics = useRef<HTMLDivElement>(null);
  const [fraction, setFraction] = useState(0);
  // Rolagem: inclina e aproxima o instrumento do herói (--hero: 0 → 1).
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      node.style.setProperty("--hero", String(bound(scrollY / (innerHeight * 0.8), 0, 1)));
    };
    const update = () => {
      if (!frame) frame = requestAnimationFrame(paint);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", update);
    };
  }, []);
  // Revelação suave dos blocos ao entrarem na tela.
  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const items = node.querySelectorAll<HTMLElement>("[data-reveal]");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.add("is-in");
            observer.unobserve(e.target);
          }
      },
      { threshold: 0.15, rootMargin: "0px 0px -6% 0px" },
    );
    items.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!metrics.current || !ready) return;
    let frame = 0;
    const observer = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      const start = performance.now();
      const step = (now: number) => {
        const n = matchMedia("(prefers-reduced-motion: reduce)").matches
          ? 1
          : bound((now - start) / 650, 0, 1);
        setFraction(n);
        if (n < 1) frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    observer.observe(metrics.current);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [ready]);
  return (
    <div className="strata-landing" ref={root}>
      <div className="strata-hero">
        <div className="hero-copy">
          <span>DLIS RP66 V1</span>
          <h1>{t("Por dentro do poço.")}</h1>
          <p>{t("Explore cada curva, da primeira amostra à interpretação.")}</p>
          <div className="hero-actions">
            <a href="#catalog" className="button primary">
              {t("Biblioteca pública")} ↘
            </a>
            <a href="/viewer" className="hero-link">
              {t("Abrir visualizador")} ›
            </a>
          </div>
        </div>
        <div className="hero-stage">
          <i className="orb orb-a" aria-hidden="true" />
          <i className="orb orb-b" aria-hidden="true" />
          <div className="hero-device">
            <Demo />
          </div>
        </div>
      </div>
      <section className="tiles" aria-labelledby="tiles-title">
        <h2 id="tiles-title" data-reveal>
          {t("Explore o STRATA.")}
        </h2>
        <div className="tile-grid">
          {chapters.map(([name, desc, href, kind], i) => (
            <a
              key={name}
              href={href}
              className={"tile tile-" + kind}
              data-reveal
              style={{ "--d": i * 70 + "ms" } as React.CSSProperties}
            >
              <div className="tile-copy">
                <h3>{t(name)}</h3>
                <p>{t(desc)}</p>
                <span className="tile-more">{t("Saiba mais")} ›</span>
              </div>
              <Art kind={kind} />
            </a>
          ))}
        </div>
      </section>
      <div className="well-counts" ref={metrics} data-reveal>
        {catalogMetrics(files).map((n, i) => (
          <div key={i}>
            <b>{ready ? number(Math.round(n * fraction)) : "—"}</b>
            <span>
              {t(
                (
                  [
                    "Poços na biblioteca",
                    "Curvas catalogadas",
                    "Metros perfilados por arquivo",
                  ] as const
                )[i],
              )}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
