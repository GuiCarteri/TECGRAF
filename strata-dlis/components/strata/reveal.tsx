"use client";
import { useEffect, useRef } from "react";
/**
 * Revela o conteúdo ao entrar na tela. Sem JavaScript (ou sem IntersectionObserver)
 * o conteúdo permanece visível: o estado oculto só é armado depois da montagem.
 */
export function Reveal({
  children,
  delay = 0,
  className = "",
}: {
  children: React.ReactNode;
  delay?: number;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      el.classList.add("in");
      return;
    }
    el.dataset.armed = "true";
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
      },
      { threshold: 0.12 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={"reveal " + className}
      style={{ ["--reveal-delay" as any]: delay + "ms" }}
    >
      {children}
    </div>
  );
}
