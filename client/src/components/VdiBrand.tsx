import { withAppBase } from "@/lib/devPath";
import "./VdiBrand.css";

export function VdiMark({ className = "", decorative = false }: { className?: string; decorative?: boolean }) {
  return <img
    className={`vdi-brand-mark ${className}`}
    src={withAppBase("/metodo-vdi.webp")}
    alt={decorative ? "" : "Método VDI"}
    width={192}
    height={192}
    decoding="async"
    style={{ objectFit: "contain", transform: "none", background: "#000", border: 0, boxShadow: "none" }}
  />;
}

export function VdiWordmark() {
  return <span className="vdi-wordmark">
    <strong>MÉTODO VDI</strong>
    <small>O VENDEDOR DE IDEIAS</small>
  </span>;
}

export function VdiBrand() {
  return <span className="vdi-lockup"><VdiMark decorative /><VdiWordmark /></span>;
}
