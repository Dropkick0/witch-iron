import { createSystemApi } from "./api.ts";
import { registerDataModels } from "./data-models/register.ts";
import { registerActorSheets } from "./sheets/actor-sheets.ts";
import { registerItemSheets } from "./sheets/item-sheets.ts";
import { registerSystemSocket } from "./socket.ts";
import { registerCombatCardActions } from "./chat/combat-actions.ts";
import { registerCombatHud, scheduleCombatHudRefresh } from "./hud/combat-hud.ts";
import { registerMigrations } from "./migrations.ts";
import { registerEffectStateGuards } from "./effect-state.ts";
import { registerMobFormationRenderer } from "./formation-renderer.ts";
import { registerCampaignStateSetting } from "./campaign-state.ts";
import { registerCraftingWorldStateSetting } from "./alchemy-commands.ts";
import { registerCampaignClock } from "./campaign-clock.ts";
import { registerGmHubStoreGuards } from "./gm-hub-store.ts";
import { registerGmOperationsHub } from "./gm-hub-app.ts";
import { registerCommerceState } from "./commerce-state.ts";
import { registerCommerceUi } from "./commerce-app.ts";
import { registerMedicalState } from "./medical-state.ts";
import { registerMedicalAutomation } from "./medical-automation.ts";
import { registerRulesState } from "./rules-state.ts";
import { registerResolutionState } from "./resolution-state.ts";
import { registerUiFoundation, themeApi } from "./ui-foundation.ts";
import { registerMonsterQuickInspect } from "./monster-quick-inspect.ts";
import { registerWorldUi } from "./world-ui.ts";
import { registerWorldChat } from "./world-chat.ts";
import { registerCastingCardActions } from "./chat/casting-actions.ts";
import { registerAlchemyChatActions } from "./alchemy-chat.ts";
import { registerCheckCardActions } from "./chat/check-actions.ts";

Hooks.once("init", () => {
  registerUiFoundation();
  registerCampaignStateSetting();
  registerCraftingWorldStateSetting();
  registerCommerceState();
  registerMedicalState();
  registerRulesState();
  registerResolutionState();
  game.settings.register("witch-iron", "combatHudVisible", {
    name: "Legacy Combat HUD Visibility",
    hint: "Retained for migration only. The integrated Witch Iron dock is always available.",
    scope: "client", config: false, type: Boolean, default: true,
    onChange: scheduleCombatHudRefresh,
  });
  game.settings.register("witch-iron", "combatInstinctAutoCommit", {
    name: "Allow NPC Combat Instinct Auto-commit",
    hint: "Allow explicitly configured NPCs to submit legal combat choices automatically through the active GM. Disabled by default.",
    scope: "world", config: true, type: Boolean, default: false,
  });
  game.settings.register("witch-iron", "linePublicSummaries", {
    name: "Show public Line summaries",
    hint: "Allow non-owners to view redacted Line summaries. Ownership and GM audit details remain hidden.",
    scope: "world", config: true, type: Boolean, default: false,
  });
  game.settings.register("witch-iron", "combatHudScale", {
    name: "Combat HUD Scale",
    hint: "Use the compact layout on smaller displays or dense scenes.",
    scope: "client", config: true, type: String,
    choices: { normal: "Normal", compact: "Compact" }, default: "normal",
    onChange: scheduleCombatHudRefresh,
  });
  for (const [key, type, defaultValue] of [
    ["combatHudPosition", String, ""], ["combatHudSize", String, ""], ["combatHudMinimized", Boolean, false], ["combatHudPinnedActor", String, ""], ["combatHudLastToken", String, ""],
  ] as const) game.settings.register("witch-iron", key, { name: key, scope: "client", config: false, type, default: defaultValue, onChange: scheduleCombatHudRefresh });
  registerDataModels();
  registerActorSheets();
  registerItemSheets();
  registerCombatCardActions();
  registerCastingCardActions();
  registerAlchemyChatActions();
  registerCheckCardActions();
  registerCombatHud();
  registerMigrations();
  registerEffectStateGuards();
  registerMobFormationRenderer();
  registerCampaignClock();
  registerGmHubStoreGuards();
  registerGmOperationsHub();
  registerCommerceUi();
  registerMedicalAutomation();
  registerMonsterQuickInspect();
  registerWorldUi();
  registerWorldChat();
  const api = createSystemApi();

  game.witchIron = Object.freeze({ api, themes: themeApi });
  Hooks.callAll("witchIron.apiReady", api);
});

Hooks.once("ready", () => {
  registerSystemSocket();
});

Hooks.on("preUpdateActor", (_actor: FoundryActorDocument, changes: Record<string, unknown>) => {
  const system = changes.system as Record<string, unknown> | undefined;
  const flatChange = Object.keys(changes).some((key) => key.startsWith("system.combatInstincts"));
  if ((system?.combatInstincts !== undefined || flatChange) && !game.user.isGM) {
    ui.notifications.error("Only a GM may configure Combat Instincts.");
    return false;
  }
  return undefined;
});

Hooks.on("preCreateActor", (_actor: FoundryActorDocument, source: Record<string, any>) => {
  if (source.type === "line" && !source.flags?.witchIron?.createdByLineCommand) {
    ui.notifications.error("Create Lines through the Witch Iron Campaign Clock so identity, ownership, and audit state are initialized safely.");
    return false;
  }
  return undefined;
});

Hooks.on("preCreateItem", (_item: FoundryItemDocument, source: Record<string, any>) => {
  if (source.type === "spell" || source.type === "miracle") {
    source.system ??= {};
    source.system.kind = source.type;
    source.system.name = String(source.name ?? source.system.name ?? "Unconfigured Power");
  }
  return undefined;
});
