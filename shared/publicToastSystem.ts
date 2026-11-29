import { publicSocialProofDisclaimer } from "./publicSocialProof";

export type PublicToastTemplate = {
  id: string | number;
  title: string;
  message: string;
  disclaimer: string;
};

// Generated events must always remain identifiable as simulations.
const simulationHeader = "Simulação";

export type PublicToastSettings = {
  useSimulationNotices: boolean;
  enabled: boolean;
  showSimulationNotice: boolean;
  headerMessage: string;
  footerMessage: string;
  headerColor: string;
  nameColor: string;
  messageColor: string;
  footerColor: string;
  initialDelaySeconds: number;
  intervalMinSeconds: number;
  intervalMaxSeconds: number;
  visibleSeconds: number;
};

export const PUBLIC_TOAST_CATEGORY = "public-toast-config";
export const PUBLIC_TOAST_TEMPLATE_TYPE = "social-proof-template";
export const PUBLIC_TOAST_SETTINGS_TYPE = "social-proof-settings";

export const publicToastDefaultSettings: PublicToastSettings = {
  enabled: false,
  useSimulationNotices: false,
  showSimulationNotice: true,
  headerMessage: "Acontecendo agora 🕒",
  footerMessage: "Exemplo de atividade simulada.",
  headerColor: "#FACC15",
  nameColor: "#38BDF8",
  messageColor: "#FFFFFF",
  footerColor: "#F9A8D4",
  initialDelaySeconds: 12,
  intervalMinSeconds: 22,
  intervalMaxSeconds: 60,
  visibleSeconds: 5,
};

export const publicToastDefaultTemplates: readonly PublicToastTemplate[] = [
  { id: "default-registration", title: "Cadastro", message: "{{nome}} acabou de se cadastrar", disclaimer: "Exemplo de atividade simulada." },
  { id: "default-purchase", title: "Aquisição", message: "{{nome}} acabou de adquirir o programa", disclaimer: "Exemplo de atividade simulada." },
  { id: "default-group-entry", title: "Entrada no grupo", message: "{{nome}} entrou para o grupo", disclaimer: "Exemplo de atividade simulada." },
  { id: "default-view", title: "Visualização", message: "{{nome}} está visualizando agora", disclaimer: "Exemplo de atividade simulada." },
  { id: "default-start", title: "Início", message: "{{nome}} acabou de iniciar o programa", disclaimer: "Exemplo de atividade simulada." },
  { id: "default-slot", title: "Vaga garantida", message: "{{nome}} acabou de garantir sua vaga", disclaimer: "Exemplo de atividade simulada." },
];

export const publicToastNames = [
  "Ana", "Bruno", "Camila", "Carlos", "Daniel", "Eduardo", "Elaine", "Felipe", "Fernanda", "Gabriel",
  "Isabela", "João", "Julia", "Larissa", "Lucas", "Marcos", "Mariana", "Mateus", "Patricia", "Paulo",
  "Rafael", "Renata", "Ricardo", "Roberta", "Sabrina", "Thiago", "Vanessa", "Vinicius", "Aline", "Amanda",
] as const;

export const publicToastSurnames = [
  "Silva", "Santos", "Oliveira", "Souza", "Rodrigues", "Ferreira", "Alves", "Pereira", "Lima", "Gomes",
  "Costa", "Ribeiro", "Martins", "Carvalho", "Almeida", "Lopes", "Soares", "Fernandes", "Vieira", "Barbosa",
  "Rocha", "Dias", "Andrade", "Moreira", "Nunes", "Marques", "Machado", "Mendes", "Freitas", "Cardoso",
] as const;

export const publicToastCities = [
  "São Paulo", "Rio de Janeiro", "Belo Horizonte", "Curitiba", "Recife", "Salvador", "Fortaleza", "Brasília",
  "Goiânia", "Manaus", "Belém", "Porto Alegre", "Florianópolis", "Campinas", "Natal", "João Pessoa",
] as const;

