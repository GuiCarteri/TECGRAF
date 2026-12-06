"use client";
import { ArrowRight, ScanLine } from "lucide-react";
import { useI18n } from "@/lib/i18n/provider";
import { Reveal } from "./reveal";
const TRACKS = ["GR", "CBL", "VDL", "USIT"];
/** Curvas sintéticas e determinísticas (sem Math.random: evita divergência de hidratação). */
function curve(seed: number) {
  const pts: string[] = [];
  for (let i = 0; i <= 60; i++) {
    const y = 8 + i * 5;
    const x =
      50 +
      Math.sin(i * 0.31 + seed) * 18 +
      Math.sin(i * 0.9 + seed * 2) * 8 +
      (i % 17 === 0 ? 10 : 0);
    pts.push(x.toFixed(1) + "," + y);
  }
  return pts.join(" ");
}
export function Hero() {
  const { translate } = useI18n();
  const features: [string, string][] = [
    [
      translate("Visualização no navegador"),
      translate(
        "Seu arquivo é lido no seu computador. Curvas, imagens e amostras originais, sem enviar nada.",
      ),
    ],
    [
      translate("Publicação com revisão"),
      translate(
        "Salve rascunhos, confirme a origem e publique com autorização e conferência de integridade.",
      ),
    ],
    [
      translate("Árvore de poços"),
      translate(
        "Navegue de coleção a campo, poço, run, arquivo e frame em uma árvore interativa.",
      ),
    ],
  ];
  return (
    <>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="hero-eyebrow">STRATA</p>
          <h1 id="hero-title">{translate("Cada amostra do seu poço. Em detalhes.")}</h1>
          <p className="hero-sub">
            {translate(
              "Visualize, catalogue e compartilhe perfis DLIS com rastreabilidade do arquivo à leitura.",
            )}
          </p>
          <div className="hero-actions">
            <a className="button primary pill" href="/viewer">
              <ScanLine size={17} aria-hidden />
              {translate("Abrir um DLIS")}
            </a>
            <a className="link-arrow" href="#biblioteca">
              {translate("Explorar biblioteca")}
              <ArrowRight size={16} aria-hidden />
            </a>
          </div>
        </div>
        <div className="hero-visual" aria-hidden="true">
          {TRACKS.map((t, k) => (
            <div className="hero-track" key={t} style={{ ["--i" as any]: k }}>
              <span>{t}</span>
              <svg viewBox="0 0 100 316" preserveAspectRatio="none">
                <polyline
                  className="hero-line"
                  pathLength={1}
                  points={curve(k * 1.7 + 0.4)}
                />
              </svg>
            </div>
          ))}
        </div>
      </section>
      <section className="feature-row" aria-label={translate("Recursos")}>
        {features.map(([title, text], i) => (
          <Reveal key={title} delay={i * 80}>
            <article className="feature-card">
              <h2>{title}</h2>
              <p>{text}</p>
            </article>
          </Reveal>
        ))}
      </section>
      <span id="biblioteca" className="anchor" />
    </>
  );
}
