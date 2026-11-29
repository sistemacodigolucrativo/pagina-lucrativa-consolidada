import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useLocation } from "wouter";
import "./PublicSocialProofToast.css";
import { isPublicSocialProofRoute, publicSocialProofDisclaimer, randomBetween } from "@shared/publicSocialProof";
import {
  normalizePublicToastSettings,
  getPublicToastPresentation,
  publicToastCities,
  publicToastDefaultSettings,
  readPublicToastResponse,
  type PublicToastResponse,
  publicToastNames,
  publicToastSurnames,
  type PublicToastSettings,
  type PublicToastTemplate,
} from "@shared/publicToastSystem";
import { withAppBase } from "@/lib/devPath";

export const PUBLIC_TOAST_PREVIEW_EVENT = "codigo-lucrativo:toast-preview";

type ActiveNotice = {
  message: string;
  displayName: string;
  key: number;
  showHeaderFooter?: boolean;
  showSimulationNotice?: boolean;
  simulationLabel?: PublicToastSettings["simulationLabel"];
  headerMessage?: string;
  footerMessage?: string;
  colors?: Pick<PublicToastSettings, "headerColor" | "nameColor" | "messageColor" | "footerColor">;
};

const EMPTY_TEMPLATES: PublicToastTemplate[] = [];
const CONFIG_REFRESH_MS = 15_000;
const CONFIG_TIMEOUT_MS = 5_000;
type PublicToastPreviewDetail = {
  message: string;
  disclaimer?: string;
  showHeaderFooter?: boolean;
  showSimulationNotice?: boolean;
  simulationLabel?: PublicToastSettings["simulationLabel"];
  headerMessage?: string;
  footerMessage?: string;
  headerColor?: string;
  nameColor?: string;
  messageColor?: string;
  footerColor?: string;
  visibleSeconds?: number;
};

function randomItem<T>(items: readonly T[]): T { return items[Math.floor(Math.random() * items.length)]!; }
function shuffleIndexes(length: number) {
  const indexes = Array.from({ length }, (_, index) => index);
  for (let index = indexes.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [indexes[index], indexes[swapIndex]] = [indexes[swapIndex], indexes[index]];
  }
  return indexes;
}
function pickSessionName(displayedNames: Set<string>) {
  const availableNames = publicToastNames.filter(name => !displayedNames.has(name));
  if (availableNames.length === 0) {
    displayedNames.clear();
    return randomItem(publicToastNames);
  }
  return randomItem(availableNames);
}
function renderTemplate(message: string, displayedNames?: Set<string>) {
  const firstName = displayedNames ? pickSessionName(displayedNames) : randomItem(publicToastNames);
  const surname = randomItem(publicToastSurnames);
  const city = randomItem(publicToastCities);
  if (displayedNames) displayedNames.add(firstName);
  const displayName = `${firstName} ${surname.charAt(0)}.`;
  return { message: message.replaceAll("{{nome}}", displayName).replaceAll("{{cidade}}", city), displayName };
}
function colorizedMessage(message: string, displayName: string, nameColor: string): ReactNode {
  if (!displayName || !message.includes(displayName)) return message;
  const [before, ...rest] = message.split(displayName);
  return <>{before}<span className="public-social-proof-toast-name" style={{ color: nameColor }}>{displayName}</span>{rest.join(displayName)}</>;
}

function isVisibleElement(element: HTMLElement | null) {
  if (!element) return false;
  const rect = element.getBoundingClientRect();
  const style = window.getComputedStyle(element);
  return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none" && style.opacity !== "0";
}

function getFloatingAnchor() {
  const mobileMenu = document.querySelector<HTMLElement>(".mobile-menu-button");
  if (mobileMenu && isVisibleElement(mobileMenu) && window.getComputedStyle(mobileMenu).position === "fixed") return mobileMenu;
  const conversionCta = document.querySelector<HTMLElement>(".public-conversion-cta");
  if (isVisibleElement(conversionCta)) return conversionCta;
  return null;
}

function hasFloatingAnchor() {
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  return Boolean(getFloatingAnchor() || document.querySelector(".site-header"));
}

