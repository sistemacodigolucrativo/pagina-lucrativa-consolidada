import { cloneElement, Fragment, isValidElement, type CSSProperties, type ReactNode } from "react";
import { splitVdiBrandText } from "@shared/vdiBrandText";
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
  const src = withAppBase("/vdi-horizontal.avif");
  return <span className="vdi-horizontal-lockup" style={{ "--vdi-logo-mask": `url("${src}")` } as CSSProperties}>
    <img
      className={`vdi-horizontal-logo ${className}`}
      src={src}
      alt="Método VDI — O Vendedor de Ideias"
      width={384}
      height={135}
      decoding="async"
    />
    <span className="vdi-horizontal-lockup__shine" aria-hidden="true" />
  </span>;
}

function renderBrandText(value: string, keyPrefix: string): ReactNode {
  const parts = splitVdiBrandText(value);
  if (!parts.some(part => part.type === "brand")) return value;
  return parts.map((part, index) => {
    if (part.type === "text") return part.value;
    const label = `${part.method}${part.separator}${part.acronym}`;
    return <span className="vdi-brand-phrase" key={`${keyPrefix}-${index}`} data-vdi-brand={label} role="img" aria-label={label}>
      <span className="vdi-brand-word vdi-brand-word--method">{part.method}</span>
      {part.separator}
      <span className="vdi-brand-word vdi-brand-word--acronym">{part.acronym}</span>
    </span>;
  });
}

function renderBrandNode(node: ReactNode, keyPrefix: string): ReactNode {
  if (typeof node === "string") return renderBrandText(node, keyPrefix);
  if (Array.isArray(node)) return node.map((child, index) => renderBrandNode(child, `${keyPrefix}-${index}`));
  if (isValidElement<{ children?: ReactNode }>(node) && node.props.children !== undefined) {
    return cloneElement(node, { children: renderBrandNode(node.props.children, `${keyPrefix}-children`) });
  }
  return node;
}

export function VdiBrandText({ children }: { children: ReactNode }) {
  return <>{renderBrandNode(children, "vdi-brand")}</>;
}

export function VdiLoading({ label = "Carregando página" }: { label?: string }) {
  return <div className="vdi-page-loading" role="status" aria-label={label}>
    <VdiMark decorative className="vdi-loading-mark" />
  </div>;
}
