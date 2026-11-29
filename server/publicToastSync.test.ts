import { describe, expect, it } from "vitest";
import { syncPublicToastRecords } from "../scripts/sync-public-toast-content.mjs";
import {
  PUBLIC_TOAST_CATEGORY,
  PUBLIC_TOAST_SETTINGS_TYPE,
  PUBLIC_TOAST_TEMPLATE_TYPE,
  publicToastDefaultSettings,
  publicToastDefaultTemplates,
} from "../shared/publicToastSystem";

type Row = { id: number; kind: string; title: string; summary: string; body: string; resourceCategory: string; resourceType: string; status: string };
function fakeConnection(initial: Row[]) {
  let rows = structuredClone(initial);
  let snapshot = structuredClone(rows);
  let nextId = Math.max(0, ...rows.map(row => row.id)) + 1;
  const statements: string[] = [];
  return {
    get rows() { return rows; },
    statements,
    async beginTransaction() { snapshot = structuredClone(rows); },
    async commit() {},
    async rollback() { rows = snapshot; },
    async execute(sql: string, params: unknown[] = []) {
      statements.push(sql);
      if (sql.includes("SELECT id FROM")) return [[{ id: 1 }]];
      if (sql.includes("COUNT(*)")) {
        const [category, type, third] = params;
        const matches = rows.filter(row => row.kind === "notice" && row.resourceCategory === category &&
          (sql.includes("IN (?, ?)") ? row.resourceType === type || row.resourceType === third : row.resourceType === type) &&
          (!sql.includes("`title` = ?") || row.title === third) &&
          (!sql.includes("'archived'") || row.status !== "archived"));
        return [[{ total: matches.length }]];
      }
      if (sql.includes("UPDATE") && sql.includes("SET `resourceCategory`")) {
        const [category, legacy, first, second] = params;
        let affectedRows = 0;
        for (const row of rows) {
          if (row.kind === "notice" && row.resourceCategory === legacy && (row.resourceType === first || row.resourceType === second)) {
            row.resourceCategory = String(category);
            affectedRows++;
          }
        }
        return [{ affectedRows }];
      }
      if (sql.includes("INSERT INTO")) {
        const [title, summary, body, category, type] = params;
        rows.push({ id: nextId++, kind: "notice", title: String(title), summary: String(summary), body: String(body), resourceCategory: String(category), resourceType: String(type), status: "published" });
        return [{ insertId: nextId - 1 }];
      }
      throw new Error("Unexpected destructive or unsupported statement: " + sql);
    },
  };
}
function record(id: number, resourceType: string, status: string, body: string, resourceCategory = PUBLIC_TOAST_CATEGORY, title = "Personalizado"): Row {
  return { id, kind: "notice", title, summary: "Texto salvo", body, resourceCategory, resourceType, status };
}

describe("Toast deploy synchronization", () => {
  it("preserves customized settings, drafts and archived records, without recreating defaults", async () => {
    const original = [
      record(1, PUBLIC_TOAST_SETTINGS_TYPE, "published", JSON.stringify({ ...publicToastDefaultSettings, headerMessage: "Meu título", enabled: false })),
      record(2, PUBLIC_TOAST_TEMPLATE_TYPE, "archived", '{"disclaimer":"Meu aviso"}', PUBLIC_TOAST_CATEGORY, "Aquisição"),
      record(3, PUBLIC_TOAST_TEMPLATE_TYPE, "draft", '{"disclaimer":"Outro aviso"}', PUBLIC_TOAST_CATEGORY, "Toast Orientação"),
      record(4, PUBLIC_TOAST_TEMPLATE_TYPE, "published", '{"disclaimer":"Legado"}', "Toast"),
      record(5, PUBLIC_TOAST_TEMPLATE_TYPE, "published", "external", "other"),
    ];
    const connection = fakeConnection(original);
    const first = await syncPublicToastRecords(connection);
    expect(first).toMatchObject({ migratedRows: 1, insertedSettings: 0, insertedTemplates: 0 });
    const expected = structuredClone(original);
    expected[3]!.resourceCategory = PUBLIC_TOAST_CATEGORY;
    expect(connection.rows).toEqual(expected);
    expect(await syncPublicToastRecords(connection)).toMatchObject({ migratedRows: 0, insertedSettings: 0, insertedTemplates: 0 });
    expect(connection.rows).toEqual(expected);
    expect(connection.statements.some(sql => /DELETE FROM|SET `body`/.test(sql))).toBe(false);
  });

  it("bootstraps only a completely empty Toast installation, disabled, and is idempotent", async () => {
    const connection = fakeConnection([]);
    expect(await syncPublicToastRecords(connection)).toMatchObject({ insertedSettings: 1, insertedTemplates: publicToastDefaultTemplates.length });
    const settings = connection.rows.find(row => row.resourceType === PUBLIC_TOAST_SETTINGS_TYPE)!;
    expect(JSON.parse(settings.body)).toEqual(publicToastDefaultSettings);
    expect(connection.rows.filter(row => row.resourceType === PUBLIC_TOAST_TEMPLATE_TYPE).map(row => [row.title, row.summary, JSON.parse(row.body).disclaimer])).toEqual(publicToastDefaultTemplates.map(template => [template.title, template.message, template.disclaimer]));
    const snapshot = structuredClone(connection.rows);
    expect(await syncPublicToastRecords(connection)).toMatchObject({ insertedSettings: 0, insertedTemplates: 0 });
    expect(connection.rows).toEqual(snapshot);
  });

  it("does not reseed when every existing record is archived", async () => {
    const original = [record(1, PUBLIC_TOAST_SETTINGS_TYPE, "archived", "{}"), record(2, PUBLIC_TOAST_TEMPLATE_TYPE, "archived", "{}", PUBLIC_TOAST_CATEGORY, "Aquisição")];
    const connection = fakeConnection(original);
    expect(await syncPublicToastRecords(connection)).toMatchObject({ insertedTemplates: 0, insertedSettings: 0 });
    expect(connection.rows).toEqual(original);
  });
});
