import type { Express } from "express";
import { getPublicToastContent } from "../db";
import {
  PUBLIC_TOAST_CATEGORY,
  PUBLIC_TOAST_SETTINGS_TYPE,
  PUBLIC_TOAST_TEMPLATE_TYPE,
  readPublicToastSettings,
  type PublicToastTemplate,
} from "@shared/publicToastSystem";

function parseDisclaimer(body?: string | null) {
  if (!body) return "";
  try {
    const parsed = JSON.parse(body) as { disclaimer?: string };
    return typeof parsed?.disclaimer === "string" ? parsed.disclaimer : "";
  } catch {
    return body;
  }
}

function parseSettings(body?: string | null) {
  if (!body) return null;
  try {
    return readPublicToastSettings(JSON.parse(body));
  } catch {
    return null;
  }
}

export function registerPublicToastConfig(app: Express, appPrefix = "") {
  const paths = Array.from(new Set(["/api/public-toast-config", appPrefix ? `${appPrefix}/api/public-toast-config` : null].filter((value): value is string => Boolean(value))));
  for (const path of paths) {
    app.get(path, async (_req, res) => {
      res.set("Cache-Control", "no-store");
      try {
        const content = await getPublicToastContent();
        const templates: PublicToastTemplate[] = content
          .filter(item => item.kind === "notice" && item.resourceCategory === PUBLIC_TOAST_CATEGORY && item.resourceType === PUBLIC_TOAST_TEMPLATE_TYPE && item.status === "published")
          .map(item => ({
            id: item.id,
            title: item.title,
            message: item.summary ?? "",
            disclaimer: parseDisclaimer(item.body),
          }))
          .filter(item => item.message.trim().length > 0);
        const settingsItems = content.filter(item => item.kind === "notice" && item.resourceCategory === PUBLIC_TOAST_CATEGORY && item.resourceType === PUBLIC_TOAST_SETTINGS_TYPE && item.status !== "archived");
        // Never choose arbitrarily between conflicting persisted configurations.
        const settingsItem = settingsItems.length === 1 ? settingsItems[0] : undefined;
        const settings = settingsItem?.status === "published" ? parseSettings(settingsItem.body) : null;
        if (!settings) {
          res.status(503).json({ templates: [], settings: null });
          return;
        }
        res.json({ templates, settings });
      } catch (error) {
        console.warn("[PublicToast] Failed to load admin configuration:", error);
        res.status(503).json({ templates: [], settings: null });
      }
    });
  }
}
