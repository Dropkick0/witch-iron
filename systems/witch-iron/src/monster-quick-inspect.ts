import { buildActorCombatProfile } from "./combat-profile.ts";
import { buildMobProjection } from "./mob-state.ts";
import { readActorEffectState } from "./effect-state.ts";

const ApplicationBase = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);

export interface MonsterQuickInspectViewer {
  readonly id: string;
  readonly isGM: boolean;
}

export function buildMonsterQuickInspectProjection(actor: FoundryActorDocument, viewer: MonsterQuickInspectViewer): Readonly<Record<string, any>> {
  if (actor.type !== "npc") throw new Error("Monster Quick Inspect accepts NPC Actors only.");
  const profile = buildActorCombatProfile(actor);
  const selected = profile.equippedWeapons.length === 1 ? profile.equippedWeapons[0] : undefined;
  const stats = actor.system.stats ?? {};
  const canControl = viewer.isGM || actor.isOwner || actor.testUserPermission?.(viewer.id, "OWNER") === true;
  const conditions = (actor.system.conditions ?? []).filter((entry) => entry.rating > 0).map((entry) => ({
    label: title(entry.id),
    rating: entry.rating,
    location: entry.location ? title(entry.location) : "",
  }));
  const qualities = Array.isArray(actor.system.qualities) ? actor.system.qualities.map(String) : [];
  const specialized = Array.isArray(actor.system.specialized) ? actor.system.specialized.map(String) : [];
  const inept = Array.isArray(actor.system.inept) ? actor.system.inept.map(String) : [];
  const statuses = readActorEffectState(actor).statuses.map((entry) => title(entry.statusId));
  const mob = buildMobProjection(actor, viewer);
  return freeze({
    actorUuid: actor.uuid,
    name: actor.name,
    img: actor.img ?? "",
    hasPortrait: Boolean(actor.img && !actor.img.includes("mystery-man") && !actor.img.includes("mystery")),
    stats: [
      { label: "HD", value: Number(actor.system.hd ?? 1) },
      { label: "Score", value: Number(stats.score ?? 0) },
      { label: "Damage", value: Number(stats.damage ?? 0) },
      { label: "Soak", value: Number(stats.soak ?? 0) },
      { label: "Speed", value: Number(stats.speed ?? 0) },
      { label: "Attacks", value: Number(stats.attacks ?? 0) },
    ],
    specialized, inept, qualities, flaw: String(actor.system.flaw ?? ""), conditions, statuses,
    hasSpecialized: specialized.length > 0,
    hasInept: inept.length > 0,
    hasQualities: qualities.length > 0,
    hasConditions: conditions.length > 0,
    hasStatuses: statuses.length > 0,
    hasDetails: specialized.length + inept.length + qualities.length + conditions.length + statuses.length > 0 || Boolean(actor.system.flaw),
    mob: { ...mob, scaleLabel: title(mob.scale) },
    weapon: selected ? {
      itemId: selected.itemId,
      name: selected.name,
      damage: selected.effectiveDamage,
      wear: `${selected.wearState.current}/${selected.wearState.maximum}`,
      status: selected.configurationStatus === "configured" && !selected.destroyed ? "Equipped" : "Unavailable",
    } : undefined,
    canControl,
    canSeeDebug: viewer.isGM,
  });
}

export class MonsterQuickInspect extends ApplicationBase {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-monster-quick-inspect",
    classes: ["witch-iron", "wi-monster-quick-inspect"],
    position: { width: 560, height: 340 },
    window: { title: "Monster Quick Inspect", resizable: true },
    actions: {
      openSheet(this: MonsterQuickInspect) { this.actor.sheet.render(true); },
      pin(this: MonsterQuickInspect) { this.pinned = !this.pinned; void this.render(true); },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/ui/monster-quick-inspect.hbs", scrollable: [".wi-monster-inspect__body"] } };
  pinned = false;

  constructor(readonly actor: FoundryActorDocument) { super(); }

  async _prepareContext(): Promise<Record<string, unknown>> {
    return { ...buildMonsterQuickInspectProjection(this.actor, { id: game.user.id, isGM: game.user.isGM }), pinned: this.pinned };
  }

  _onRender(context: unknown, options: unknown): void {
    super._onRender(context, options);
    const root = (this as unknown as { element?: HTMLElement }).element;
    root?.classList.toggle("is-pinned", this.pinned);
    if (root) root.style.height = `${Math.min(340, window.innerHeight - 72)}px`;
    if (this.pinned) root?.querySelector(".window-header")?.addEventListener("pointerdown", (event) => event.stopImmediatePropagation(), { capture: true });
  }
}

let inspect: MonsterQuickInspect | undefined;

export function openMonsterQuickInspect(actor: FoundryActorDocument): void {
  if (actor.type !== "npc") return ui.notifications.warn("Monster Quick Inspect requires one NPC or Mob.");
  void inspect?.close();
  inspect = new MonsterQuickInspect(actor);
  void inspect.render(true);
}

export function registerMonsterQuickInspect(): void {
  Hooks.on("getSceneControlButtons", (controls: Record<string, any>) => {
    const tokenControls = controls.tokens ?? controls.token;
    if (!tokenControls?.tools) return;
    tokenControls.tools.monsterQuickInspect = {
      name: "monsterQuickInspect",
      title: "Monster Quick Inspect",
      icon: "fa-solid fa-book-skull",
      button: true,
      onChange: () => {
        const targeted = [...game.user.targets].map((token) => token.actor).filter((actor): actor is FoundryActorDocument => actor?.type === "npc");
        const controlled = canvas.tokens.controlled.map((token) => token.actor).filter((actor): actor is FoundryActorDocument => actor?.type === "npc");
        const candidates = targeted.length ? targeted : controlled;
        if (candidates.length !== 1) return ui.notifications.warn("Target or control exactly one NPC or Mob.");
        openMonsterQuickInspect(candidates[0]!);
      },
    };
  });
}

function title(value: string): string {
  return value.replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}
function freeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freeze(nested);
    Object.freeze(value);
  }
  return value;
}
