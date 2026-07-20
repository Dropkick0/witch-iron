import {
  COMBAT_WORKFLOW_SCHEMA_VERSION,
  EQUIPMENT_SCHEMA_VERSION,
  HIT_LOCATIONS,
  WITCH_IRON_API_VERSION,
  type ActorCheckStatId,
  type ArmorData,
  type ArmorWearAllocation,
  type CombatParticipant,
  type CombatParticipantRole,
  type CombatResolutionRecord,
  type CombatWorkflowRecord,
  type CommandResult,
  type HitLocation,
  type InjuryData,
  type RatedCondition,
  type WeaponData,
  type WitchIronCommand,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import {
  applyArmorWear,
  applyCondition,
  applyWeaponWear,
  hitLocationsAdjacent,
  normalizeConditions,
  resolveCheck,
  resolveCombatDamage,
  resolveInjury,
  resolveQuarrel,
} from "@witch-iron/rules";
import { buildActorCombatProfile } from "./combat-profile.ts";
import { renderCombatWorkflowCard } from "./chat/combat-card.ts";

export interface CombatUser { id: string; isGM: boolean }
export interface CombatMessageDocument {
  documentName: "ChatMessage";
  uuid: string;
  flags: { witchIron?: { combatWorkflow?: CombatWorkflowRecord } };
  update(changes: Record<string, unknown>): Promise<unknown>;
}

export interface CombatWorkflowEnvironment {
  user(): CombatUser;
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  resolveMessage(uuid: string): Promise<CombatMessageDocument | null>;
  createMessage(data: Record<string, unknown>): Promise<CombatMessageDocument>;
  emit(event: WitchIronEvent): void;
  createId(): string;
  now(): number;
  random(): number;
}

type CombatCommand = Extract<WitchIronCommand, { type: `combat.${string}` }>;

export async function executeCombatCommand(
  command: CombatCommand,
  environment: CombatWorkflowEnvironment,
): Promise<CommandResult> {
  try {
    return command.type === "combat.start"
      ? await start(command, environment)
      : await transition(command, environment);
  } catch (error) {
    return { ok: false, commandType: command.type, error: messageFor(error), events: [] };
  }
}

export async function workflowForMessage(
  environment: Pick<CombatWorkflowEnvironment, "resolveMessage">,
  messageUuid: string,
): Promise<CombatWorkflowRecord | undefined> {
  const message = await environment.resolveMessage(messageUuid);
  const record = message?.flags.witchIron?.combatWorkflow;
  return record ? freezeDeep(structuredClone(record)) : undefined;
}

export async function legalActionsForWorkflow(
  environment: Pick<CombatWorkflowEnvironment, "resolveMessage" | "resolveActor" | "user">,
  messageUuid: string,
  userId?: string,
): Promise<readonly WitchIronCommand["type"][]> {
  const message = await environment.resolveMessage(messageUuid);
  const record = requireRecord(message);
  const representedUserId = userId ?? environment.user().id;
  const user = environment.user();
  const gm = user.isGM && representedUserId === user.id;
  const initiator = await requiredActor(environment, record.initiator.actorUuid);
  const opposition = await requiredActor(environment, record.opposition.actorUuid);
  const ownsInitiator = gm || owns(initiator, representedUserId, environment.user());
  const ownsOpposition = gm || owns(opposition, representedUserId, environment.user());
  const ownsRole = (role: CombatParticipantRole | undefined) => role === "initiator" ? ownsInitiator : ownsOpposition;
  const actions: WitchIronCommand["type"][] = [];
  if (record.status === "awaitingResponse" && (gm || ownsOpposition)) actions.push("combat.respond");
  if (record.status === "awaitingCost" && (gm || ownsRole(record.actingAttacker))) actions.push("combat.recordCost");
  if (record.status === "awaitingLocation" && (gm || ownsRole(record.actingDefender))) actions.push("combat.chooseLocation");
  if (record.status === "awaitingAdjustment" && (gm || ownsRole(record.actingAttacker))) actions.push("combat.adjustLocation");
  if (record.status === "awaitingBattleWear") {
    if (!record.battleWear?.attacker && (gm || ownsRole(record.actingAttacker))) actions.push("combat.commitBattleWear");
    if (!record.battleWear?.defender && (gm || ownsRole(record.actingDefender))) actions.push("combat.commitBattleWear");
  }
  if (record.status === "readyToResolve" && gm) actions.push("combat.resolve");
  if (!terminal(record.status) && (gm || (record.status === "awaitingResponse" && ownsInitiator))) actions.push("combat.cancel");
  return Object.freeze(actions);
}

async function start(command: Extract<CombatCommand, { type: "combat.start" }>, env: CombatWorkflowEnvironment): Promise<CommandResult> {
  assertCommandId(command.commandId);
  if (command.initiatorActorUuid === command.oppositionActorUuid) throw new Error("An Actor cannot attack itself.");
  const initiatorActor = await requiredActor(env, command.initiatorActorUuid);
  const oppositionActor = await requiredActor(env, command.oppositionActorUuid);
  authorizeActor(initiatorActor, env.user(), "start this attack");
  const initiator = participant(initiatorActor, "initiator", command.initiatorStatId, command.initiatorWeaponItemId);
  const opposition: CombatParticipant = {
    role: "opposition", actorUuid: oppositionActor.uuid, actorName: oppositionActor.name, statId: statForActor(oppositionActor),
  };
  const target = actorCheckTarget(initiatorActor, command.initiatorStatId);
  const initiatorCheck = resolveCheck({ ...command.rollRequest, target }, env.random);
  const now = iso(env.now());
  const record: CombatWorkflowRecord = {
    schemaVersion: COMBAT_WORKFLOW_SCHEMA_VERSION,
    workflowId: env.createId(),
    revision: 1,
    status: "awaitingResponse",
    createdByUserId: env.user().id,
    createdAt: now,
    updatedAt: now,
    initiator,
    opposition,
    initiatorCheck,
  };
  const message = await env.createMessage({
    speaker: ChatMessage.getSpeaker({ actor: initiatorActor }),
    content: renderCombatWorkflowCard(record),
    flags: { witchIron: { combatWorkflow: record } },
  });
  const createdEvent = workflowEvent(env, "combat.workflowStarted", record, message.uuid, { initiator, opposition, initiatorCheck });
  return success(command.type, { workflowMessageUuid: message.uuid, workflow: snapshot(record) }, createdEvent);
}

async function transition(command: Exclude<CombatCommand, { type: "combat.start" }>, env: CombatWorkflowEnvironment): Promise<CommandResult> {
  assertCommandId(command.commandId);
  const message = await env.resolveMessage(command.workflowMessageUuid);
  const current = requireRecord(message);
  if (command.type === "combat.resolve" && current.status === "resolved" && current.resolution) {
    return { ok: true, commandType: command.type, data: snapshot(current.resolution), events: [] };
  }
  if (terminal(current.status)) throw new Error(`Combat workflow is ${current.status} and cannot change.`);
  if (command.expectedRevision !== current.revision) {
    throw new Error(`Stale combat workflow revision: expected ${command.expectedRevision}; current ${current.revision}.`);
  }
  const record = structuredClone(current);
  let eventType = "";
  let eventPayload: Record<string, unknown> = {};

  switch (command.type) {
    case "combat.respond": {
      requireStatus(record, "awaitingResponse");
      const actor = await requiredActor(env, record.opposition.actorUuid);
      authorizeActor(actor, env.user(), "respond to this attack");
      record.opposition = participant(actor, "opposition", command.oppositionStatId, command.oppositionWeaponItemId);
      const target = actorCheckTarget(actor, command.oppositionStatId);
      const oppositionCheck = resolveCheck({ ...command.rollRequest, target }, env.random);
      const quarrel = resolveQuarrel({
        initiator: checkAsRequest(record.initiatorCheck),
        opposition: checkAsRequest(oppositionCheck),
      });
      record.oppositionCheck = oppositionCheck;
      record.quarrel = { ...quarrel, initiator: record.initiatorCheck, opposition: oppositionCheck };
      if (record.quarrel.netHits < 0) {
        record.actingAttacker = "opposition"; record.actingDefender = "initiator";
        record.availableHits = Math.abs(record.quarrel.netHits); record.status = "awaitingLocation";
      } else {
        record.actingAttacker = "initiator"; record.actingDefender = "opposition";
        record.availableHits = record.quarrel.netHits;
        if (record.quarrel.netHits === 0) {
          record.cost = { required: true }; record.status = "awaitingCost";
        } else record.status = "awaitingLocation";
      }
      eventType = "combat.responseRecorded";
      eventPayload = { oppositionCheck, quarrel: record.quarrel, actingAttacker: record.actingAttacker };
      break;
    }
    case "combat.recordCost": {
      requireStatus(record, "awaitingCost"); await authorizeRole(record, record.actingAttacker, env, "record the cost");
      const note = boundedText(command.note, "Victory-at-a-Cost note", 1000, true);
      record.cost = { required: true, note, recordedByUserId: env.user().id };
      record.status = "awaitingLocation"; eventType = "combat.costRecorded"; eventPayload = { note };
      break;
    }
    case "combat.chooseLocation": {
      requireStatus(record, "awaitingLocation"); await authorizeRole(record, record.actingDefender, env, "choose the Hit Location");
      const location = requireLocation(command.initialLocation);
      record.location = { initial: location }; record.status = "awaitingAdjustment";
      eventType = "combat.locationChosen"; eventPayload = { initialLocation: location };
      break;
    }
    case "combat.adjustLocation": {
      requireStatus(record, "awaitingAdjustment"); await authorizeRole(record, record.actingAttacker, env, "adjust the Hit Location");
      const initial = record.location?.initial;
      if (!initial) throw new Error("The initial Hit Location is missing.");
      if (!Array.isArray(command.path) || command.path.length < 1 || command.path[0] !== initial) {
        throw new Error("The location path must begin with the selected initial location.");
      }
      command.path.forEach(requireLocation);
      for (let index = 1; index < command.path.length; index += 1) {
        if (!hitLocationsAdjacent(command.path[index - 1]!, command.path[index]!)) throw new Error("The Hit Location path contains an illegal jump.");
      }
      const hitsSpent = (command.path.length - 1) * 2;
      const available = record.availableHits ?? 0;
      if (hitsSpent > available) throw new Error("The Hit Location path costs more Hits than are available.");
      record.location = { initial, path: [...command.path], final: command.path[command.path.length - 1]!, hitsSpent, hitsRemaining: available - hitsSpent };
      record.status = "awaitingBattleWear"; record.battleWear = {};
      eventType = "combat.locationAdjusted"; eventPayload = { ...record.location };
      break;
    }
    case "combat.commitBattleWear": {
      requireStatus(record, "awaitingBattleWear");
      const finalLocation = record.location?.final;
      if (!finalLocation) throw new Error("The final Hit Location is missing.");
      record.battleWear ??= {};
      if (command.role === "attacker") {
        if (record.battleWear.attacker) throw new Error("Attacker Battle Wear is already committed.");
        await authorizeRole(record, record.actingAttacker, env, "commit attacker Battle Wear");
        assertNonNegativeInteger(command.weaponWear, "Weapon Battle Wear");
        const actor = await actorForRole(record, record.actingAttacker!, env);
        const selected = participantFor(record, record.actingAttacker!).weaponItemId;
        if (command.weaponWear > 0 && !selected) throw new Error("Unarmed attacks cannot spend Weapon Battle Wear.");
        if (selected) {
          const item = embedded(actor, selected, "weapon");
          requireEquipped(item);
          const remaining = Math.max(0, Number(item.system.baseDamage) - Number(item.system.wear));
          if (command.weaponWear > remaining) throw new Error("Weapon Battle Wear exceeds remaining durability.");
        }
        record.battleWear.attacker = { role: "attacker", weaponWear: command.weaponWear, committedByUserId: env.user().id };
        eventPayload = { role: "attacker", weaponWear: command.weaponWear };
      } else {
        if (record.battleWear.defender) throw new Error("Defender Battle Wear is already committed.");
        await authorizeRole(record, record.actingDefender, env, "commit defender Battle Wear");
        const actor = await actorForRole(record, record.actingDefender!, env);
        validateArmorAllocations(actor, finalLocation, command.armorWearAllocations);
        record.battleWear.defender = {
          role: "defender",
          armorWearAllocations: command.armorWearAllocations.map((value) => ({ ...value })),
          committedByUserId: env.user().id,
        };
        eventPayload = { role: "defender", armorWearAllocations: command.armorWearAllocations };
      }
      if (record.battleWear.attacker && record.battleWear.defender) record.status = "readyToResolve";
      eventType = "combat.battleWearCommitted";
      break;
    }
    case "combat.resolve":
      return resolveWorkflow(command, message!, record, env);
    case "combat.cancel": {
      const initiator = await requiredActor(env, record.initiator.actorUuid);
      if (!env.user().isGM && !(record.status === "awaitingResponse" && owns(initiator, env.user().id, env.user()))) {
        throw new Error("Only a GM, or the initiator before a response, may cancel this workflow.");
      }
      const reason = command.reason === undefined ? undefined : boundedText(command.reason, "Cancellation reason", 500, false);
      record.status = "cancelled";
      record.cancellation = { cancelledAt: iso(env.now()), cancelledByUserId: env.user().id, ...(reason ? { reason } : {}) };
      eventType = "combat.cancelled"; eventPayload = { cancellation: record.cancellation };
      break;
    }
  }

  bump(record, env);
  await persistMessage(message!, record);
  const createdEvent = workflowEvent(env, eventType, record, message!.uuid, eventPayload);
  return success(command.type, snapshot(record), createdEvent);
}

async function resolveWorkflow(
  command: Extract<CombatCommand, { type: "combat.resolve" }>,
  message: CombatMessageDocument,
  record: CombatWorkflowRecord,
  env: CombatWorkflowEnvironment,
): Promise<CommandResult> {
  requireStatus(record, "readyToResolve");
  const retryRevision = record.revision;
  const retryUpdatedAt = record.updatedAt;
  if (!env.user().isGM) throw new Error("Only a GM may resolve combat.");
  const attackerRole = record.actingAttacker!;
  const defenderRole = record.actingDefender!;
  const attacker = await actorForRole(record, attackerRole, env);
  const defender = await actorForRole(record, defenderRole, env);
  const attackerParticipant = participantFor(record, attackerRole);
  const finalLocation = record.location?.final;
  if (!finalLocation || !record.location?.path) throw new Error("Combat location data is incomplete.");
  const attackerProfile = buildActorCombatProfile(attacker, attackerParticipant.weaponItemId);
  const defenderProfile = buildActorCombatProfile(defender);
  const weapon = attackerParticipant.weaponItemId ? embedded(attacker, attackerParticipant.weaponItemId, "weapon") : undefined;
  if (weapon) requireEquipped(weapon);
  const weaponWear = record.battleWear?.attacker?.weaponWear ?? 0;
  const allocations = record.battleWear?.defender?.armorWearAllocations ?? [];
  validateArmorAllocations(defender, finalLocation, allocations);
  if (weapon) {
    const remaining = Number(weapon.system.baseDamage) - Number(weapon.system.wear);
    if (weaponWear > remaining) throw new Error("Weapon Battle Wear exceeds remaining durability.");
  } else if (weaponWear !== 0) throw new Error("Unarmed attacks cannot spend Weapon Battle Wear.");
  const rolls = command.armorWearRolls ?? allocations.flatMap((allocation) =>
    Array.from({ length: allocation.amount }, () => Math.floor(env.random() * 6) + 1));
  const totalArmorWear = allocations.reduce((sum, value) => sum + value.amount, 0);
  if (rolls.length !== totalArmorWear) throw new Error("Armor roll count must equal committed Armor Battle Wear.");
  for (const roll of rolls) if (!Number.isInteger(roll) || roll < 1 || roll > 6) throw new Error("Armor Battle Wear rolls must be integers from 1 through 6.");
  const weaponEffectiveDamage = weapon
    ? attackerProfile.selectedWeapon?.effectiveDamage ?? 0
    : attackerProfile.legacyWeaponDamageFallback;
  const actorBaseSoak = defenderProfile.baseSoakByLocation[finalLocation];
  const armorEffectiveSoak = defenderProfile.armorValueByLocation[finalLocation];
  const damage = resolveCombatDamage({
    attackerDamage: attackerProfile.baseDamage + weaponEffectiveDamage,
    defenderSoak: actorBaseSoak + armorEffectiveSoak,
    netHits: record.availableHits ?? 0,
    initialLocation: record.location.initial!,
    locationPath: record.location.path.slice(1),
    weaponWearSpent: weaponWear,
    armorWearSpent: totalArmorWear,
    armorRolls: rolls,
  }, env.random);
  const injury = damage.finalDamage > 0
    ? resolveInjury(finalLocation, damage.finalDamage, command.injuryRollRequest, env.random)
    : undefined;
  const nextConditions = injury
    ? injury.appliedConditions.reduce((conditions, condition) => applyCondition(conditions, condition), normalizeConditions(defender.system.conditions ?? []))
    : normalizeConditions(defender.system.conditions ?? []);

  const armorItems = allocations.map((allocation) => embedded(defender, allocation.armorItemId, "armor"));
  const snapshots = {
    weaponWear: weapon ? Number(weapon.system.wear) : undefined,
    armorWear: armorItems.map((item) => ({ item, wear: Number(item.system.wearByLocation[finalLocation]) })),
    conditions: structuredClone(defender.system.conditions ?? []),
    injuryItemId: undefined as string | undefined,
    injuryItemUuid: undefined as string | undefined,
  };
  try {
    if (weapon) await weapon.update({ "system.wear": applyWeaponWear(weapon.system as WeaponData, weaponWear).wear });
    for (let index = 0; index < allocations.length; index += 1) {
      const allocation = allocations[index]!;
      const item = armorItems[index]!;
      const result = applyArmorWear(item.system as ArmorData, finalLocation, allocation.amount);
      await item.update({ [`system.wearByLocation.${finalLocation}`]: result.wearByLocation[finalLocation] });
    }
    let created: FoundryItemDocument | undefined;
    if (injury) {
      [created] = await defender.createEmbeddedDocuments("Item", [{ name: injury.name, type: "injury", system: injuryData(injury) }]);
      if (!created) throw new Error("Foundry did not create the resolved Injury Item.");
      snapshots.injuryItemId = created.id;
      snapshots.injuryItemUuid = created.uuid;
      await defender.update({ "system.conditions": nextConditions });
    }
    const armorRemainingDurability = allocations.map((allocation, index) => {
      const item = armorItems[index]!;
      const before = snapshots.armorWear[index]!.wear;
      return { armorItemId: allocation.armorItemId, remaining: Math.max(0, Number(item.system.armorValue) - before - allocation.amount) };
    });
    const resolution: CombatResolutionRecord = {
      resolvedAt: iso(env.now()), resolvedByUserId: env.user().id,
      actingAttacker: attackerRole, actingDefender: defenderRole,
      attackerActorUuid: attacker.uuid, defenderActorUuid: defender.uuid,
      initialLocation: record.location.initial!, locationPath: [...record.location.path], finalLocation,
      hitsSpent: record.location.hitsSpent ?? 0, hitsRemaining: damage.remainingHits,
      actorBaseDamage: attackerProfile.baseDamage, weaponEffectiveDamage, weaponWearSpent: weaponWear,
      attackerDamage: attackerProfile.baseDamage + weaponEffectiveDamage + weaponWear,
      actorBaseSoak, armorEffectiveSoak,
      armorAtFinalLocation: defenderProfile.armor
        .filter((item) => item.equipped && item.coveredLocations.includes(finalLocation))
        .map((item) => ({ armorItemId: item.itemId, armorName: item.name, effectiveArmor: item.effectiveArmorByLocation[finalLocation] })),
      armorWearAllocations: allocations.map((value) => ({ ...value })), armorWearRolls: [...rolls],
      armorWearSoak: damage.armorWearSoak,
      defenderSoak: actorBaseSoak + armorEffectiveSoak + damage.armorWearSoak,
      rawDamage: attackerProfile.baseDamage + weaponEffectiveDamage + weaponWear + damage.remainingHits - actorBaseSoak - armorEffectiveSoak - damage.armorWearSoak,
      finalDamage: damage.finalDamage, severity: damage.severity,
      ...(injury ? { injury, injuryItemUuid: snapshots.injuryItemUuid! } : {}),
      appliedConditions: injury ? injury.appliedConditions.map((value) => ({ ...value })) : [],
      ...(weapon ? { weaponRemainingDurability: Math.max(0, Number(weapon.system.baseDamage) - Number(snapshots.weaponWear) - weaponWear) } : {}),
      armorRemainingDurability,
    };
    record.resolution = resolution; record.status = "resolved"; delete record.error; bump(record, env);
    await persistMessage(message, record);
    const createdEvent = workflowEvent(env, "combat.resolved", record, message.uuid, { ...resolution, initiatorCheck: record.initiatorCheck, oppositionCheck: record.oppositionCheck, quarrel: record.quarrel });
    return success(command.type, snapshot(resolution), createdEvent);
  } catch (error) {
    const failures: string[] = [];
    if (snapshots.injuryItemId) try { await defender.deleteEmbeddedDocuments?.("Item", [snapshots.injuryItemId]); } catch (value) { failures.push(messageFor(value)); }
    try { await defender.update({ "system.conditions": snapshots.conditions }); } catch (value) { failures.push(messageFor(value)); }
    for (const snapshotValue of [...snapshots.armorWear].reverse()) try {
      await snapshotValue.item.update({ [`system.wearByLocation.${finalLocation}`]: snapshotValue.wear });
    } catch (value) { failures.push(messageFor(value)); }
    if (weapon && snapshots.weaponWear !== undefined) try { await weapon.update({ "system.wear": snapshots.weaponWear }); } catch (value) { failures.push(messageFor(value)); }
    record.status = "readyToResolve";
    record.revision = retryRevision;
    record.updatedAt = retryUpdatedAt;
    delete record.resolution;
    record.error = {
      code: "COMBAT_RESOLUTION_FAILED", message: messageFor(error), occurredAt: iso(env.now()),
      compensationSucceeded: failures.length === 0,
      ...(failures.length ? { recovery: { failedCompensations: failures, actorUuids: [attacker.uuid, defender.uuid], itemIds: [weapon?.id, ...allocations.map((value) => value.armorItemId)].filter(Boolean) } } : {}),
    };
    await persistMessage(message, record);
    return { ok: false, commandType: command.type, error: record.error.message, data: snapshot(record.error), events: [] };
  }
}

function participant(actor: FoundryActorDocument, role: CombatParticipantRole, statId: ActorCheckStatId, weaponId?: string): CombatParticipant {
  actorCheckTarget(actor, statId);
  const profile = buildActorCombatProfile(actor, weaponId);
  if (profile.ambiguousWeaponItemIds.length > 0) {
    throw new Error(`Multiple equipped Weapons are ambiguous on ${actor.name}; select one explicitly.`);
  }
  const selected = profile.selectedWeapon;
  return {
    role, actorUuid: actor.uuid, actorName: actor.name, statId,
    ...(selected ? { weaponItemId: selected.itemId, weaponItemUuid: selected.itemUuid, weaponName: selected.name } : {}),
  };
}

function actorCheckTarget(actor: FoundryActorDocument, statId: ActorCheckStatId): number {
  if (statId === "score") {
    const score = actor.system.stats?.score;
    if (score === undefined) throw new Error(`${actor.name} has no NPC Score.`);
    return Number(score);
  }
  const ability = actor.system.abilities?.[statId];
  if (!ability) throw new Error(`${actor.name} has no ${statId} Ability.`);
  return Number(ability.value);
}

function statForActor(actor: FoundryActorDocument): ActorCheckStatId {
  return actor.system.stats?.score === undefined ? "muscle" : "score";
}

function checkAsRequest(result: CombatWorkflowRecord["initiatorCheck"]) {
  return { target: result.target, roll: result.originalRoll, reverse: result.reversed, hitModifier: result.hits - result.naturalHits, difficultyModifier: result.modifiedTarget - result.target };
}

function validateArmorAllocations(actor: FoundryActorDocument, location: HitLocation, allocations: readonly ArmorWearAllocation[]): void {
  if (!Array.isArray(allocations)) throw new Error("Armor Wear allocations must be an array.");
  const seen = new Set<string>();
  for (const allocation of allocations) {
    assertNonNegativeInteger(allocation.amount, "Armor Battle Wear");
    if (seen.has(allocation.armorItemId)) throw new Error("Duplicate Armor Item allocation.");
    seen.add(allocation.armorItemId);
    const item = embedded(actor, allocation.armorItemId, "armor"); requireEquipped(item);
    if (!(item.system.coveredLocations as string[]).includes(location)) throw new Error(`${item.name} does not cover ${location}.`);
    const remaining = Number(item.system.armorValue) - Number(item.system.wearByLocation[location]);
    if (allocation.amount > remaining) throw new Error(`${item.name} Armor Wear exceeds remaining durability at ${location}.`);
  }
}

function injuryData(injury: NonNullable<CombatResolutionRecord["injury"]>): InjuryData {
  return { schemaVersion: EQUIPMENT_SCHEMA_VERSION, generalLocation: injury.generalLocation, specificLocationId: injury.specificLocationId,
    specificLocationLabel: injury.specificLocationLabel, damage: injury.damage, severity: injury.severity,
    description: injury.description, effect: injury.effect, appliedConditions: injury.appliedConditions.map((value) => ({ ...value })),
    treatmentType: injury.treatmentType, treatmentDifficulty: injury.treatmentDifficulty, stabilized: false, treated: false };
}

async function persistMessage(message: CombatMessageDocument, record: CombatWorkflowRecord): Promise<void> {
  await message.update({ "flags.witchIron.combatWorkflow": record, content: renderCombatWorkflowCard(record) });
}

function requireRecord(message: CombatMessageDocument | null): CombatWorkflowRecord {
  const record = message?.flags.witchIron?.combatWorkflow;
  if (!message || !record) throw new Error("Combat workflow ChatMessage not found.");
  if (record.schemaVersion !== COMBAT_WORKFLOW_SCHEMA_VERSION) throw new Error("Unsupported combat workflow schema version.");
  return record;
}

function requireStatus(record: CombatWorkflowRecord, expected: CombatWorkflowRecord["status"]): void {
  if (record.status !== expected) throw new Error(`combat command requires ${expected}; current state is ${record.status}.`);
}

function participantFor(record: CombatWorkflowRecord, role: CombatParticipantRole): CombatParticipant { return role === "initiator" ? record.initiator : record.opposition; }
async function actorForRole(record: CombatWorkflowRecord, role: CombatParticipantRole, env: Pick<CombatWorkflowEnvironment, "resolveActor">) { return requiredActor(env, participantFor(record, role).actorUuid); }
async function requiredActor(env: Pick<CombatWorkflowEnvironment, "resolveActor">, uuid: string): Promise<FoundryActorDocument> {
  const actor = await env.resolveActor(uuid); if (!actor || actor.documentName !== "Actor") throw new Error(`Actor not found: ${uuid}`); return actor;
}
async function authorizeRole(record: CombatWorkflowRecord, role: CombatParticipantRole | undefined, env: CombatWorkflowEnvironment, action: string): Promise<void> {
  if (!role) throw new Error("Combat participant roles are not resolved.");
  const actor = await requiredActor(env, participantFor(record, role).actorUuid);
  authorizeActor(actor, env.user(), action);
}

function authorizeActor(actor: FoundryActorDocument, user: CombatUser, action: string): void {
  if (!user.isGM && !owns(actor, user.id, user)) throw new Error(`You do not own ${actor.name} and cannot ${action}.`);
}

function owns(actor: FoundryActorDocument, userId: string, current: CombatUser): boolean {
  if (actor.testUserPermission) {
    const user = typeof game === "undefined" ? undefined : game.users.get(userId);
    return actor.testUserPermission(user ?? userId, "OWNER");
  }
  return userId === current.id && actor.isOwner;
}

function embedded(actor: FoundryActorDocument, itemId: string, type: "weapon" | "armor"): FoundryItemDocument {
  const item = actor.items.get(itemId); if (!item || item.parent !== actor) throw new Error(`Embedded Item not found on ${actor.name}: ${itemId}`);
  if (item.type !== type) throw new Error(`Item ${itemId} must be ${type}; received ${item.type}.`); return item;
}
function requireEquipped(item: FoundryItemDocument): void { if (item.system.equipped !== true) throw new Error(`${item.name} is not equipped.`); }
function requireLocation(value: HitLocation): HitLocation { if (!(HIT_LOCATIONS as readonly string[]).includes(value)) throw new Error(`Unknown Hit Location: ${value}`); return value; }
function terminal(status: CombatWorkflowRecord["status"]) { return status === "resolved" || status === "cancelled"; }
function bump(record: CombatWorkflowRecord, env: CombatWorkflowEnvironment): void { record.revision += 1; record.updatedAt = iso(env.now()); delete record.error; }
function iso(value: number): string { return new Date(value).toISOString(); }
function boundedText(value: unknown, label: string, max: number, required: boolean): string {
  if (typeof value !== "string") throw new Error(`${label} must be text.`); const text = value.trim();
  if (required && !text) throw new Error(`${label} is required.`); if (text.length > max) throw new Error(`${label} cannot exceed ${max} characters.`); return text;
}
function assertCommandId(value: string): void { if (typeof value !== "string" || !value.trim() || value.length > 200) throw new Error("A bounded command ID is required."); }
function assertNonNegativeInteger(value: number, label: string): void { if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer.`); }
function messageFor(error: unknown): string { return error instanceof Error ? error.message || "Combat authorization failed." : String(error); }
function snapshot<T>(value: T): T { return freezeDeep(structuredClone(value)); }
function freezeDeep<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested); Object.freeze(value); } return value; }
function success<T>(commandType: WitchIronCommand["type"], data: T, event: WitchIronEvent): CommandResult<T> { return { ok: true, commandType, data, events: [event] }; }
function workflowEvent(env: CombatWorkflowEnvironment, type: string, record: CombatWorkflowRecord, workflowMessageUuid: string, result: Record<string, unknown>): WitchIronEvent {
  const value = freezeDeep({ id: env.createId(), type, timestamp: env.now(), contractVersion: WITCH_IRON_API_VERSION,
    workflowId: record.workflowId, workflowMessageUuid, revision: record.revision, actingUserId: env.user().id,
    payload: { workflowId: record.workflowId, workflowMessageUuid, revision: record.revision, actingUserId: env.user().id,
      actorUuids: [record.initiator.actorUuid, record.opposition.actorUuid], result } }); env.emit(value); return value;
}