function normalizeColor(value: unknown, fallback: string) {
  const color = String(value ?? "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color.toUpperCase() : fallback;
}

export function normalizePublicToastSettings(value: Partial<PublicToastSettings> | null | undefined): PublicToastSettings {
  const next = { ...publicToastDefaultSettings, ...(value ?? {}) };
  const initialDelaySeconds = Math.max(1, Math.min(300, Number(next.initialDelaySeconds) || publicToastDefaultSettings.initialDelaySeconds));
  const intervalMinSeconds = Math.max(5, Math.min(600, Number(next.intervalMinSeconds) || publicToastDefaultSettings.intervalMinSeconds));
  const intervalMaxSeconds = Math.max(intervalMinSeconds, Math.min(900, Number(next.intervalMaxSeconds) || publicToastDefaultSettings.intervalMaxSeconds));
  const visibleSeconds = Math.max(2, Math.min(30, Number(next.visibleSeconds) || publicToastDefaultSettings.visibleSeconds));
  return {
    enabled: Boolean(next.enabled),
    useSimulationNotices: next.useSimulationNotices === true,
    showSimulationNotice: Boolean(next.showSimulationNotice),
    headerMessage: String(next.headerMessage ?? publicToastDefaultSettings.headerMessage).trim().slice(0, 120),
    footerMessage: String(next.footerMessage ?? publicToastDefaultSettings.footerMessage).trim().slice(0, 500),
    headerColor: normalizeColor(next.headerColor, publicToastDefaultSettings.headerColor),
    nameColor: normalizeColor(next.nameColor, publicToastDefaultSettings.nameColor),
    messageColor: normalizeColor(next.messageColor, publicToastDefaultSettings.messageColor),
    footerColor: normalizeColor(next.footerColor, publicToastDefaultSettings.footerColor),
    initialDelaySeconds,
    intervalMinSeconds,
    intervalMaxSeconds,
    visibleSeconds,
  };
}

/** Persisted configuration must be valid before public notifications can run. */
export function readPublicToastSettings(value: unknown): PublicToastSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const settings = value as Record<string, unknown>;
  if (typeof settings.enabled !== "boolean" || typeof settings.showSimulationNotice !== "boolean") return null;
  // Existing records predate the switch; retain their configured copy by default.
  // The obsolete dropdown field, if present, is ignored.
  if (settings.useSimulationNotices !== undefined && typeof settings.useSimulationNotices !== "boolean") return null;
  for (const key of ["headerMessage", "footerMessage"]) {
    if (typeof settings[key] !== "string") return null;
  }
  for (const key of ["headerColor", "nameColor", "messageColor", "footerColor"]) {
    if (typeof settings[key] !== "string" || !/^#[0-9a-fA-F]{6}$/.test(settings[key] as string)) return null;
  }
  const limits = { initialDelaySeconds: [1, 300], intervalMinSeconds: [5, 600], intervalMaxSeconds: [5, 900], visibleSeconds: [2, 30] } as const;
  for (const [key, [min, max]] of Object.entries(limits)) {
    const seconds = settings[key];
    if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < min || seconds > max) return null;
  }
  if ((settings.intervalMaxSeconds as number) < (settings.intervalMinSeconds as number)) return null;
  return normalizePublicToastSettings(settings as Partial<PublicToastSettings>);
}

export type PublicToastResponse = { templates: PublicToastTemplate[]; settings: PublicToastSettings | null };

/** A missing or malformed public response never authorizes the default templates. */
export function readPublicToastResponse(value: unknown): PublicToastResponse | null {
  if (!value || typeof value !== "object") return null;
  const response = value as Record<string, unknown>;
  const settings = readPublicToastSettings(response.settings);
  if (!settings || !Array.isArray(response.templates)) return null;
  if (!response.templates.every((item: unknown) => {
    if (!item || typeof item !== "object") return false;
    const template = item as Record<string, unknown>;
    return (typeof template.id === "string" || typeof template.id === "number") &&
      typeof template.title === "string" && typeof template.message === "string" &&
      template.message.trim().length > 0 && typeof template.disclaimer === "string";
  })) return null;
  return { settings, templates: response.templates as PublicToastTemplate[] };
}


/** The old seed asserted that generated notices were verified recent events. */
export function isLegacyPublicToastFooter(value: string): boolean {
  return value.trim().replace(/\s+/g, " ").replace(/[.!]+$/, "").toLocaleLowerCase("pt-BR") ===
    "esta atividade representa um evento registrado nos últimos minutos";
}

/** Select display copy without mutating the saved administrative texts. */
export function getPublicToastPresentation(settings: Pick<PublicToastSettings, "showSimulationNotice" | "headerMessage" | "footerMessage" | "useSimulationNotices">) {
  const showSimulationHeader = settings.showSimulationNotice && settings.useSimulationNotices;
  return {
    simulationLabel: showSimulationHeader ? "" : simulationHeader,
    headerMessage: settings.showSimulationNotice ? (settings.useSimulationNotices ? simulationHeader : settings.headerMessage) : "",
    footerMessage: settings.showSimulationNotice
      ? (settings.useSimulationNotices ? publicSocialProofDisclaimer : isLegacyPublicToastFooter(settings.footerMessage) ? "" : settings.footerMessage)
      : "",
  };
}
