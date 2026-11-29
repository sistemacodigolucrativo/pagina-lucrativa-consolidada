import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const source = (path: string) => readFileSync(resolve(process.cwd(), path), "utf8");

describe("Identidade visual VDI", () => {
  it("usa o mesmo asset com prefixo de implantação e texto acessível", () => {
    const brand = source("client/src/components/VdiBrand.tsx");
    expect(brand).toContain('withAppBase("/metodo-vdi.webp")');
    expect(brand).toContain("MÉTODO VDI");
    expect(brand).toContain("O VENDEDOR DE IDEIAS");
    const asset = readFileSync(resolve(process.cwd(), "client/public/metodo-vdi.webp"));
    expect(asset.subarray(0, 4).toString()).toBe("RIFF");
    expect(asset.subarray(8, 12).toString()).toBe("WEBP");
  });
  it("integra a marca na página pública e nos painéis compartilhados", () => {
    const home = source("client/src/pages/Home.tsx");
    expect(home).toContain('VdiMark className="brand-mark"');
    expect(home).toContain('VdiMark className="footer-brand-mark"');
    const dashboard = source("client/src/components/DashboardLayout.tsx");
    expect(dashboard.match(/VdiMark className="dashboard-brand-mark"/g)).toHaveLength(2);
    expect(source("client/index.html")).toContain("%BASE_URL%metodo-vdi.webp");
  });
});
