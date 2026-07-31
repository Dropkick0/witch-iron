export const DEFAULT_UI_THEME = "witch-iron";
export const NEUTRAL_PROOF_THEME = "neutral-proof";

export type WitchIronDisclosureLevel = "normal" | "advanced" | "debug";

export interface WitchIronThemeDefinition {
  readonly id: string;
  readonly label: string;
  readonly className: string;
  readonly bundled?: boolean;
}

export interface WitchIronThemeApi {
  readonly active: string;
  list(): readonly WitchIronThemeDefinition[];
  register(definition: WitchIronThemeDefinition): void;
  setActive(id: string): Promise<string>;
  apply(): string;
  openShowroom(): void;
}

const themes = new Map<string, WitchIronThemeDefinition>();
let showroom: ComponentShowroom | undefined;
export { announceUiStatus, isVisibleFocusTarget, restoreUiFocus, setAsyncControlState } from "./ui-interactions.ts";

function validTheme(definition: WitchIronThemeDefinition): WitchIronThemeDefinition {
  const id = String(definition.id ?? "").trim();
  const label = String(definition.label ?? "").trim();
  const className = String(definition.className ?? "").trim();
  if (!/^[a-z][a-z0-9-]{1,31}$/u.test(id)) throw new Error("Theme ID must be a short lowercase slug.");
  if (!label || label.length > 80) throw new Error("Theme label must contain 1–80 characters.");
  if (!/^wi-theme-[a-z0-9-]+$/u.test(className)) throw new Error("Theme class must use the wi-theme-* namespace.");
  return Object.freeze({ id, label, className, bundled: definition.bundled === true });
}

export function registerTheme(definition: WitchIronThemeDefinition): void {
  const valid = validTheme(definition);
  if (themes.has(valid.id)) throw new Error(`Theme already registered: ${valid.id}`);
  themes.set(valid.id, valid);
}

function setting<T>(key: string, fallback: T): T {
  try {
    const value = game.settings.get("witch-iron", key);
    return (value === undefined || value === null ? fallback : value) as T;
  } catch {
    return fallback;
  }
}

export function activeThemeId(): string {
  const requested = setting("uiTheme", DEFAULT_UI_THEME);
  return themes.has(requested) ? requested : DEFAULT_UI_THEME;
}

export function applyUiPreferences(): string {
  if (typeof document === "undefined") return activeThemeId();
  const root = document.documentElement;
  const themeId = activeThemeId();
  root.dataset.wiTheme = themeId;
  root.dataset.wiDensity = setting("uiDensity", "standard");
  root.dataset.wiDisclosure = setting<WitchIronDisclosureLevel>("uiDisclosure", "normal");
  root.dataset.wiReadableFont = String(setting("uiReadableFont", false));
  root.dataset.wiReducedOrnament = String(setting("uiReducedOrnament", false));
  root.classList.remove(...[...themes.values()].map((entry) => entry.className));
  root.classList.add(themes.get(themeId)?.className ?? "wi-theme-witch-iron");
  Hooks.callAll("witchIron.themeChanged", themeId);
  return themeId;
}

function decorateSurface(application: any): void {
  const element = application?.element as HTMLElement | undefined;
  if (!element) return;
  element.dataset.wiTheme = activeThemeId();
  element.dataset.wiDisclosure = setting<WitchIronDisclosureLevel>("uiDisclosure", "normal");
  element.dataset.wiDensity = setting("uiDensity", "standard");
}

const ShowroomBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);

