import type { ActorCheckStatId, CheckContext } from "@witch-iron/contracts";
import { normalizeMobState } from "./mob-state.ts";
import { openCheckBuilder } from "./check-builder-dialog.ts";
import { createCommandId } from "./ids.ts";

function api() {
  if (!game.witchIron?.api) throw new Error("Witch Iron API is not ready.");
  return game.witchIron.api;
}

async function report(result: Awaited<ReturnType<ReturnType<typeof api>["commands"]["execute"]>>): Promise<void> {
  if (!result.ok) ui.notifications.error(result.error ?? "The combat action failed.");
}

function label(value: string): string {
  return value.replace(/([a-z])([A-Z])/gu, "$1 $2").replace(/-/gu, " ").replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

export async function startAttackWithWeapon(actor: FoundryActorDocument, weaponItemId: string): Promise<void> {
  const weapon = actor.items.get(weaponItemId);
  if (!weapon || weapon.type !== "weapon") return ui.notifications.error("Choose a Weapon from the equipment list.");
  if (weapon.system.equipped !== true) return ui.notifications.error("Equip this Weapon before attacking with it.");
  if (weapon.system.configurationStatus !== "configured") return ui.notifications.error(`${weapon.name} needs its Attack Type and Attack Check confirmed before use.`);
  const attackMode = weapon.system.attackMode;
  const statId = weapon.system.checkStatId as ActorCheckStatId;
  const targets = [...game.user.targets].filter((token) => Boolean(token.actor));
  if (targets.length !== 1) return ui.notifications.error("Target exactly one token with an Actor before attacking.");
  const targetToken = targets[0]!;
  const opposition = targetToken.actor as FoundryActorDocument;
  if (opposition.uuid === actor.uuid) return ui.notifications.error("An Actor cannot attack itself.");
  if (statId === "score" ? actor.system.stats?.score === undefined : actor.system.abilities?.[statId]?.value === undefined) {
    return ui.notifications.error(`${weapon.name} uses ${label(statId)}, which this Actor does not have.`);
  }
  const mob = normalizeMobState(actor.system.mob, actor.uuid);
  if (mob.enabled) {
    await report(await api().commands.execute({
      type: "mob.attack.start",
      commandId: createCommandId(),
      mobActorUuid: actor.uuid,
      targetActorUuid: opposition.uuid,
      weaponItemId,
      expectedRevision: mob.revision,
    }));
    return;
  }
  const oppositionMob = normalizeMobState(opposition.system.mob, opposition.uuid);
  const context: CheckContext = {
    actorUuid: actor.uuid,
    statId,
    purpose: "combat-initiation",
    tags: ["physical", "visual", attackMode],
    targetActorUuid: opposition.uuid,
    targetIsMob: oppositionMob.enabled,
    attackMode,
    combatActionId: "weaponAttack",
    weaponItemId,
  };
  openCheckBuilder(context, `${weapon.name} Attack`, undefined, async (_assembledContext, checkSetup) => {
    await report(await api().commands.execute({
      type: "combat.start",
      commandId: createCommandId(),
      initiatorActorUuid: actor.uuid,
      oppositionActorUuid: opposition.uuid,
      oppositionTokenUuid: (targetToken as any).document?.uuid ?? (targetToken as any).uuid,
      initiatorStatId: statId,
      attackMode,
      attackManeuvers: (checkSetup.selectedManeuverIds ?? []) as any,
      checkSetup,
      ...(checkSetup.calledShot ? { calledShot: checkSetup.calledShot } : {}),
      initiatorWeaponItemId: weaponItemId,
    }));
  });
}
