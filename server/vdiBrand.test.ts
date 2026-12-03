import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("Identidade visual oficial VDI", () => {
  it("mantém os dois assets oficiais com integridade e prefixo", () => {
    const brand = source("client/src/components/VdiBrand.tsx");
    expect(brand).toContain('withAppBase("/vdi-brasao.avif")');
    expect(brand).toContain('withAppBase("/vdi-horizontal.avif")');
    expect(brand).toContain("O Vendedor de Ideias");
    for (const [path, sha] of [
      ["client/public/vdi-horizontal.avif", "256026f14bc71ac81bbe87ca6e50e029cd61cc01"],
      ["client/public/vdi-brasao.avif", "c78f253222a5d0fa3eca63b6ff0ba9f6b855490d"],
      ["client/public/favicon.ico", "149c08baa2805f873086799ee064e514e6a4a1ab"],
    ]) {
      const asset = readFileSync(resolve(process.cwd(), path));
      const hash = createHash("sha1").update("blob " + asset.length).update(Buffer.from([0])).update(asset).digest("hex");
      expect(hash).toBe(sha);
    }
  });
  it("integra a marca oficial na página pública, painéis e carregamento", () => {
    const home = source("client/src/pages/Home.tsx");
    expect(home.match(/<VdiBrand \/>/g)).toHaveLength(2);
    const dashboard = source("client/src/components/DashboardLayout.tsx");
    expect(dashboard).toContain("<VdiBrand />");
    expect(dashboard).toContain('VdiMark className="dashboard-brand-mark"');
    const html = source("client/index.html");
    expect(html).toContain("%BASE_URL%favicon.ico");
    expect(html).toContain("%BASE_URL%vdi-brasao.avif");
    expect(source("client/src/App.tsx")).toContain("<VdiLoading />");
    expect(source("client/src/pages/PublicHome.tsx")).toContain("<VdiLoading label=");
    expect(source("client/public/vdi-loading.css")).toContain("prefers-reduced-motion");
  });
  it("aplica o brilho animado às menções visíveis e ao lockup, respeitando movimento reduzido", () => {
    const brandCss = source("client/src/components/VdiBrand.css");
    expect(brandCss).toContain(".vdi-brand-phrase::after");
    expect(brandCss).toContain("@keyframes vdi-brand-wave");
    expect(brandCss).toContain("0%, 15% { background-position: 150% center; }");
    expect(brandCss).toContain("75%, 100% { background-position: -100% center; }");
    expect(brandCss).toContain("@media (prefers-reduced-motion: reduce)");
    expect(brandCss).toContain(".vdi-horizontal-lockup__shine");
    expect(source("client/src/components/PublicSalesCopyRuntime.tsx")).toContain("appendVdiBrandText");
    expect(source("client/src/components/PublicSalesCopyRuntime.tsx")).toContain('phrase.setAttribute("aria-label", label)');
    for (const path of [
      "client/src/pages/Home.tsx",
      "client/src/pages/PublicInfoPage.tsx",
      "client/src/pages/ApplicationTracking.tsx",
      "client/src/pages/ApplicationConfirmation.tsx",
      "client/src/pages/ApplicationPayment.tsx",
      "client/src/pages/ApplicationPaymentMethods.tsx",
      "client/src/pages/ApplicationPersonalization.tsx",
      "client/src/components/VioletaNeonActivationCard.tsx",
      "client/src/components/PublicSocialProofToast.tsx",
    ]) expect(source(path)).toContain("VdiBrandText");
    expect(source("dashboard-template/styles.css")).toContain(".brand-logo-wrap::after");
    expect(source("dashboard-template/styles.css")).toContain("@keyframes vdi-brand-wave");
  });

});
