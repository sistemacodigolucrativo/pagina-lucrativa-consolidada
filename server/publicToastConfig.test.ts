import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Express, Request, RequestHandler, Response } from "express";
import { getPublicToastContent } from "./db";
import { registerPublicToastConfig } from "./_core/publicToastConfig";
import {
  PUBLIC_TOAST_CATEGORY,
  PUBLIC_TOAST_SETTINGS_TYPE,
  PUBLIC_TOAST_TEMPLATE_TYPE,
  publicToastDefaultSettings,
  getPublicToastPresentation,
  readPublicToastResponse,
  readPublicToastSettings,
} from "../shared/publicToastSystem";
import { publicSocialProofDisclaimer } from "../shared/publicSocialProof";

vi.mock("./db", () => ({ getPublicToastContent: vi.fn() }));

const settings = {
  ...publicToastDefaultSettings,
  enabled: true,
  showSimulationNotice: false,
  headerMessage: "Cabeçalho personalizado",
  footerMessage: "Rodapé personalizado",
  headerColor: "#ABCDEF",
  nameColor: "#123456",
  messageColor: "#FEDCBA",
  footerColor: "#654321",
  initialDelaySeconds: 47,
  intervalMinSeconds: 31,
  intervalMaxSeconds: 80,
  visibleSeconds: 12,
};

function settingsRecord(body: unknown = settings, status = "published") {
  return { id: 1, kind: "notice", resourceCategory: PUBLIC_TOAST_CATEGORY, resourceType: PUBLIC_TOAST_SETTINGS_TYPE, status, body: JSON.stringify(body) };
}
function model(id: number, status = "published", summary = "{{nome}} exemplo") {
  return { id, kind: "notice", resourceCategory: PUBLIC_TOAST_CATEGORY, resourceType: PUBLIC_TOAST_TEMPLATE_TYPE, status, title: "Modelo " + id, summary, body: JSON.stringify({ disclaimer: "Legado" }) };
}
function rows(...items: object[]) {
  vi.mocked(getPublicToastContent).mockResolvedValue(items as Awaited<ReturnType<typeof getPublicToastContent>>);
}

async function requestConfig(path = "/api/public-toast-config") {
  const handlers = new Map<string, RequestHandler>();
  registerPublicToastConfig({ get: (route: string, handler: RequestHandler) => handlers.set(route, handler) } as unknown as Express, "/vdi");
  const handler = handlers.get(path);
  if (!handler) throw new Error("Endpoint ausente");
  const result = { status: 200, body: undefined as unknown, cache: "" };
  const response = {
    set: (key: string, value: string) => { if (key === "Cache-Control") result.cache = value; return response; },
    status: (code: number) => { result.status = code; return response; },
    json: (body: unknown) => { result.body = body; return response; },
  };
  await handler({} as Request, response as unknown as Response, () => undefined);
  return result;
}