export class ComponentShowroom extends ShowroomBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-component-showroom",
    classes: ["witch-iron", "wi-component-showroom-window"],
    position: { width: 980, height: 760 },
    window: { title: "Witch Iron UI Component Showroom", resizable: true },
    actions: {
      async setTheme(this: ComponentShowroom, _event: Event, target: HTMLElement) {
        await themeApi.setActive(target.dataset.themeId ?? DEFAULT_UI_THEME);
      },
      setDisclosure(this: ComponentShowroom, _event: Event, target: HTMLElement) {
        const level = target.dataset.level as WitchIronDisclosureLevel | undefined;
        if (!level || !["normal", "advanced", "debug"].includes(level)) return;
        void game.settings.set("witch-iron", "uiDisclosure", level).then(() => {
          applyUiPreferences();
          this.render();
        });
      },
    },
  };

  static PARTS = {
    main: { template: "systems/witch-iron/templates/ui/component-showroom.hbs", scrollable: [".wi-showroom-body"] },
  };

  async _prepareContext(): Promise<Record<string, unknown>> {
    const active = activeThemeId();
    const disclosure = setting<WitchIronDisclosureLevel>("uiDisclosure", "normal");
    return {
      activeTheme: active,
      disclosure,
      themes: [...themes.values()].map((theme) => ({ ...theme, active: theme.id === active })),
      disclosureLevels: ["normal", "advanced", "debug"].map((level) => ({ level, active: level === disclosure })),
    };
  }
}

export const themeApi: WitchIronThemeApi = Object.freeze({
  get active() { return activeThemeId(); },
  list: () => Object.freeze([...themes.values()]),
  register: registerTheme,
  async setActive(id: string) {
    const next = themes.has(id) ? id : DEFAULT_UI_THEME;
    await game.settings.set("witch-iron", "uiTheme", next);
    applyUiPreferences();
    return next;
  },
  apply: applyUiPreferences,
  openShowroom() {
    showroom ??= new ComponentShowroom();
    void showroom.render(true);
  },
});

export function registerUiFoundation(): void {
  if (themes.size === 0) {
    registerTheme({ id: DEFAULT_UI_THEME, label: "Witch Iron — Inked Field Manual", className: "wi-theme-witch-iron", bundled: true });
    registerTheme({ id: NEUTRAL_PROOF_THEME, label: "Neutral Proof", className: "wi-theme-neutral-proof", bundled: true });
  }
  game.settings.register("witch-iron", "uiTheme", {
    name: "Witch Iron UI Theme",
    hint: "Switch the visual theme for all open Witch Iron surfaces without changing game state.",
    scope: "client", config: true, type: String,
    choices: { [DEFAULT_UI_THEME]: "Witch Iron — Inked Field Manual", [NEUTRAL_PROOF_THEME]: "Neutral Proof" },
    default: DEFAULT_UI_THEME, onChange: applyUiPreferences,
  });
  game.settings.register("witch-iron", "uiDisclosure", {
    name: "Default UI Detail",
    hint: "Normal keeps play concise. Advanced reveals contextual options. Debug opens technical inspectors where authorized.",
    scope: "client", config: true, type: String,
    choices: { normal: "Normal", advanced: "Advanced", debug: "Debug" },
    default: "normal", onChange: applyUiPreferences,
  });
  game.settings.register("witch-iron", "uiDensity", {
    name: "UI Density", scope: "client", config: true, type: String,
    choices: { compact: "Compact", standard: "Standard", comfortable: "Comfortable" },
    default: "standard", onChange: applyUiPreferences,
  });
  game.settings.register("witch-iron", "uiReadableFont", {
    name: "Prefer Readable UI Font", scope: "client", config: true, type: Boolean, default: false,
    onChange: applyUiPreferences,
  });
  game.settings.register("witch-iron", "uiReducedOrnament", {
    name: "Reduce Decorative Treatment", scope: "client", config: true, type: Boolean, default: false,
    onChange: applyUiPreferences,
  });
  applyUiPreferences();
  Hooks.on("renderApplicationV2", decorateSurface);
  Hooks.on("renderChatMessageHTML", (_message: unknown, html: HTMLElement) => {
    html.querySelectorAll<HTMLElement>(".witch-iron").forEach((element) => {
      element.dataset.wiTheme = activeThemeId();
      element.dataset.wiDisclosure = setting("uiDisclosure", "normal");
    });
  });
}