function positionToastInPageFlow() {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const anchor = getFloatingAnchor();
  const viewportMargin = window.innerWidth <= 650 ? 8 : 18;
  const gap = window.innerWidth <= 650 ? 10 : 14;
  const anchorRect = anchor?.getBoundingClientRect();
  const availableWidth = anchorRect ? Math.max(0, anchorRect.left - viewportMargin - gap) : 0;
  let width: number;
  let left: number;
  let top: number;
  if (anchorRect && availableWidth >= 220) {
    width = Math.min(320, availableWidth);
    left = anchorRect.left - gap - width;
    top = anchorRect.top + (anchorRect.height - (window.innerWidth <= 650 ? 44 : 46)) / 2;
  } else {
    const header = document.querySelector<HTMLElement>(".site-header");
    if (!header) return;
    width = Math.max(0, Math.min(320, window.innerWidth - viewportMargin * 2));
    left = window.innerWidth - width - viewportMargin;
    top = Math.max(header.getBoundingClientRect().bottom, anchorRect?.bottom ?? 0) + viewportMargin;
  }
  document.documentElement.style.setProperty("--public-toast-page-top", `${Math.round(Math.max(viewportMargin, top))}px`);
  document.documentElement.style.setProperty("--public-toast-page-left", `${Math.round(Math.max(viewportMargin, left))}px`);
  document.documentElement.style.setProperty("--public-toast-page-width", `${Math.round(width)}px`);
}