describe("Toast — configuration authority", () => {
  beforeEach(() => vi.resetAllMocks());

  it("preserves all administrative values and selects only published nonempty templates", async () => {
    rows(settingsRecord(), model(2), model(3, "draft"), model(4, "archived"), model(5, "published", " "), { ...model(6), resourceCategory: "other" });
    const result = await requestConfig("/vdi/api/public-toast-config");
    expect(result.status).toBe(200);
    expect(result.cache).toBe("no-store");
    expect(result.body).toEqual({ settings, templates: [{ id: 2, title: "Modelo 2", message: "{{nome}} exemplo", disclaimer: "Legado" }] });
  });

  it("keeps an empty published model list empty instead of restoring seeds", async () => {
    rows(settingsRecord(), model(2, "draft"), model(3, "archived"));
    expect((await requestConfig()).body).toEqual({ settings, templates: [] });
  });

  it("preserves the global disabled flag", async () => {
    const disabled = { ...settings, enabled: false };
    rows(settingsRecord(disabled), model(2));
    expect(readPublicToastResponse((await requestConfig()).body)?.settings?.enabled).toBe(false);
  });

  it("fails closed for missing, archived, draft or invalid settings", async () => {
    for (const record of [null, settingsRecord(settings, "archived"), settingsRecord(settings, "draft"), settingsRecord({ enabled: true }), settingsRecord({ ...settings, enabled: "false" }), { ...settingsRecord(), body: "not-json" }]) {
      rows(...(record ? [record, model(2)] : [model(2)]));
      const result = await requestConfig();
      expect(result.status).toBe(503);
      expect(result.body).toEqual({ settings: null, templates: [] });
    }
  });

  it("fails closed when competing settings records exist without discarding either", async () => {
    rows(settingsRecord(), { ...settingsRecord({ ...settings, enabled: false }), id: 9 }, model(2));
    expect(await requestConfig()).toMatchObject({ status: 503, body: { settings: null, templates: [] } });
  });

  it("fails closed on database errors", async () => {
    vi.mocked(getPublicToastContent).mockRejectedValue(new Error("DB unavailable"));
    const result = await requestConfig();
    expect(result.status).toBe(503);
    expect(result.body).toEqual({ settings: null, templates: [] });
  });

  it("reads the saved configuration again rather than caching an old response", async () => {
    rows(settingsRecord(), model(2));
    expect(readPublicToastResponse((await requestConfig()).body)?.settings?.headerMessage).toBe(settings.headerMessage);
    rows(settingsRecord({ ...settings, headerMessage: "Alterado", enabled: false }), model(2, "archived"));
    expect((await requestConfig()).body).toEqual({ settings: { ...settings, headerMessage: "Alterado", enabled: false }, templates: [] });
  });

  it("reads the persisted toggle from admin settings", async () => {
    const customized = { ...settings, useSimulationNotices: true };
    rows(settingsRecord(customized), model(2));
    expect(readPublicToastResponse((await requestConfig()).body)?.settings).toEqual(customized);
  });

  it("keeps older records compatible and rejects nonboolean toggles", () => {
    const { useSimulationNotices, ...legacy } = settings;
    expect(readPublicToastSettings({ ...legacy, simulationLabel: "Atividade simulada" })).toEqual({ ...legacy, useSimulationNotices: false });
    expect(readPublicToastSettings({ ...legacy, simulationLabel: "Simulação" })).toEqual({ ...legacy, useSimulationNotices: false });
    expect(readPublicToastSettings({ ...settings, useSimulationNotices: "true" })).toBeNull();
  });

  it("selects saved or simulation copy without changing persisted text", () => {
    const configured = { ...settings, showSimulationNotice: true };
    expect(getPublicToastPresentation(configured)).toEqual({
      simulationLabel: "Simulação",
      headerMessage: configured.headerMessage,
      footerMessage: configured.footerMessage,
    });
    const enabled = { ...configured, useSimulationNotices: true };
    expect(getPublicToastPresentation(enabled)).toEqual({
      simulationLabel: "",
      headerMessage: "Simulação",
      footerMessage: publicSocialProofDisclaimer,
    });
    expect(enabled.headerMessage).toBe(configured.headerMessage);
    expect(enabled.footerMessage).toBe(configured.footerMessage);
    expect(getPublicToastPresentation({ ...enabled, useSimulationNotices: false })).toEqual(getPublicToastPresentation(configured));
  });

  it("respects the existing visibility toggle in both modes, keeping short identification", () => {
    for (const useSimulationNotices of [true, false]) {
      expect(getPublicToastPresentation({ ...settings, showSimulationNotice: false, useSimulationNotices })).toEqual({
        simulationLabel: "Simulação", headerMessage: "", footerMessage: "",
      });
    }
  });

  it("does not display or mutate the misleading legacy footer", () => {
    const configured = { ...settings, showSimulationNotice: true, footerMessage: "Esta atividade representa um evento registrado nos últimos minutos." };
    expect(getPublicToastPresentation(configured).footerMessage).toBe("");
    expect(configured.footerMessage).toBe("Esta atividade representa um evento registrado nos últimos minutos.");
    expect(getPublicToastPresentation({ ...configured, footerMessage: "Exemplo personalizado" }).footerMessage).toBe("Exemplo personalizado");
  });

  it("rejects malformed public responses and invalid timings", () => {
    expect(readPublicToastSettings(settings)).toEqual(settings);
    expect(readPublicToastSettings({ ...settings, initialDelaySeconds: 0 })).toBeNull();
    expect(readPublicToastSettings({ ...settings, intervalMaxSeconds: 10 })).toBeNull();
    expect(readPublicToastSettings({ ...settings, visibleSeconds: Infinity })).toBeNull();
    expect(readPublicToastSettings({ ...settings, headerColor: "invalid" })).toBeNull();
    expect(readPublicToastResponse({ settings, templates: [] })).toEqual({ settings, templates: [] });
    expect(readPublicToastResponse({ settings, templates: [{ message: "incomplete" }] })).toBeNull();
    expect(readPublicToastResponse({ settings: null, templates: [] })).toBeNull();
    expect(readPublicToastResponse({ settings })).toBeNull();
  });
});
