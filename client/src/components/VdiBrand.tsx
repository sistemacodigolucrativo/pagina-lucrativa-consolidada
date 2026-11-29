import { withAppBase } from "@/lib/devPath";
import "./VdiBrand.css";

export function VdiMark({ className = "", decorative = false }: { className?: string; decorative?: boolean }) {
  return <img
    className={`vdi-brand-mark ${className}`}
    src={withAppBase("/vdi-brasao.avif")}
    alt={decorative ? "" : "Método VDI"}
    width={160}
    height={159}
    decoding="async"
  />;
}

export function VdiBrand({ className = "" }: { className?: string }) {
  return <img
    className={`vdi-horizontal-logo ${className}`}
    src={withAppBase("/vdi-horizontal.avif")}
    alt="Método VDI — O Vendedor de Ideias"
    width={384}
    height={135}
    decoding="async"
  />;
}

export function VdiLoading({ label = "Carregando página" }: { label?: string }) {
  return <div className="vdi-page-loading" role="status" aria-label={label}>
    <VdiMark decorative className="vdi-loading-mark" />
  </div>;
}