export default function PublicSocialProofToast() {
  const [location] = useLocation();
  const [notice, setNotice] = useState<ActiveNotice | null>(null);
  const [configuration, setConfiguration] = useState<PublicToastResponse | null>(null);
  const templates = configuration?.templates ?? EMPTY_TEMPLATES;
  const settings = configuration?.settings ?? publicToastDefaultSettings;
  const templateOrderRef = useRef<number[]>([]);
  const displayedNamesRef = useRef<Set<string>>(new Set());
  const previewDismissRef = useRef<number | undefined>(undefined);
  const floatingAnchorReadyRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || !isPublicSocialProofRoute(location)) return;
    let frame = 0;
    const updateAnchorState = () => {
      frame = 0;
      floatingAnchorReadyRef.current = hasFloatingAnchor();
      positionToastInPageFlow();
    };
    const scheduleAnchorState = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(updateAnchorState);
    };
    scheduleAnchorState();
    window.addEventListener("scroll", scheduleAnchorState, { passive: true });
    window.addEventListener("resize", scheduleAnchorState);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", scheduleAnchorState);
      window.removeEventListener("resize", scheduleAnchorState);
    };
  }, [location]);

  useEffect(() => {
    if (!isPublicSocialProofRoute(location)) {
      setNotice(null);
    }
  }, [location]);

  useEffect(() => {
    if (isPublicSocialProofRoute(location)) return;
    const handlePreview = (event: Event) => {
      const detail = (event as CustomEvent<PublicToastPreviewDetail>).detail;
      if (!detail?.message?.trim()) return;
      if (previewDismissRef.current !== undefined) window.clearTimeout(previewDismissRef.current);
      const rendered = renderTemplate(detail.message.trim());
      const previewSettings = normalizePublicToastSettings({
        ...settings,
        showHeaderFooter: detail.showHeaderFooter ?? settings.showHeaderFooter,
        showSimulationNotice: detail.showSimulationNotice ?? settings.showSimulationNotice,
        simulationLabel: detail.simulationLabel ?? settings.simulationLabel,
        headerMessage: detail.headerMessage ?? settings.headerMessage,
        footerMessage: detail.footerMessage ?? settings.footerMessage,
        headerColor: detail.headerColor ?? settings.headerColor,
        nameColor: detail.nameColor ?? settings.nameColor,
        messageColor: detail.messageColor ?? settings.messageColor,
        footerColor: detail.footerColor ?? settings.footerColor,
        visibleSeconds: detail.visibleSeconds ?? settings.visibleSeconds,
      });
      setNotice({
        ...rendered,
        key: Date.now(),
        showHeaderFooter: previewSettings.showHeaderFooter,
        showSimulationNotice: previewSettings.showSimulationNotice,
        simulationLabel: previewSettings.simulationLabel,
        headerMessage: previewSettings.headerMessage,
        footerMessage: previewSettings.footerMessage,
        colors: previewSettings,
      });
      const visibleMs = previewSettings.visibleSeconds * 1000;
      previewDismissRef.current = window.setTimeout(() => setNotice(null), visibleMs);
    };
    window.addEventListener(PUBLIC_TOAST_PREVIEW_EVENT, handlePreview);
    return () => {
      window.removeEventListener(PUBLIC_TOAST_PREVIEW_EVENT, handlePreview);
      if (previewDismissRef.current !== undefined) window.clearTimeout(previewDismissRef.current);
    };
  }, [settings, location]);

  useEffect(() => {
    if (!isPublicSocialProofRoute(location)) return;
    setConfiguration(null);
    setNotice(null);
    let cancelled = false;
    let timer: number | undefined;
    let timeout: number | undefined;
    let controller: AbortController | undefined;
    let pending = false;
    const refresh = async () => {
      if (cancelled || pending) return;
      pending = true;
      if (timer !== undefined) window.clearTimeout(timer);
      controller = new AbortController();
      timeout = window.setTimeout(() => controller?.abort(), CONFIG_TIMEOUT_MS);
      try {
        const response = await fetch(withAppBase("/api/public-toast-config"), { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Não foi possível carregar os avisos públicos.");
        const next = readPublicToastResponse(await response.json());
        if (!next) throw new Error("Configuração inválida.");
        if (!cancelled) setConfiguration(current => JSON.stringify(current) === JSON.stringify(next) ? current : next);
      } catch {
        if (!cancelled) {
          setConfiguration(null);
          setNotice(null);
        }
      } finally {
        pending = false;
        if (timeout !== undefined) window.clearTimeout(timeout);
        if (!cancelled) timer = window.setTimeout(() => void refresh(), CONFIG_REFRESH_MS);
      }
    };
    const onFocus = () => { void refresh(); };
    void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      controller?.abort();
      if (timer !== undefined) window.clearTimeout(timer);
      if (timeout !== undefined) window.clearTimeout(timeout);
      window.removeEventListener("focus", onFocus);
    };
  }, [location]);

  useEffect(() => {
    let cancelled = false;
    let nextTimer: number | undefined;
    let dismissTimer: number | undefined;
    const clearTimers = () => { if (nextTimer !== undefined) window.clearTimeout(nextTimer); if (dismissTimer !== undefined) window.clearTimeout(dismissTimer); };
    if (!isPublicSocialProofRoute(location)) return clearTimers;
    setNotice(null);
    if (!settings.enabled || templates.length === 0) return clearTimers;

    const chooseIndex = () => {
      if (templateOrderRef.current.length === 0) {
        templateOrderRef.current = shuffleIndexes(templates.length);
      }
      return templateOrderRef.current.shift() ?? Math.floor(Math.random() * templates.length);
    };
    const scheduleNext = (delay: number) => {
      nextTimer = window.setTimeout(() => {
        if (cancelled) return;
        if (!floatingAnchorReadyRef.current) {
          scheduleNext(1000);
          return;
        }
        const index = chooseIndex();
        const template = templates[index];
        if (!template) return;
        const rendered = renderTemplate(template.message, displayedNamesRef.current);
        setNotice({
          ...rendered,
          key: Date.now(),
        });
        dismissTimer = window.setTimeout(() => {
          if (cancelled) return;
          setNotice(null);
          scheduleNext(randomBetween(settings.intervalMinSeconds * 1000, settings.intervalMaxSeconds * 1000));
        }, settings.visibleSeconds * 1000);
      }, delay);
    };
    templateOrderRef.current = shuffleIndexes(templates.length);
    displayedNamesRef.current = new Set();
    scheduleNext(settings.initialDelaySeconds * 1000);
    return () => { cancelled = true; clearTimers(); };
  }, [location, settings, templates]);

  useEffect(() => {
    if (!notice || !isPublicSocialProofRoute(location)) return;
    positionToastInPageFlow();
  }, [notice, location]);

  if (!notice || (isPublicSocialProofRoute(location) && (!configuration?.settings?.enabled || templates.length === 0))) return null;
  const { simulationLabel, showSimulationNotice, headerMessage, footerMessage } = getPublicToastPresentation({
    showHeaderFooter: notice.showHeaderFooter ?? settings.showHeaderFooter,
    showSimulationNotice: notice.showSimulationNotice ?? settings.showSimulationNotice,
    simulationLabel: notice.simulationLabel ?? settings.simulationLabel,
    headerMessage: notice.headerMessage ?? settings.headerMessage,
    footerMessage: notice.footerMessage ?? settings.footerMessage,
  });
  const colors = notice.colors ?? settings;
  const style = {
    "--toast-header-color": colors.headerColor,
    "--toast-message-color": colors.messageColor,
    "--toast-footer-color": colors.footerColor,
  } as CSSProperties;

  const toast = <aside translate="no" className="public-social-proof-toast public-social-proof-toast-inline" style={style} role="status" aria-live="polite" aria-atomic="true" key={notice.key}>
    <span className="public-social-proof-toast-mark" aria-hidden="true">CL</span>
    <span className="public-social-proof-toast-copy">
      {headerMessage ? <span className="public-social-proof-toast-kicker">{headerMessage}</span> : null}
      <strong><span className="public-social-proof-toast-disclosure">{simulationLabel}: </span>{colorizedMessage(notice.message, notice.displayName, colors.nameColor)}</strong>
      {footerMessage ? <small>{footerMessage}</small> : null}
      {showSimulationNotice ? <small>{publicSocialProofDisclaimer}</small> : null}
    </span>
  </aside>;
  return toast;
}
