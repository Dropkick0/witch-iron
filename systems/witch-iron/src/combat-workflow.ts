import {
  COMBAT_WORKFLOW_SCHEMA_VERSION,
  EQUIPMENT_SCHEMA_VERSION,
  INJURY_SCHEMA_VERSION,
  HIT_LOCATIONS,
  WITCH_IRON_API_VERSION,
  type ActorCheckStatId,
  type ArmorData,
  type ArmorWearAllocation,
  type CombatParticipant,
  type CombatParticipantRole,
  type CombatCheckEditRecord,
  type CombatAttackManeuver,
  type CombatAttackMode,
  type CombatResponseManeuver,
  type CombatResolutionRecord,
  type CombatCoverSnapshot,
  type CombatInstinctProposal,
  type CombatOptionPreview,
  type CombatProposalAlternative,
  type CombatWorkflowRecord,
  type CheckContext,
  type CheckResult,
  type CheckSetupSnapshot,
  type CommandResult,
  type HitLocation,
  type InjuryData,
  type RatedCondition,
  type ResolutionRecordV1,
  type WeaponData,
  type WitchIronCommand,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import {
  applyArmorWear,
  applyWeaponWear,
  hitLocationsAdjacent,
  mobScale,
  overwhelmModifier,
  resolveCheck,
  resolveCombatDamage,
  resolveMobDamage,
  resolveInjury,
  canonicalInjuryEntry,
  resolveQuarrel,
  specificInjuryLocations,
  resolveWeaponQualities,
  evaluateDeclarativeRules,
  ruleContextDigest,
  stableRuleDigest,
  unsupportedWeaponQualityIds,
  coverBlocksInjury,
  emptyCoverLocations,
  normalizeCoverLocations,
  rankBattleWearOptions,
  rankLocationOptions,
  type BattleWearDecisionOption,
  type LocationDecisionOption,
} from "@witch-iron/rules";
import { combatTargetPolicyRegistry, resolveCombatTargetPolicy } from "@witch-iron/rules";
import {
  applyAreaBranchResponse,
  createDefenderBranches,
  deferAreaBranch,
  discoverAreaTargets,
  initialSharedCosts,
  normalizeHistoricalExchange,
  recalculateAreaBranch,
  responseBarrierSatisfied,
  type AreaTokenCandidateV1,
} from "./combat-exchange-v4.ts";
import { buildRuleEvaluationContext } from "./rules-context.ts";
import { assertEffectRevision, contributionsFromInjury, manualConditionContribution, persistReconciledEffectState, readActorEffectState, reconcileActorEffectState } from "./effect-state.ts";
import { buildActorCombatProfile } from "./combat-profile.ts";
import { alchemyWeaponHitEffects } from "./alchemy-effects.ts";
import { renderCombatWorkflowCard } from "./chat/combat-card.ts";
import { attackManeuverDefinition, responseManeuverDefinition } from "./combat-maneuvers.ts";
import { assembleCheck, legacySnapshotEvaluation } from "./check-builder.ts";
import { normalizeCombatInstinctProfile } from "./combat-instincts.ts";
import { validateResolutionRecord } from "./resolution-state.ts";
import {
  assertMobDefenderProtection,
  commitMobDamage,
  generalMonsterSoak,
  normalizeMobState,
} from "./mob-state.ts";

export interface CombatUser { id: string; isGM: boolean }
export interface CombatMessageDocument {
  documentName: "ChatMessage";
  uuid: string;
  content?: string;
  flags: { witchIron?: {
    combatWorkflow?: CombatWorkflowRecord;
    mobAttackSequence?: import("@witch-iron/contracts").MobAttackSequence;
  } };
  update(changes: Record<string, unknown>): Promise<unknown>;
}

export interface CombatWorkflowEnvironment {
  user(): CombatUser;
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  resolveToken?(uuid: string): Promise<{ uuid: string; name: string; actor?: FoundryActorDocument | null } | null>;
  resolveAreaTargets?(request: { center: import("@witch-iron/contracts").AreaCenterIntentV1; initiatorTokenUuid: string; radiusFeet: number; maximumRangeFeet?: number }): Promise<{ center: import("@witch-iron/contracts").AreaCenterSnapshotV1; candidates: readonly AreaTokenCandidateV1[] }>;
  resolveMessage(uuid: string): Promise<CombatMessageDocument | null>;
  createMessage(data: Record<string, unknown>): Promise<CombatMessageDocument>;
  emit(event: WitchIronEvent): void;
  createId(): string;
  now(): number;
  random(): number;
  indexResolutions?(records: readonly ResolutionRecordV1[], documentUuid: string): Promise<void>;
}

type CombatCommand = Extract<WitchIronCommand, { type: `combat.${string}` }>;

export async function executeCombatCommand(
  command: CombatCommand,
  environment: CombatWorkflowEnvironment,
): Promise<CommandResult> {
  try {
    return command.type === "combat.start"
      ? command.areaCenter ? await startAreaExchange(command, environment) : await start(command, environment)
      : await transition(command, environment);
  } catch (error) {
    return { ok: false, commandType: command.type, error: messageFor(error), events: [] };
  }
}

export interface LinkedMobCombatInput {
  mob: FoundryActorDocument;
  target: FoundryActorDocument;
  weapon: FoundryItemDocument;
  attackCheck: CheckResult;
  attackSetup: CheckSetupSnapshot;
  responseCheck?: CheckResult;
  responseSetup?: CheckSetupSnapshot;
  responseWeapon?: FoundryItemDocument;
  responseManeuvers?: CombatResponseManeuver[];
}

/**
 * Continues a resolved Mob Attack slot through the same persisted combat
 * phases used by ordinary attacks. The slot Checks are snapshots: they are
 * never rerolled when the linked card is created or reloaded.
 */
export async function createLinkedMobCombatWorkflow(
  input: LinkedMobCombatInput,
  env: CombatWorkflowEnvironment,
): Promise<{ workflowMessageUuid: string; workflow: Readonly<CombatWorkflowRecord> } | undefined> {
  const attackMode = requireAttackMode(input.weapon.system.attackMode);
  const qualities = resolveWeaponQualities(input.weapon.system.traitIds ?? []);
  const responseIsWeapon = Boolean(input.responseWeapon);
  if (input.responseWeapon) {
    requireEquipped(input.responseWeapon);
    requireConfiguredWeapon(input.responseWeapon);
  }
  const responseDefinitions = input.responseCheck
    ? [responseManeuverDefinition(responseIsWeapon ? "melee" : "dodge", attackMode),
      ...(input.responseManeuvers ?? []).map((id) => responseManeuverDefinition(id, attackMode))]
    : [];
  const now = iso(env.now());
  const mobState = normalizeMobState(input.mob.system.mob, input.mob.uuid);
  const targetMob = normalizeMobState(input.target.system.mob, input.target.uuid);
  const record: CombatWorkflowRecord = {
    schemaVersion: COMBAT_WORKFLOW_SCHEMA_VERSION,
    workflowId: env.createId(),
    revision: 1,
    status: "awaitingResponse",
    createdByUserId: env.user().id,
    createdAt: now,
    updatedAt: now,
    initiator: participant(input.mob, "initiator", input.weapon.system.checkStatId as ActorCheckStatId, input.weapon.id, false),
    opposition: participant(
      input.target,
      "opposition",
      (input.responseWeapon?.system.checkStatId ?? statForActor(input.target)) as ActorCheckStatId,
      input.responseWeapon?.id,
      false,
    ),
    mobParticipants: {
      ...(mobState.enabled ? { initiator: { bodies: mobState.bodies, scale: mobScale(mobState.bodies) } } : {}),
      ...(targetMob.enabled ? { opposition: { bodies: targetMob.bodies, scale: mobScale(targetMob.bodies) } } : {}),
    },
    attack: {
      mode: attackMode,
      maneuver: "standard",
      maneuvers: [],
      hitModifier: input.attackSetup.hitsDelta,
      ...(qualities.area > 0 ? { area: true, areaRadiusFeet: qualities.area * 5 } : {}),
    },
    initiatorCheck: structuredClone(input.attackCheck),
    checkSetups: {
      initiator: structuredClone(input.attackSetup),
      ...(input.responseSetup ? { opposition: structuredClone(input.responseSetup) } : {}),
    },
  };
  if (input.responseCheck) {
    record.oppositionCheck = structuredClone(input.responseCheck);
    const consequential = responseDefinitions.find((entry) => entry.id === "giveGround")
      ?? responseDefinitions.find((entry) => entry.id === "brace")
      ?? responseDefinitions[0]!;
    record.response = {
      maneuver: consequential.id,
      maneuvers: [responseIsWeapon ? "melee" : "dodge", ...(input.responseManeuvers ?? [])],
      hitModifier: input.responseSetup?.hitsDelta ?? 0,
      canCounterInjure: responseDefinitions.every((entry) => entry.canCounterInjure),
      ...(consequential.movementInstruction ? { movementInstruction: consequential.movementInstruction } : {}),
    };
    applyQuarrelState(record);
    if (record.status === "resolved" && record.avoidance) return undefined;
  } else {
    record.actingAttacker = "initiator";
    record.actingDefender = "opposition";
    record.availableHits = Math.max(0, input.attackCheck.hits);
    if (targetMob.enabled) enterMobBattleWear(record);
    else if (record.attack?.area) {
      record.location = { initial: "torso", path: ["torso"], final: "torso", hitsSpent: 0, hitsRemaining: record.availableHits };
      record.status = "awaitingCoverReview";
    } else record.status = "awaitingCoverAndInitialLocation";
  }
  const message = await env.createMessage({
    ...(typeof ChatMessage === "undefined" ? {} : { speaker: ChatMessage.getSpeaker({ actor: input.mob }) }),
    content: renderCombatWorkflowCard(record),
    flags: { witchIron: { combatWorkflow: structuredClone(record) } },
  });
  const event = workflowEvent(env, "combat.workflowStarted", record, message.uuid, {
    source: "mobAttackSequence",
    initiatorCheck: record.initiatorCheck,
    ...(record.oppositionCheck ? { oppositionCheck: record.oppositionCheck } : {}),
  });
  env.emit(event);
  return { workflowMessageUuid: message.uuid, workflow: snapshot(record) };
}

export async function workflowForMessage(
  environment: Pick<CombatWorkflowEnvironment, "resolveMessage">,
  messageUuid: string,
): Promise<CombatWorkflowRecord | undefined> {
  const message = await environment.resolveMessage(messageUuid);
  const record = message?.flags.witchIron?.combatWorkflow;
  return record ? freezeDeep(normalizePersistedRecord(record)) : undefined;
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
  if ((record.defenders?.length ?? 0) > 1) {
    const actions = new Set<WitchIronCommand["type"]>();
    for (const branch of record.defenders!) {
      const actor = await requiredActor(environment, branch.participant.actorUuid);
      const owner = gm || owns(actor, representedUserId, environment.user());
      if (owner && (branch.responseState === "pending" || branch.responseState === "deferred")) actions.add("combat.respond").add("combat.response.defer");
      if (gm && (branch.responseState === "pending" || branch.responseState === "deferred")) actions.add("combat.response.gmResolve");
      if (gm && !terminalBranchStatus(branch.status)) actions.add("combat.branch.cancel");
      if (owner && branch.status === "awaitingCost") actions.add("combat.recordCost");
      if (owner && branch.status === "awaitingCoverReview") actions.add("combat.cover.confirm");
      if (owner && branch.status === "awaitingArmorWear") actions.add("combat.commitBattleWear");
      if (gm && branch.status === "readyToResolve") actions.add("combat.resolve");
    }
    if (gm) actions.add("combat.cancel");
    return Object.freeze([...actions]);
  }
  const initiator = await requiredActor(environment, record.initiator.actorUuid);
  const opposition = await requiredActor(environment, record.opposition.actorUuid);
  const ownsInitiator = gm || owns(initiator, representedUserId, environment.user());
  const ownsOpposition = gm || owns(opposition, representedUserId, environment.user());
  const ownsRole = (role: CombatParticipantRole | undefined) => role === "initiator" ? ownsInitiator : ownsOpposition;
  const actions: WitchIronCommand["type"][] = [];
  if (record.status === "awaitingResponse" && (gm || ownsOpposition)) actions.push("combat.respond");
  if ((["awaitingResponse", "awaitingCost", "awaitingLocation", "awaitingCoverAndInitialLocation", "awaitingCoverReview"].includes(record.status) || Boolean(record.avoidance)) && (gm || ownsInitiator || (record.oppositionCheck && ownsOpposition))) actions.push("combat.editCheck");
  if (record.status === "awaitingCost" && (gm || ownsRole(record.actingAttacker))) actions.push("combat.recordCost");
  if ((record.status === "awaitingCoverAndInitialLocation" || record.status === "awaitingCoverReview") && (gm || ownsRole(record.actingDefender))) actions.push("combat.cover.confirm");
  if (record.status === "awaitingLocation" && (gm || ownsRole(record.actingDefender))) actions.push("combat.chooseLocation");
  if (record.status === "awaitingAdjustment" && (gm || ownsRole(record.actingAttacker))) actions.push("combat.adjustLocation");
  if (record.status === "awaitingBattleWear") {
    if (!record.battleWear?.attacker && (gm || ownsRole(record.actingAttacker))) actions.push("combat.commitBattleWear");
    if (!record.battleWear?.defender && (gm || ownsRole(record.actingDefender))) actions.push("combat.commitBattleWear");
  }
  if (record.status === "readyToResolve" && gm) actions.push("combat.resolve");
  if (gm && !terminal(record.status) && ["awaitingCoverAndInitialLocation", "awaitingCoverReview", "awaitingLocation", "awaitingBattleWear"].includes(record.status)) actions.push("combat.instinct.propose");
  if (gm && record.proposals?.some((proposal) => proposal.valid)) actions.push("combat.instinct.approve", "combat.instinct.disable");
  if (!terminal(record.status) && (gm || (record.status === "awaitingResponse" && ownsInitiator))) actions.push("combat.cancel");
  return Object.freeze(actions);
}

export async function legalResponseWeaponIdsForWorkflow(
  env: Pick<CombatWorkflowEnvironment, "resolveActor" | "resolveMessage" | "createId">,
  messageUuid: string,
): Promise<readonly string[]> {
  const message = await env.resolveMessage(messageUuid);
  const stored = message?.flags.witchIron?.combatWorkflow;
  const record = stored ? normalizePersistedRecord(stored) : undefined;
  if (!record || record.status !== "awaitingResponse") return [];
  const actor = await requiredActor(env, record.opposition.actorUuid);
  const values: string[] = [];
  for (const item of actor.items) {
    if (item.type !== "weapon" || item.system.equipped !== true || item.system.configurationStatus !== "configured"
      || item.system.attackMode !== "melee") continue;
    if (record.attack?.mode === "ranged") {
      const evaluation = shieldEvaluation(actor, item, record, "combatResponsePermission", env);
      if (!evaluation.permissions.some((entry) => entry.permission === "meleeDefenseAgainstRanged" && entry.allowed)) continue;
    }
    values.push(item.id);
  }
  return Object.freeze(values.sort());
}

export async function coverViewForWorkflow(
  environment: Pick<CombatWorkflowEnvironment, "resolveMessage">,
  messageUuid: string,
) {
  const record = await workflowForMessage(environment, messageUuid);
  if (!record) throw new Error("Combat workflow ChatMessage not found.");
  const actingDefenderActorUuid = record.actingDefender ? participantFor(record, record.actingDefender).actorUuid : undefined;
  const finalLocation = record.location?.final;
  return freezeDeep({ phase: record.status,
    ...(actingDefenderActorUuid ? { actingDefenderActorUuid } : {}),
    ...(record.cover ? { cover: structuredClone(record.cover) } : {}),
    ...(record.location?.initial ? { initialLocation: record.location.initial } : {}),
    ...(finalLocation ? { finalLocation, finalLocationCovered: record.cover?.locations[finalLocation] === true } : {}),
    ...(record.blockedByCover ? { blockedByCover: structuredClone(record.blockedByCover) } : {}),
    proposals: structuredClone(record.proposals ?? []) });
}

export async function legalPreviewsForWorkflow(
  environment: Pick<CombatWorkflowEnvironment, "resolveMessage" | "resolveActor" | "createId">,
  messageUuid: string,
) {
  const message = await environment.resolveMessage(messageUuid);
  const record = requireRecord(message);
  return legalCombatPreviewsForRecord(record, environment);
}

export async function previewDamageForWorkflow(
  environment: Pick<CombatWorkflowEnvironment, "resolveMessage" | "resolveActor" | "createId">,
  messageUuid: string,
  weaponWear: number,
  armorWearAllocations: readonly ArmorWearAllocation[],
  locationPath?: readonly HitLocation[],
) {
  const message = await environment.resolveMessage(messageUuid);
  const record = requireRecord(message);
  if (!["awaitingCoverAndInitialLocation", "awaitingCoverReview", "awaitingLocation", "awaitingAdjustment", "awaitingBattleWear"].includes(record.status)) {
    throw new Error("Damage previews require an active location or Battle Wear phase.");
  }
  const mobDefender = isMobRole(record, record.actingDefender);
  const path = locationPath ? [...locationPath] : record.location?.path ? [...record.location.path] : record.location?.final ? [record.location.final] : mobDefender ? ["torso" as const] : [];
  if (path.length < 1) throw new Error("A Damage preview requires a Hit Location path.");
  path.forEach(requireLocation);
  for (let index = 1; index < path.length; index += 1) {
    if (!hitLocationsAdjacent(path[index - 1]!, path[index]!)) throw new Error("The preview path contains an illegal Hit Location jump.");
  }
  if (record.status === "awaitingAdjustment" && path[0] !== record.location?.initial) throw new Error("The preview path must begin at the confirmed initial Hit Location.");
  if (record.status === "awaitingCoverReview" && (path.length !== 1 || path[0] !== record.location?.final)) throw new Error("A forced-location Cover review cannot move the attack.");
  const hitsSpent = Math.max(0, path.length - 1) * 2;
  if (hitsSpent > (record.availableHits ?? 0)) throw new Error("The preview path costs more Hits than are available.");
  const final = path.at(-1);
  if (!final) throw new Error("The final Hit Location is missing.");
  if (record.status !== "awaitingBattleWear" && (weaponWear !== 0 || armorWearAllocations.length > 0)) throw new Error("Battle Wear cannot enter a location preview before its phase.");
  const defender = await actorForRole(record, record.actingDefender!, environment);
  if (record.status === "awaitingBattleWear") {
    if (mobDefender) assertMobDefenderProtection(defender, armorWearAllocations);
    else validateArmorAllocations(defender, final, armorWearAllocations);
  }
  return authoritativeDamagePreview(record, final, environment, weaponWear, armorWearAllocations, path);
}

async function startAreaExchange(command: Extract<CombatCommand, { type: "combat.start" }>, env: CombatWorkflowEnvironment): Promise<CommandResult> {
  assertCommandId(command.commandId);
  if (!command.areaCenter || !command.initiatorTokenUuid) throw new Error("An Area attack requires an initiator Token and one center.");
  if (!env.resolveAreaTargets) throw new Error("Area geometry authority is unavailable.");
  const initiatorActor = await requiredActor(env, command.initiatorActorUuid);
  authorizeActor(initiatorActor, env.user(), "start this attack");
  if (!command.initiatorWeaponItemId) throw new Error("An Area attack must identify its equipped Weapon action.");
  const weapon = embedded(initiatorActor, command.initiatorWeaponItemId, "weapon");
  requireEquipped(weapon); requireConfiguredWeapon(weapon); requireLoadedForAttack(weapon);
  const policy = resolveCombatTargetPolicy(weapon.system.traitIds ?? []);
  if (policy.id !== "weaponQuality.area") throw new Error("This Weapon does not authorize an Area exchange.");
  if (command.target || command.oppositionActorUuid || command.oppositionTokenUuid) throw new Error("An Area attack accepts only an Area center.");
  if (command.calledShot || command.attackManeuvers?.includes("calledShot")) throw new Error("Area attacks cannot make a Called Shot.");
  const rating = resolveWeaponQualities(weapon.system.traitIds ?? []).area;
  const radiusFeet = rating * 5;
  const maximumRangeFeet = Number(weapon.system.range ?? 0);
  const discovered = await env.resolveAreaTargets({ center: command.areaCenter, initiatorTokenUuid: command.initiatorTokenUuid, radiusFeet, ...(maximumRangeFeet > 0 ? { maximumRangeFeet } : {}) });
  const discoveredTargets = discoverAreaTargets({ center: discovered.center, radiusFeet, candidates: discovered.candidates, viewerIsGM: env.user().isGM });
  const targets = weapon.system.areaIncludesSelf === true
    ? discoveredTargets
    : discoveredTargets.filter((entry) => entry.tokenUuid !== command.initiatorTokenUuid);
  const first = targets.find((entry) => entry.actorUuid !== initiatorActor.uuid);
  if (!first) throw new Error("An Area exchange requires at least one eligible opposition Token.");
  const { areaCenter: _areaCenter, target: _target, ...singleCompatible } = command;
  const result = await start({ ...singleCompatible, oppositionActorUuid: first.actorUuid, oppositionTokenUuid: first.tokenUuid }, env);
  if (!result.ok) return result;
  const messageUuid = (result.data as { workflowMessageUuid: string }).workflowMessageUuid;
  const message = await env.resolveMessage(messageUuid);
  const base = requireRecord(message);
  if (!base.attack?.area) throw new Error("The server-resolved Weapon did not authorize Area targeting.");
  const branches = createDefenderBranches(base.workflowId, targets);
  for (const branch of branches) {
    const legacy = structuredClone(base);
    const actor = await requiredActor(env, branch.participant.actorUuid);
    legacy.opposition = {
      role: "opposition", actorUuid: actor.uuid, actorName: actor.name, tokenUuid: branch.participant.tokenUuid,
      tokenName: branch.participant.tokenName, statId: statForActor(actor),
    };
    legacy.status = "awaitingResponse";
    delete legacy.oppositionCheck; delete legacy.response; delete legacy.quarrel; delete legacy.actingAttacker;
    delete legacy.actingDefender; delete legacy.availableHits; delete legacy.cover; delete legacy.location;
    branch.legacyWorkflow = legacy;
  }
  const areaPolicy = combatTargetPolicyRegistry().find((entry) => entry.id === "weaponQuality.area")!;
  base.status = "awaitingResponses";
  base.targetPolicy = { ...areaPolicy, rating, radiusFeet } as import("@witch-iron/contracts").CombatTargetPolicySnapshotV1;
  base.areaCenter = structuredClone(discovered.center);
  base.sharedCosts = initialSharedCosts(base.initiator.weaponItemUuid);
  base.targetOrder = branches.map((branch) => branch.defenderId);
  base.defenders = branches;
  base.events = [...result.events];
  base.receipts = [{ commandId: command.commandId, commandHash: stableRuleDigest(command), status: "completed", resultRevision: base.revision + 1, timestamp: env.now() }];
  delete base.currentDefenderId;
  base.revision += 1; base.updatedAt = iso(env.now());
  await persistMessage(message!, base);
  return { ok: true, commandType: command.type, data: { workflowMessageUuid: messageUuid, workflow: snapshot(base) }, events: result.events };
}

async function start(command: Extract<CombatCommand, { type: "combat.start" }>, env: CombatWorkflowEnvironment): Promise<CommandResult> {
  assertCommandId(command.commandId);
  if (!command.oppositionActorUuid) throw new Error("A single-target attack requires an opposition Actor.");
  if (command.initiatorActorUuid === command.oppositionActorUuid) throw new Error("An Actor cannot attack itself.");
  const initiatorActor = await requiredActor(env, command.initiatorActorUuid);
  const oppositionActor = await requiredActor(env, command.oppositionActorUuid);
  const oppositionToken = command.oppositionTokenUuid
    ? await env.resolveToken?.(command.oppositionTokenUuid)
    : undefined;
  if (command.oppositionTokenUuid && !oppositionToken) throw new Error("The targeted Token no longer exists.");
  if (oppositionToken && oppositionToken.actor?.uuid !== oppositionActor.uuid) throw new Error("The targeted Token does not represent the opposition Actor.");
  authorizeActor(initiatorActor, env.user(), "start this attack");
  const newAttackSelection = command.initiatorWeaponItemId !== undefined || command.attackManeuvers !== undefined;
  let attackStatId = command.initiatorStatId;
  let attackMode = requireAttackMode(command.attackMode ?? "melee");
  let attackQualityHits = 0;
  let attackArea = false;
  let attackAreaRadiusFeet: number | undefined;
  let attackWeapon: FoundryItemDocument | undefined;
  if (newAttackSelection) {
    if (!command.initiatorWeaponItemId) throw new Error("A new combat attack must identify its equipped Weapon action.");
    const weapon = embedded(initiatorActor, command.initiatorWeaponItemId, "weapon"); requireEquipped(weapon);
    attackWeapon = weapon;
    requireConfiguredWeapon(weapon);
    requireLoadedForAttack(weapon);
    attackMode = requireAttackMode(weapon.system.attackMode);
    attackStatId = weapon.system.checkStatId as ActorCheckStatId;
    const qualities = resolveWeaponQualities(weapon.system.traitIds ?? []);
    attackQualityHits = qualities.attackHits;
    attackArea = qualities.area > 0;
    attackAreaRadiusFeet = attackArea ? qualities.area * 5 : undefined;
  }
  const initiator = participant(initiatorActor, "initiator", attackStatId, command.initiatorWeaponItemId);
  const initiatorProfile = buildActorCombatProfile(initiatorActor, command.initiatorWeaponItemId);
  const selectedWeapon = initiatorProfile.selectedWeapon;
  const snapshotQualities = attackWeapon ? resolveWeaponQualities(attackWeapon.system.traitIds ?? []) : resolveWeaponQualities([]);
  const weaponEffectiveDamage = selectedWeapon?.effectiveDamage ?? initiatorProfile.legacyWeaponDamageFallback;
  const weaponQualityDamage = attackWeapon?.system.mechanicalValueMode === "canonicalListed" ? 0 : snapshotQualities.damageBonus;
  const damageSnapshot = {
    actorBaseDamage: initiatorProfile.baseDamage,
    weaponEffectiveDamage,
    weaponQualityDamage,
    baseDamage: Math.max(0, initiatorProfile.baseDamage + weaponEffectiveDamage + weaponQualityDamage),
  };
  const opposition: CombatParticipant = {
    role: "opposition", actorUuid: oppositionActor.uuid, actorName: oppositionActor.name, statId: statForActor(oppositionActor),
    ...(oppositionToken ? { tokenUuid: oppositionToken.uuid, tokenName: oppositionToken.name } : {}),
  };
  const target = actorCheckTarget(initiatorActor, attackStatId);
  const attackManeuvers = uniqueManeuvers(command.attackManeuvers ?? (command.attackManeuver ? [command.attackManeuver] : []));
  const attackDefinitions = attackManeuvers.map((id) => attackManeuverDefinition(id, attackMode));
  if (attackManeuvers.includes("charge") && (!command.initiatorWeaponItemId || attackMode !== "melee")) throw new Error("Charge requires an equipped melee Weapon attack.");
  if (attackManeuvers.includes("calledShot") && attackArea) throw new Error("Area attacks cannot make a Called Shot.");
  const initiatorMob = normalizeMobState(initiatorActor.system.mob, initiatorActor.uuid);
  const oppositionMob = normalizeMobState(oppositionActor.system.mob, oppositionActor.uuid);
  if (attackManeuvers.includes("calledShot") && oppositionMob.enabled) throw new Error("Called Shots are not legal against a Mob.");
  if (initiatorMob.enabled && initiatorMob.routed) throw new Error("Rout consequences require a ruling before this Mob can act.");
  const attackManeuver: CombatAttackManeuver = attackManeuvers.includes("calledShot") ? "calledShot" : attackManeuvers.includes("charge") ? "charge" : "standard";
  const calledShot = attackManeuvers.includes("calledShot") ? requireCalledShot(command.calledShot) : undefined;
  if (!attackManeuvers.includes("calledShot") && command.calledShot) throw new Error("Only a Called Shot may select a specific Hit Location.");
  const attackHitModifier = attackDefinitions.reduce((sum, definition) => sum + definition.hitModifier, 0);
  const initiatorCount = initiatorMob.enabled ? initiatorMob.bodies : 1;
  const oppositionCount = oppositionMob.enabled ? oppositionMob.bodies : 1;
  const overwhelm = attackMode === "melee" && initiatorCount > oppositionCount ? overwhelmModifier(initiatorCount, oppositionCount) : 0;
  const checkContext: CheckContext = { actorUuid: initiatorActor.uuid, statId: attackStatId, purpose: "combat-initiation",
    tags: ["physical", "visual", attackMode], targetActorUuid: oppositionActor.uuid,
    ...(oppositionMob.enabled ? { targetIsMob: true } : {}),
    ...(initiator.weaponItemId ? { weaponItemId: initiator.weaponItemId } : {}), attackMode,
    ...(overwhelm ? { situationalModifiers: [{ id: "overwhelm", label: `Overwhelm (${initiatorCount}:${oppositionCount})`, targetDelta: overwhelm, hitsDelta: 0, required: true }] } : {}),
    ...(newAttackSelection ? { combatActionId: "weaponAttack" as const } : {}) };
  const checkSetup = command.checkSetup ? assembleCheck(initiatorActor, checkContext, command.checkSetup, { isGM: overwhelm > 0 || env.user().isGM }) : undefined;
  if (checkSetup && !sameManeuvers(checkSetup.selectedManeuverIds, newAttackSelection ? attackManeuvers : attackManeuvers.length ? attackManeuvers : [])) throw new Error("The assembled Check maneuvers do not match the attack maneuvers.");
  const initiatorCheck = { ...resolveCheck({ ...command.rollRequest, target: checkSetup?.finalTarget ?? Math.max(0, target + overwhelm),
    hitModifier: (command.rollRequest?.hitModifier ?? 0) + (checkSetup?.hitsDelta ?? attackHitModifier + attackQualityHits) }, env.random), ...(checkSetup ? { setup: checkSetup } : {}) };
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
    ...((initiatorMob.enabled || oppositionMob.enabled) ? { mobParticipants: {
      ...(initiatorMob.enabled ? { initiator: { bodies: initiatorMob.bodies, scale: mobScale(initiatorMob.bodies) } } : {}),
      ...(oppositionMob.enabled ? { opposition: { bodies: oppositionMob.bodies, scale: mobScale(oppositionMob.bodies) } } : {}),
    } } : {}),
    attack: { mode: attackMode, maneuver: attackManeuver, maneuvers: attackManeuvers, hitModifier: attackHitModifier + attackQualityHits, damageSnapshot,
      ...(attackWeapon ? { weaponSnapshot: { itemId: attackWeapon.id, itemUuid: attackWeapon.uuid, name: attackWeapon.name, system: structuredClone(attackWeapon.system as WeaponData) } } : {}),
      ...(calledShot ? { calledShot } : {}), ...(attackArea ? { area: true, areaRadiusFeet: attackAreaRadiusFeet! } : {}) },
    initiatorCheck,
    ...(checkSetup ? { checkSetups: { initiator: checkSetup } } : {}),
  };
  const message = await env.createMessage({
    speaker: ChatMessage.getSpeaker({ actor: initiatorActor }),
    content: renderCombatWorkflowCard(record),
    // Check setup snapshots are deliberately immutable. Foundry normalizes
    // ChatMessage flag data in place, so give the document layer a mutable
    // transport clone instead of the authoritative in-memory snapshot.
    flags: { witchIron: { combatWorkflow: structuredClone(record) } },
  });
  const createdEvent = workflowEvent(env, "combat.workflowStarted", record, message.uuid, { initiator, opposition, initiatorCheck });
  const initiatorResolution = combatCheckResolution(
    record, "initiator", command.commandId, command.type, message.uuid,
    command.rollRequest?.roll !== undefined, env,
  );
  record.checkResolutionIds = { initiator: initiatorResolution.resolutionId };
  record.resolutionRecords = [initiatorResolution];
  await persistMessage(message, record);
  await env.indexResolutions?.([initiatorResolution], message.uuid).catch(() => undefined);
  return success(command.type, { workflowMessageUuid: message.uuid, workflow: snapshot(record) }, createdEvent);
}

async function transition(command: Exclude<CombatCommand, { type: "combat.start" }>, env: CombatWorkflowEnvironment): Promise<CommandResult> {
  assertCommandId(command.commandId);
  const message = await env.resolveMessage(command.workflowMessageUuid);
  const current = requireRecord(message);
  if ((current.defenders?.length ?? 0) > 1) return transitionAreaExchange(command, message!, current, env);
  const instinctReceipt = current.instinctReceipts?.find((receipt) => receipt.commandId === command.commandId);
  if (instinctReceipt && command.type.startsWith("combat.instinct.")) {
    return { ok: true, commandType: command.type, data: snapshot(current), events: [] };
  }
  if (command.type === "combat.cover.confirm" && current.coverReceipt?.commandId === command.commandId && current.cover) {
    return { ok: true, commandType: command.type, data: snapshot(current), events: [] };
  }
  if (command.type === "combat.adjustLocation" && current.terminalReceipt?.commandId === command.commandId && current.blockedByCover) {
    return { ok: true, commandType: command.type, data: snapshot(current), events: [] };
  }
  if (command.type === "combat.resolve" && current.status === "resolved" && current.resolution) {
    return { ok: true, commandType: command.type, data: snapshot(current.resolution), events: [] };
  }
  if (terminal(current.status) && !(command.type === "combat.editCheck" && current.avoidance)) throw new Error(`Combat workflow is ${current.status} and cannot change.`);
  if (command.expectedRevision !== current.revision) {
    throw new Error(`Stale combat workflow revision: expected ${command.expectedRevision}; current ${current.revision}.`);
  }
  const record = structuredClone(current);
  let eventType = "";
  let eventPayload: Record<string, unknown> = {};
  let pendingLuck: { actor: FoundryActorDocument; before: number; after: number } | undefined;

  switch (command.type) {
    case "combat.respond": {
      requireStatus(record, "awaitingResponse");
      const actor = await requiredActor(env, record.opposition.actorUuid);
      authorizeActor(actor, env.user(), "respond to this attack");
      const newResponseSelection = command.oppositionWeaponItemId !== undefined || command.responseManeuvers !== undefined;
      let responseStatId = command.oppositionStatId;
      let baseResponse: CombatResponseManeuver = command.responseManeuver === "lightFoot" ? "dodge" : command.responseManeuver ?? (record.attack?.mode === "ranged" ? "dodge" : "melee");
      let responseQualityHits = 0;
      if (newResponseSelection) {
        if (command.oppositionWeaponItemId) {
          const weapon = embedded(actor, command.oppositionWeaponItemId, "weapon"); requireEquipped(weapon);
          requireConfiguredWeapon(weapon);
          if (weapon.system.attackMode !== "melee") throw new Error("Only a melee Weapon can make a Weapon Response.");
          if (record.attack?.mode === "ranged") {
            const permission = shieldEvaluation(actor, weapon, record, "combatResponsePermission", env);
            if (!permission.permissions.some((entry) => entry.permission === "meleeDefenseAgainstRanged" && entry.allowed)) {
              throw new Error("Only a Shield Weapon can respond to a ranged attack.");
            }
          }
          const qualities = resolveWeaponQualities(weapon.system.traitIds ?? []);
          responseStatId = weapon.system.checkStatId as ActorCheckStatId;
          responseQualityHits = qualities.defenseHits;
          baseResponse = "melee";
        } else {
          responseStatId = actor.system.stats?.score === undefined ? "quickness" : "score";
          baseResponse = "dodge";
        }
      }
      if (baseResponse === "melee" && !command.oppositionWeaponItemId) throw new Error("A Weapon Response must identify its equipped Weapon action.");
      record.opposition = participant(actor, "opposition", responseStatId, command.oppositionWeaponItemId, false);
      const target = actorCheckTarget(actor, responseStatId);
      const responseManeuvers = uniqueManeuvers(command.responseManeuvers ?? []);
      const responseDefinitions = [responseManeuverDefinition(baseResponse, record.attack?.mode ?? "melee"), ...responseManeuvers.map((id) => responseManeuverDefinition(id, record.attack?.mode ?? "melee"))];
      if (baseResponse === "melee" && record.attack?.mode === "ranged" && !record.opposition.weaponItemId) throw new Error("A ranged attack requires Dodge or an equipped Shield Weapon response.");
      const actionId = baseResponse === "melee" ? "weaponResponse" : "dodge";
      for (const definition of responseDefinitions) if (!definition.actionIds.includes(actionId)) throw new Error(`${definition.id} is not applicable to this response action.`);
      if (responseManeuvers.includes("brace") && !braceReady(actor)) throw new Error("Brace requires a readied defensive stance.");
      const consequential = responseDefinitions.find((definition) => definition.id === "giveGround") ?? responseDefinitions.find((definition) => definition.id === "brace") ?? responseDefinitions[0]!;
      const responseManeuver = consequential.id;
      const responseHitModifier = responseDefinitions.reduce((sum, definition) => sum + definition.hitModifier, 0);
      const initiatorActor = await requiredActor(env, record.initiator.actorUuid);
      const respondingMob = normalizeMobState(actor.system.mob, actor.uuid);
      const initiatingMob = normalizeMobState(initiatorActor.system.mob, initiatorActor.uuid);
      const respondingCount = respondingMob.enabled ? respondingMob.bodies : 1;
      const initiatingCount = initiatingMob.enabled ? initiatingMob.bodies : 1;
      const responseOverwhelm = actionId === "weaponResponse" && record.attack?.mode === "melee" && respondingCount > initiatingCount
        ? overwhelmModifier(respondingCount, initiatingCount) : 0;
      const responseContext: CheckContext = { actorUuid: actor.uuid, statId: responseStatId, purpose: "combat-response",
        tags: ["physical", "visual", "combat-response", record.attack?.mode ?? "melee"], targetActorUuid: record.initiator.actorUuid,
        workflowMessageUuid: command.workflowMessageUuid, ...(record.opposition.weaponItemId ? { weaponItemId: record.opposition.weaponItemId } : {}), attackMode: record.attack?.mode ?? "melee",
        ...(responseOverwhelm ? { situationalModifiers: [{ id: "overwhelm", label: `Overwhelm (${respondingCount}:${initiatingCount})`, targetDelta: responseOverwhelm, hitsDelta: 0, required: true }] } : {}),
        ...(newResponseSelection ? { combatActionId: actionId } : {}) };
      const responseSetup = command.checkSetup ? assembleCheck(actor, responseContext, command.checkSetup, { isGM: responseOverwhelm > 0 || env.user().isGM }) : undefined;
      if (responseSetup && !sameManeuvers(responseSetup.selectedManeuverIds, newResponseSelection ? responseManeuvers : [baseResponse])) throw new Error("The assembled Check maneuvers do not match the response maneuvers.");
      const oppositionCheck = { ...resolveCheck({ ...command.rollRequest, target: responseSetup?.finalTarget ?? Math.max(0, target + responseOverwhelm),
        hitModifier: (command.rollRequest?.hitModifier ?? 0) + (responseSetup?.hitsDelta ?? responseHitModifier + responseQualityHits) }, env.random), ...(responseSetup ? { setup: responseSetup } : {}) };
      const quarrel = resolveQuarrel({
        initiator: checkAsRequest(record.initiatorCheck),
        opposition: checkAsRequest(oppositionCheck),
      });
      record.oppositionCheck = oppositionCheck;
      if (responseSetup) record.checkSetups = { ...(record.checkSetups ?? {}), opposition: responseSetup };
      record.response = {
        maneuver: responseManeuver,
        maneuvers: [baseResponse, ...responseManeuvers],
        hitModifier: responseHitModifier + responseQualityHits,
        canCounterInjure: responseDefinitions.every((definition) => definition.canCounterInjure),
        ...(consequential.movementInstruction ? { movementInstruction: consequential.movementInstruction } : {}),
      };
      record.quarrel = { ...quarrel, initiator: record.initiatorCheck, opposition: oppositionCheck };
      applyQuarrelState(record);
      eventType = "combat.responseRecorded";
      eventPayload = { oppositionCheck, quarrel: record.quarrel, actingAttacker: record.actingAttacker };
      break;
    }
    case "combat.editCheck": {
      if (!(["awaitingResponse", "awaitingCost", "awaitingLocation", "awaitingCoverAndInitialLocation", "awaitingCoverReview"].includes(record.status) || record.avoidance)) {
        throw new Error("Checks can only be edited before a Hit Location is confirmed.");
      }
      if (command.role === "opposition" && !record.oppositionCheck) throw new Error("The opposition Check has not been rolled yet.");
      const actor = await actorForRole(record, command.role, env);
      authorizeActor(actor, env.user(), "edit this combat Check");
      const participant = participantFor(record, command.role);
      const currentCheck = command.role === "initiator" ? record.initiatorCheck : record.oppositionCheck!;
      const priorEdit = record.checkEdits?.[command.role];
      if (command.reset) {
        if (!priorEdit?.originalCheck) throw new Error("This older modified Check has no saved original state to restore.");
        const currentLuck = Number(actor.system.luck?.value ?? 0);
        const maximumLuck = Number(actor.system.luck?.max ?? currentLuck);
        const refundedLuck = Math.min(maximumLuck, currentLuck + priorEdit.luckSpent);
        if (refundedLuck !== currentLuck) pendingLuck = { actor, before: currentLuck, after: refundedLuck };
        if (command.role === "initiator") record.initiatorCheck = structuredClone(priorEdit.originalCheck);
        else record.oppositionCheck = structuredClone(priorEdit.originalCheck);
        delete record.checkEdits?.[command.role];
        resetPostCheckState(record);
        if (record.oppositionCheck) applyQuarrelState(record);
        else {
          record.status = "awaitingResponse";
          delete record.quarrel; delete record.actingAttacker; delete record.actingDefender; delete record.availableHits;
        }
        eventType = "combat.checkEdited";
        eventPayload = { role: command.role, check: command.role === "initiator" ? record.initiatorCheck : record.oppositionCheck, reset: true };
        break;
      }
      const target = actorCheckTarget(actor, participant.statId);
      const modifiedTarget = command.modifiedTarget ?? currentCheck.modifiedTarget;
      if (!Number.isFinite(modifiedTarget) || modifiedTarget < 0) throw new Error("Modified Check target must be a non-negative number.");
      const luckModifier = command.luckModifier ?? priorEdit?.luckModifier ?? 0;
      if (!Number.isInteger(luckModifier)) throw new Error("Luck roll modifier must be an integer.");
      const previousLuckSpent = priorEdit?.luckSpent ?? 0;
      const luckSpent = Math.abs(luckModifier);
      const currentLuck = Number(actor.system.luck?.value ?? 0);
      const maximumLuck = Number(actor.system.luck?.max ?? currentLuck);
      const availableLuck = currentLuck + previousLuckSpent;
      if (luckSpent > availableLuck) throw new Error(`${actor.name} has only ${availableLuck} Luck available for this Check.`);
      const nextLuck = Math.min(maximumLuck, currentLuck + previousLuckSpent - luckSpent);
      if (nextLuck !== currentLuck) pendingLuck = { actor, before: currentLuck, after: nextLuck };
      const assembledHitModifier = checkSetupHits(record, command.role);
      const fallbackHitModifier = priorEdit?.hitModifier
        ?? (currentCheck.outcome === "success" || currentCheck.outcome === "critical"
          ? currentCheck.hits - currentCheck.naturalHits - assembledHitModifier : 0);
      const hitModifier = command.hitModifier ?? fallbackHitModifier;
      if (!Number.isInteger(hitModifier)) throw new Error("+Hits bonus must be an integer.");
      const recalculated = resolveCheck({
        target,
        ...(command.reroll ? {} : { roll: command.roll ?? currentCheck.originalRoll }),
        difficultyModifier: modifiedTarget - target,
        reverse: command.reverse ?? currentCheck.reversed,
        luckModifier,
        hitModifier: assembledHitModifier + hitModifier,
      }, env.random);
      const setup = record.checkSetups?.[command.role] ?? currentCheck.setup;
      const edited = { ...recalculated, ...(setup ? { setup: structuredClone(setup) } : {}) };
      if (command.role === "initiator") record.initiatorCheck = edited;
      else record.oppositionCheck = edited;
      record.checkEdits ??= {};
      record.checkEdits[command.role] = {
        originalCheck: structuredClone(priorEdit?.originalCheck ?? currentCheck),
        luckSpent,
        luckModifier,
        hitModifier,
        rerolls: (priorEdit?.rerolls ?? 0) + (command.reroll ? 1 : 0),
        updatedByUserId: env.user().id,
      };
      resetPostCheckState(record);
      if (record.oppositionCheck) applyQuarrelState(record);
      else {
        record.status = "awaitingResponse";
        delete record.quarrel; delete record.actingAttacker; delete record.actingDefender; delete record.availableHits;
      }
      eventType = "combat.checkEdited";
      eventPayload = { role: command.role, check: edited, edit: record.checkEdits[command.role] };
      break;
    }
    case "combat.recordCost": {
      requireStatus(record, "awaitingCost"); await authorizeRole(record, record.actingAttacker, env, "record the cost");
      const note = boundedText(command.note, "Victory-at-a-Cost note", 1000, false);
      record.cost = { required: true, ...(note ? { note } : {}), recordedByUserId: env.user().id };
      if (isMobRole(record, record.actingDefender)) enterMobBattleWear(record);
      else record.status = coverPhaseFor(record);
      eventType = "combat.costRecorded"; eventPayload = { note };
      break;
    }
    case "combat.cover.confirm": {
      if (record.status !== "awaitingCoverAndInitialLocation" && record.status !== "awaitingCoverReview") throw new Error(`combat command requires a Cover phase; current state is ${record.status}.`);
      await authorizeRole(record, record.actingDefender, env, "confirm Cover");
      const defender = participantFor(record, record.actingDefender!);
      if (command.actingDefenderActorUuid !== defender.actorUuid) throw new Error("Cover must belong to the current acting defender.");
      const locations = normalizeCoverLocations(command.locations);
      const sourceLabel = command.sourceLabel === undefined ? undefined : boundedText(command.sourceLabel, "Cover source label", 80, false);
      const forcedLocationReview = record.status === "awaitingCoverReview";
      if (forcedLocationReview && command.initialLocation !== undefined) throw new Error("A forced-location Cover review cannot select an initial location.");
      if (!forcedLocationReview && command.initialLocation === undefined) throw new Error("Normal Cover confirmation requires an initial Hit Location.");
      const snapshotValue = coverSnapshot(command.commandId, record, defender.actorUuid, locations, sourceLabel, env);
      record.cover = snapshotValue;
      record.coverReceipt = { commandId: command.commandId, resultRevision: record.revision + 1, snapshotId: snapshotValue.snapshotId };
      expireProposals(record);
      if (forcedLocationReview) {
        const final = record.location?.final;
        if (!final) throw new Error("The forced Hit Location is missing.");
        if (coverBlocksInjury(locations, final)) {
          blockByCover(record, command.commandId, final, [final], env);
          eventType = "combat.coverBlockedInjury";
          eventPayload = { cover: snapshotValue, resolution: record.blockedByCover! };
        } else {
          record.status = "awaitingBattleWear";
          record.battleWear = {};
          eventType = "combat.coverConfirmed";
          eventPayload = { cover: snapshotValue, finalLocation: final };
        }
      } else {
        const initial = requireLocation(command.initialLocation!);
        record.location = { initial };
        record.status = "awaitingAdjustment";
        eventType = "combat.coverConfirmed";
        eventPayload = { cover: snapshotValue, initialLocation: initial };
      }
      break;
    }
    case "combat.chooseLocation": {
      requireStatus(record, "awaitingLocation"); await authorizeRole(record, record.actingDefender, env, "choose the Hit Location");
      const location = requireLocation(command.initialLocation);
      record.location = { initial: location }; record.status = "awaitingAdjustment";
      eventType = "combat.locationChosen"; eventPayload = { initialLocation: location };
      break;
    }
    case "combat.instinct.propose": {
      if (!env.user().isGM) throw new Error("Only a GM may create a persisted Combat Instinct proposal.");
      const actor = await requiredActor(env, command.actorUuid);
      if (actor.system.stats?.score === undefined) throw new Error("Combat Instincts are available only to NPC/monster Actors in 0.8.");
      if (![record.initiator.actorUuid, record.opposition.actorUuid].includes(actor.uuid)) throw new Error("The proposed Actor is not a combat participant.");
      if (record.disabledInstinctActorUuids?.includes(actor.uuid)) throw new Error("Combat Instincts are disabled for this Actor in this workflow.");
      assertMobAutomationAvailable(actor);
      const proposal = await createInstinctProposal(record, actor, command.decisionType, env);
      expireProposals(record, actor.uuid, command.decisionType);
      record.proposals ??= [];
      record.proposals.push(proposal);
      record.instinctReceipts ??= [];
      record.instinctReceipts.push({ commandId: command.commandId, proposalId: proposal.proposalId, resultRevision: record.revision + 1, action: "propose" });
      eventType = "combat.instinctProposalCreated";
      eventPayload = { proposal };
      break;
    }
    case "combat.instinct.disable": {
      if (!env.user().isGM) throw new Error("Only a GM may disable Combat Instincts for a workflow.");
      if (![record.initiator.actorUuid, record.opposition.actorUuid].includes(command.actorUuid)) throw new Error("The Actor is not a combat participant.");
      record.disabledInstinctActorUuids = [...new Set([...(record.disabledInstinctActorUuids ?? []), command.actorUuid])];
      expireProposals(record, command.actorUuid);
      record.instinctReceipts ??= [];
      record.instinctReceipts.push({ commandId: command.commandId, resultRevision: record.revision + 1, action: "disable" });
      eventType = "combat.instinctDisabled";
      eventPayload = { actorUuid: command.actorUuid };
      break;
    }
    case "combat.instinct.approve": {
      if (!env.user().isGM) throw new Error("Only a GM may approve a Combat Instinct proposal.");
      const proposal = record.proposals?.find((value) => value.proposalId === command.proposalId);
      if (!proposal || !proposal.valid) throw new Error("The Combat Instinct proposal is missing or expired.");
      if (proposal.createdRevision !== record.revision) throw new Error("The Combat Instinct proposal is stale and must be recomputed.");
      assertMobAutomationAvailable(await requiredActor(env, proposal.actorUuid));
      await applyApprovedProposal(record, proposal, command.commandId, env);
      proposal.valid = false;
      record.instinctReceipts ??= [];
      record.instinctReceipts.push({ commandId: command.commandId, proposalId: proposal.proposalId, resultRevision: record.revision + 1, action: "approve" });
      eventType = record.status === "blockedByCover" ? "combat.coverBlockedInjury" : "combat.instinctProposalApproved";
      eventPayload = { proposalId: proposal.proposalId, decisionType: proposal.decisionType, resultingStatus: record.status, ...(record.blockedByCover ? { resolution: record.blockedByCover } : {}) };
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
      const final = command.path[command.path.length - 1]!;
      record.location = { initial, path: [...command.path], final, hitsSpent, hitsRemaining: available - hitsSpent };
      expireProposals(record);
      if (record.cover && coverBlocksInjury(record.cover.locations, final)) {
        blockByCover(record, command.commandId, final, command.path, env);
        eventType = "combat.coverBlockedInjury"; eventPayload = { ...record.location, cover: record.cover, resolution: record.blockedByCover! };
      } else {
        record.status = "awaitingBattleWear"; record.battleWear = {};
        eventType = "combat.locationAdjusted"; eventPayload = { ...record.location };
      }
      break;
    }
    case "combat.commitBattleWear": {
      requireStatus(record, "awaitingBattleWear");
      const finalLocation = record.location?.final;
      const mobDefender = isMobRole(record, record.actingDefender);
      if (!mobDefender && !finalLocation) throw new Error("The final Hit Location is missing.");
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
          requireConfiguredWeapon(item);
          if (command.weaponWear > 0 && !resolveWeaponQualities(item.system.traitIds ?? []).battleWearAllowed) throw new Error(`${item.name} cannot be damaged for Battle Wear.`);
          const remaining = Math.max(0, Number(item.system.baseDamage) - Number(item.system.wear));
          if (command.weaponWear > remaining) throw new Error("Weapon Battle Wear exceeds remaining durability.");
        }
        record.battleWear.attacker = { role: "attacker", weaponWear: command.weaponWear, committedByUserId: env.user().id };
        eventPayload = { role: "attacker", weaponWear: command.weaponWear };
      } else {
        if (mobDefender) throw new Error("Anatomical Armor Battle Wear is not legal for a Mob defender.");
        if (record.battleWear.defender) throw new Error("Defender Battle Wear is already committed.");
        await authorizeRole(record, record.actingDefender, env, "commit defender Battle Wear");
        const actor = await actorForRole(record, record.actingDefender!, env);
        validateArmorAllocations(actor, finalLocation!, command.armorWearAllocations);
        record.battleWear.defender = {
          role: "defender",
          armorWearAllocations: command.armorWearAllocations.map((value) => ({ ...value, armorItemName: embedded(actor, value.armorItemId, "armor").name })),
          committedByUserId: env.user().id,
        };
        eventPayload = { role: "defender", armorWearAllocations: command.armorWearAllocations };
      }
      if (record.battleWear.attacker && record.battleWear.defender) {
        record.status = "readyToResolve";
      }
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
  const addedResolutions: ResolutionRecordV1[] = [];
  if (command.type === "combat.respond") {
    const oppositionResolution = combatCheckResolution(
      record, "opposition", command.commandId, command.type, message!.uuid,
      command.rollRequest?.roll !== undefined, env,
    );
    record.checkResolutionIds = { ...(record.checkResolutionIds ?? {}), opposition: oppositionResolution.resolutionId };
    record.resolutionRecords = [...(record.resolutionRecords ?? []), oppositionResolution];
    addedResolutions.push(oppositionResolution);
  }
  if ((record.status === "resolved" || record.status === "blockedByCover")
    && !(record.resolutionRecords ?? []).some((entry) => entry.domain === "combat")) {
    const terminalResolution = terminalCombatResolution(record, command.commandId, command.type, message!.uuid, env);
    record.resolutionRecords = [...(record.resolutionRecords ?? []), terminalResolution];
    addedResolutions.push(terminalResolution);
  }
  if (pendingLuck) await pendingLuck.actor.update({ "system.luck.value": pendingLuck.after });
  try {
    await persistMessage(message!, record);
    await env.indexResolutions?.(addedResolutions, message!.uuid).catch(() => undefined);
  } catch (error) {
    if (pendingLuck) await pendingLuck.actor.update({ "system.luck.value": pendingLuck.before }).catch(() => undefined);
    throw error;
  }
  const createdEvent = workflowEvent(env, eventType, record, message!.uuid, eventPayload);
  return success(command.type, snapshot(record), createdEvent);
}

async function transitionAreaExchange(
  command: Exclude<CombatCommand, { type: "combat.start" }>,
  message: CombatMessageDocument,
  current: CombatWorkflowRecord,
  env: CombatWorkflowEnvironment,
): Promise<CommandResult> {
  const record = structuredClone(current);
  const prior = [...(record.receipts ?? []), ...record.defenders!.flatMap((branch) => branch.receipts)].find((receipt) => receipt.commandId === command.commandId);
  const commandHash = stableRuleDigest(command);
  if (prior) {
    if (prior.commandHash !== commandHash) throw new Error("The command ID was already used with different input.");
    return { ok: true, commandType: command.type, data: snapshot(record), events: [] };
  }
  if (command.expectedRevision !== current.revision) throw new Error(`Stale combat exchange revision: expected ${command.expectedRevision}; current ${current.revision}.`);
  const branch = command.defenderId ? record.defenders!.find((entry) => entry.defenderId === command.defenderId) : undefined;
  const now = env.now();
  const receipt = (): import("@witch-iron/contracts").CombatExchangeReceiptV4 => ({ commandId: command.commandId, commandHash, status: "completed", resultRevision: record.revision + 1, timestamp: now });
  const eventFor = (type: string, selected: import("@witch-iron/contracts").CombatDefenderBranchV4): WitchIronEvent => ({
    id: env.createId(), type, timestamp: now, contractVersion: WITCH_IRON_API_VERSION,
    workflowId: record.workflowId, workflowMessageUuid: message.uuid, revision: record.revision + 1,
    actingUserId: env.user().id, payload: { defenderId: selected.defenderId, actorUuid: selected.participant.actorUuid, tokenUuid: selected.participant.tokenUuid },
  });

  if (command.type === "combat.response.defer") {
    if (!branch) throw new Error("Defender branch not found.");
    requireBranchRevision(command, branch);
    await authorizeBranch(branch, env, "defer this response");
    const event = eventFor("combat.responseDeferred", branch);
    replaceBranch(record, deferAreaBranch(branch, receipt(), event));
    env.emit(event);
  } else if (command.type === "combat.branch.cancel") {
    if (!env.user().isGM) throw new Error("Only a GM may cancel a defender branch.");
    if (!branch) throw new Error("Defender branch not found.");
    requireBranchRevision(command, branch);
    if (terminalBranchStatus(branch.status)) throw new Error("This defender branch is already terminal.");
    const event = eventFor("combat.branchCancelled", branch);
    replaceBranch(record, { ...branch, revision: branch.revision + 1, status: "cancelled", events: [...branch.events, event], receipts: [...branch.receipts, receipt()] });
    env.emit(event);
  } else if (command.type === "combat.respond" || command.type === "combat.response.gmResolve") {
    if (!branch) throw new Error("A multi-target response must identify its defender branch.");
    requireBranchRevision(command, branch);
    if (command.type === "combat.response.gmResolve" && !env.user().isGM) throw new Error("Only a GM may resolve another defender's branch.");
    if (command.type === "combat.respond") await authorizeBranch(branch, env, "respond to this attack");
    const legacy = requiredLegacy(branch);
    const responseCommand = {
      ...command, type: "combat.respond" as const, expectedRevision: legacy.revision,
      oppositionStatId: command.oppositionStatId,
    };
    const legacyResult = await runLegacyTransition(responseCommand, legacy, message.uuid, env);
    if (!legacyResult.result.ok) return legacyResult.result;
    const nextLegacy = legacyResult.record;
    if (!nextLegacy.oppositionCheck || !nextLegacy.response) throw new Error("The defender response did not produce an opposed Check.");
    const event = eventFor(command.type === "combat.response.gmResolve" ? "combat.responseGmResolved" : "combat.responseRecorded", branch);
    const next = applyAreaBranchResponse(branch, record.initiatorCheck, nextLegacy.oppositionCheck, nextLegacy.response, receipt(), event, command.type === "combat.response.gmResolve");
    next.legacyWorkflow = forceAreaLegacyState(nextLegacy, next);
    replaceBranch(record, next); env.emit(event);
  } else if (command.type === "combat.editCheck" && command.role === "initiator") {
    if (command.defenderId) throw new Error("An initiator Check correction is exchange-scoped, not defender-scoped.");
    if (record.sharedCosts?.resources.status !== "pending") throw new Error("Committed exchange costs require the Resolution inverse authority before correcting the initiator Check.");
    const initiator = await requiredActor(env, record.initiator.actorUuid);
    authorizeActor(initiator, env.user(), "correct the initiator Check");
    const source = record.defenders![0];
    if (!source) throw new Error("This exchange has no defender branches.");
    const edited = await runLegacyTransition({ ...command, expectedRevision: requiredLegacy(source).revision }, requiredLegacy(source), message.uuid, env);
    if (!edited.result.ok) return edited.result;
    record.initiatorCheck = structuredClone(edited.record.initiatorCheck);
    if (edited.record.checkEdits) record.checkEdits = structuredClone(edited.record.checkEdits); else delete record.checkEdits;
    if (edited.record.checkSetups) record.checkSetups = structuredClone(edited.record.checkSetups); else delete record.checkSetups;
    if (edited.record.resolutionRecords) record.resolutionRecords = structuredClone(edited.record.resolutionRecords); else delete record.resolutionRecords;
    if (edited.record.checkResolutionIds) record.checkResolutionIds = structuredClone(edited.record.checkResolutionIds); else delete record.checkResolutionIds;
    record.defenders = record.defenders!.map((selected) => {
      const legacy = requiredLegacy(selected);
      legacy.initiatorCheck = structuredClone(record.initiatorCheck);
      if (record.checkEdits) legacy.checkEdits = structuredClone(record.checkEdits); else delete legacy.checkEdits;
      if (record.checkSetups) legacy.checkSetups = structuredClone(record.checkSetups); else delete legacy.checkSetups;
      if (!selected.oppositionCheck || !selected.response) return { ...selected, revision: selected.revision + 1, legacyWorkflow: legacy, receipts: [...selected.receipts, receipt()] };
      const recalculated = recalculateAreaBranch(selected, record.initiatorCheck, selected.oppositionCheck);
      recalculated.legacyWorkflow = forceAreaLegacyState(legacy, recalculated);
      recalculated.receipts = [...recalculated.receipts, receipt()];
      return recalculated;
    });
  } else if (command.type === "combat.editCheck" && command.role === "opposition") {
    if (!branch) throw new Error("A defender Check correction must identify one defender branch.");
    requireBranchRevision(command, branch);
    if (record.sharedCosts?.resources.status !== "pending") throw new Error("Committed exchange costs require the Resolution inverse authority before correcting a defender Check.");
    await authorizeBranch(branch, env, "correct this defender Check");
    const legacy = requiredLegacy(branch);
    const edited = await runLegacyTransition({ ...command, expectedRevision: legacy.revision }, legacy, message.uuid, env);
    if (!edited.result.ok) return edited.result;
    if (!edited.record.oppositionCheck || !branch.response) throw new Error("The corrected defender Check is incomplete.");
    const recalculated = recalculateAreaBranch(branch, record.initiatorCheck, edited.record.oppositionCheck);
    recalculated.legacyWorkflow = forceAreaLegacyState(edited.record, recalculated);
    recalculated.receipts = [...recalculated.receipts, receipt()];
    replaceBranch(record, recalculated);
  } else if (command.type === "combat.cancel") {
    const irreversible = record.defenders!.some((entry) => entry.resolution || entry.status === "resolved" || entry.status === "blockedByCover");
    if (irreversible) throw new Error("This exchange has committed consequences; use the Resolution correction authority.");
    const initiator = await requiredActor(env, record.initiator.actorUuid);
    if (!env.user().isGM && !owns(initiator, env.user().id, env.user())) throw new Error("Only the initiator or GM may cancel this exchange.");
    record.status = "cancelled";
    record.cancellation = {
      cancelledAt: iso(now),
      cancelledByUserId: env.user().id,
      ...(command.reason ? { reason: boundedText(command.reason, "Cancellation reason", 500, false) } : {}),
    };
    record.defenders = record.defenders!.map((entry) => terminalBranchStatus(entry.status)
      ? entry
      : { ...entry, revision: entry.revision + 1, status: "cancelled" as const, receipts: [...entry.receipts, receipt()] });
  } else if (command.type === "combat.commitBattleWear" && command.role === "attacker") {
    if (!responseBarrierSatisfied(record.defenders!)) throw new Error("Every defender must commit a response before shared Weapon Battle Wear.");
    if (command.expectedSharedCostRevision !== record.sharedCosts?.revision) throw new Error(`Stale shared-cost revision: expected ${command.expectedSharedCostRevision}; current ${record.sharedCosts?.revision}.`);
    if (record.sharedCosts?.weaponBattleWear.status === "committed") throw new Error("Shared Weapon Battle Wear is already committed.");
    const actor = await requiredActor(env, record.initiator.actorUuid);
    authorizeActor(actor, env.user(), "commit attacker Battle Wear");
    assertNonNegativeInteger(command.weaponWear, "Weapon Battle Wear");
    const weaponId = record.initiator.weaponItemId;
    if (command.weaponWear > 0 && !weaponId) throw new Error("Unarmed attacks cannot spend Weapon Battle Wear.");
    if (weaponId) {
      const liveWeapon = actor.items.get(weaponId);
      const consumedSnapshot = record.sharedCosts?.resources.singleUse?.deleted && record.attack?.weaponSnapshot?.itemId === weaponId
        ? record.attack.weaponSnapshot : undefined;
      if (liveWeapon?.type !== "weapon" && !consumedSnapshot) throw new Error("The attacking Weapon is unavailable and no consumed exchange snapshot exists.");
      const weaponName = liveWeapon?.type === "weapon" ? liveWeapon.name : consumedSnapshot!.name;
      const weaponSystem = liveWeapon?.type === "weapon" ? liveWeapon.system as WeaponData : consumedSnapshot!.system;
      if (!weaponSystem.equipped) throw new Error(`${weaponName} is not equipped.`);
      const remaining = Math.max(0, Number(weaponSystem.baseDamage) - Number(weaponSystem.wear));
      if (command.weaponWear > remaining) throw new Error("Weapon Battle Wear exceeds remaining durability.");
      if (command.weaponWear > 0 && !resolveWeaponQualities(weaponSystem.traitIds ?? []).battleWearAllowed) {
        throw new Error(`${weaponName} cannot be damaged for Battle Wear.`);
      }
      if (command.weaponWear > 0 && liveWeapon?.type === "weapon") {
        await liveWeapon.update({ "system.wear": applyWeaponWear(weaponSystem, command.weaponWear).wear });
      }
    }
    const advancing = record.defenders!.filter((entry) => !terminalBranchStatus(entry.status));
    for (const selected of advancing) {
      const legacy = requiredLegacy(selected);
      if (legacy.status !== "awaitingBattleWear") throw new Error(`${selected.participant.tokenName} has not completed Cover review.`);
      legacy.battleWear ??= {};
      legacy.battleWear.attacker = { role: "attacker", weaponWear: command.weaponWear, committedByUserId: env.user().id };
      legacy.attack = { ...legacy.attack!, exchangeSharedCosts: "skip" };
      if (legacy.battleWear.defender) legacy.status = "readyToResolve";
      selected.legacyWorkflow = legacy;
      selected.revision += 1;
      selected.status = "awaitingArmorWear";
      selected.receipts = [...selected.receipts, receipt()];
    }
    record.sharedCosts = {
      ...record.sharedCosts!,
      revision: record.sharedCosts!.revision + 1,
      weaponBattleWear: {
        ...record.sharedCosts!.weaponBattleWear,
        status: "committed",
        amount: command.weaponWear,
        damageBonus: command.weaponWear,
        receiptIds: [...record.sharedCosts!.weaponBattleWear.receiptIds, `weapon-wear:${command.commandId}`],
      },
    };
  } else {
    if (!responseBarrierSatisfied(record.defenders!)) throw new Error("Every defender must commit a response before this exchange can advance.");
    if (!branch) throw new Error("This branch command must identify a defender branch.");
    requireBranchRevision(command, branch);
    if (record.sharedCosts?.weaponBattleWear.status === "committed" && record.currentDefenderId && record.currentDefenderId !== branch.defenderId) {
      throw new Error("Defender branches resolve sequentially in the persisted target order.");
    }
    const legacy = requiredLegacy(branch);
    if (record.sharedCosts?.weaponBattleWear.status !== "committed" && command.type === "combat.commitBattleWear") throw new Error("Shared Weapon Battle Wear must be committed before branch Armor Wear.");
    let legacyResult = await runLegacyTransition({ ...command, expectedRevision: legacy.revision } as any, legacy, message.uuid, env);
    if (!legacyResult.result.ok) {
      if (!legacyResult.record.error) return legacyResult.result;
      const failure = legacyResult.record.error;
      const failureReceipt: import("@witch-iron/contracts").CombatExchangeReceiptV4 = {
        commandId: command.commandId, commandHash, status: failure.compensationSucceeded ? "compensated" : "prepared",
        resultRevision: record.revision + 1, timestamp: now,
      };
      const failureEvent = eventFor(failure.compensationSucceeded ? "combat.branchCompensated" : "combat.branchNeedsRecovery", branch);
      const failedBranch = syncBranchFromLegacy(branch, legacyResult.record, failureReceipt, failureEvent);
      if (!failure.compensationSucceeded) failedBranch.status = "error";
      replaceBranch(record, failedBranch);
      record.events = [...(record.events ?? []), failureEvent];
      record.receipts = [...(record.receipts ?? []), failureReceipt];
      if (!failure.compensationSucceeded) {
        record.status = "needsRecovery";
        record.recovery = {
          code: failure.code, message: failure.message, failedCommandId: command.commandId,
          safeSnapshotIds: [record.workflowId, branch.defenderId],
          ...(Array.isArray(failure.recovery?.failedCompensations) ? { failedCompensations: failure.recovery.failedCompensations.map(String) } : {}),
        };
      }
      record.revision += 1; record.updatedAt = iso(now);
      await persistMessage(message, record);
      env.emit(failureEvent);
      return { ...legacyResult.result, data: snapshot({ ...failure, exchangeRevision: record.revision, defenderRevision: failedBranch.revision }) };
    }
    if (legacyResult.record.status === "readyToResolve") {
      legacyResult = await runLegacyTransition({ type: "combat.resolve", commandId: `${command.commandId}:resolve`, workflowMessageUuid: message.uuid, expectedRevision: legacyResult.record.revision } as any, legacyResult.record, message.uuid, env);
      if (!legacyResult.result.ok) return legacyResult.result;
    }
    replaceBranch(record, syncBranchFromLegacy(branch, legacyResult.record, receipt(), eventFor("combat.branchAdvanced", branch)));
    if (legacyResult.record.status === "resolved" && legacyResult.record.attack?.exchangeSharedCosts === "commit" && record.sharedCosts) {
      const resources = record.sharedCosts.resources;
      record.sharedCosts = {
        ...record.sharedCosts,
        revision: record.sharedCosts.revision + 1,
        resources: {
          ...resources,
          ...(resources.singleUse ? { singleUse: { ...resources.singleUse, deleted: true } } : {}),
          receiptIds: [...resources.receiptIds, `shared-applied:${command.commandId}`],
        },
      };
    }
  }

  if (responseBarrierSatisfied(record.defenders!) && record.status === "awaitingResponses") {
    record.status = "awaitingBranchCover";
    record.sharedCosts = await commitSharedResourceSnapshot(record, message, env, command.commandId, commandHash);
  }
  const active = record.defenders!.filter((entry) => !terminalBranchStatus(entry.status));
  if (!active.length) {
    record.status = "resolved";
    if (record.sharedCosts?.weaponBattleWear.status === "pending") {
      record.sharedCosts = { ...record.sharedCosts, revision: record.sharedCosts.revision + 1,
        weaponBattleWear: { ...record.sharedCosts.weaponBattleWear, status: "notRequired", amount: 0, damageBonus: 0 } };
    }
  }
  else if (record.status !== "awaitingResponses") {
    record.currentDefenderId = active[0]!.defenderId;
    record.status = active.some((entry) => entry.status === "awaitingCoverReview") ? "awaitingBranchCover"
      : record.sharedCosts?.weaponBattleWear.status !== "committed" ? "awaitingSharedWeaponWear" : "active";
  }
  const exchangeEvent: WitchIronEvent = {
    id: env.createId(), type: "combat.exchangeAdvanced", timestamp: now, contractVersion: WITCH_IRON_API_VERSION,
    workflowId: record.workflowId, workflowMessageUuid: message.uuid, revision: record.revision + 1,
    actingUserId: env.user().id, payload: { commandType: command.type, ...(branch ? { defenderId: branch.defenderId } : {}) },
  };
  record.events = [...(record.events ?? []), exchangeEvent];
  record.receipts = [...(record.receipts ?? []), receipt()];
  record.revision += 1; record.updatedAt = iso(now);
  await persistMessage(message, record);
  env.emit(exchangeEvent);
  return { ok: true, commandType: command.type, data: snapshot(record), events: [] };
}

async function runLegacyTransition(
  command: Exclude<CombatCommand, { type: "combat.start" }>, legacy: CombatWorkflowRecord,
  workflowMessageUuid: string, env: CombatWorkflowEnvironment,
): Promise<{ result: CommandResult; record: CombatWorkflowRecord }> {
  let stored = structuredClone(legacy);
  const temp: CombatMessageDocument = {
    documentName: "ChatMessage", uuid: workflowMessageUuid, flags: { witchIron: { combatWorkflow: stored } },
    async update(changes) {
      const transport = changes["flags.witchIron.combatWorkflow"] as any;
      const next = foundry.data.operators?.ForcedReplacement?.get?.(transport) ?? transport;
      if (next && typeof next === "object") stored = structuredClone(next as CombatWorkflowRecord);
      this.flags.witchIron!.combatWorkflow = stored;
      return this;
    },
  };
  const result = await transition(command, { ...env, resolveMessage: async (uuid) => uuid === workflowMessageUuid ? temp : env.resolveMessage(uuid) });
  return { result, record: stored };
}

function forceAreaLegacyState(legacy: CombatWorkflowRecord, branch: import("@witch-iron/contracts").CombatDefenderBranchV4): CombatWorkflowRecord {
  const next = structuredClone(legacy);
  const signed = branch.quarrel?.signedNetHits ?? 0;
  next.actingAttacker = "initiator"; next.actingDefender = "opposition"; next.availableHits = Math.max(0, signed);
  next.attack = { ...next.attack!, areaDamageReduction: Math.max(0, -signed), exchangeSharedCosts: "skip" };
  next.location = { initial: "torso", path: ["torso"], final: "torso", hitsSpent: 0, hitsRemaining: Math.max(0, signed) };
  next.status = signed === 0 ? "awaitingCost" : "awaitingCoverReview";
  delete next.avoidance;
  return next;
}

function syncBranchFromLegacy(
  branch: import("@witch-iron/contracts").CombatDefenderBranchV4, legacy: CombatWorkflowRecord,
  receipt: import("@witch-iron/contracts").CombatExchangeReceiptV4, event: WitchIronEvent,
): import("@witch-iron/contracts").CombatDefenderBranchV4 {
  // A schema-4 compatibility snapshot can contain the one-branch projection
  // created when it crossed the legacy transition boundary. The legacy
  // transition advances the authoritative top-level fields; that nested
  // projection is intentionally not authoritative and can therefore be stale.
  // Rebuild the projection from the advanced top-level state every time.
  const advanced = structuredClone(legacy);
  delete advanced.defenders;
  delete advanced.targetOrder;
  delete advanced.currentDefenderId;
  const normalized = normalizeHistoricalExchange(advanced).defenders![0]!;
  return { ...normalized, defenderId: branch.defenderId, revision: branch.revision + 1, participant: branch.participant,
    responseState: branch.responseState, legacyWorkflow: structuredClone(legacy), events: [...branch.events, event], receipts: [...branch.receipts, receipt] };
}
function replaceBranch(record: CombatWorkflowRecord, branch: import("@witch-iron/contracts").CombatDefenderBranchV4): void {
  record.defenders = record.defenders!.map((entry) => entry.defenderId === branch.defenderId ? branch : entry);
}
function requiredLegacy(branch: import("@witch-iron/contracts").CombatDefenderBranchV4): CombatWorkflowRecord {
  if (!branch.legacyWorkflow) throw new Error("This defender branch has no recoverable workflow state.");
  return structuredClone(branch.legacyWorkflow);
}
function requireBranchRevision(command: { expectedDefenderRevision?: number }, branch: import("@witch-iron/contracts").CombatDefenderBranchV4): void {
  if (command.expectedDefenderRevision !== branch.revision) throw new Error(`Stale defender branch revision: expected ${command.expectedDefenderRevision}; current ${branch.revision}.`);
}
async function authorizeBranch(branch: import("@witch-iron/contracts").CombatDefenderBranchV4, env: CombatWorkflowEnvironment, action: string): Promise<void> {
  authorizeActor(await requiredActor(env, branch.participant.actorUuid), env.user(), action);
}
function terminalBranchStatus(status: import("@witch-iron/contracts").CombatDefenderStatusV4): boolean { return ["resolved", "blockedByCover", "cancelled", "error"].includes(status); }

async function commitSharedResourceSnapshot(
  record: CombatWorkflowRecord, message: CombatMessageDocument, env: CombatWorkflowEnvironment, commandId: string, commandHash: string,
): Promise<import("@witch-iron/contracts").CombatSharedCostStateV4> {
  const current = record.sharedCosts ?? initialSharedCosts(record.initiator.weaponItemUuid);
  if (current.resources.status === "committed") return current;
  const actor = await requiredActor(env, record.initiator.actorUuid);
  const weapon = record.initiator.weaponItemId ? embedded(actor, record.initiator.weaponItemId, "weapon") : undefined;
  const use = weapon?.system.weaponUse;
  const qualities = weapon ? resolveWeaponQualities(weapon.system.traitIds ?? []) : undefined;
  const before = Number(use?.loadedShots ?? 0);
  const consumesAmmunition = Number(use?.shotCapacity ?? 0) > 0;
  if (consumesAmmunition && before < 1) throw new Error(`${weapon!.name} is not loaded.`);
  const preparedReceipt: import("@witch-iron/contracts").CombatExchangeReceiptV4 = {
    commandId, commandHash, status: "prepared", resultRevision: record.revision + 1, timestamp: env.now(),
  };
  record.status = "awaitingAttackResources";
  record.receipts = [...(record.receipts ?? []).filter((entry) => entry.commandId !== commandId), preparedReceipt];
  await persistMessage(message, record);
  const itemSource = weapon ? { _id: weapon.id, name: weapon.name, type: weapon.type, system: structuredClone(weapon.system) } : undefined;
  let ammunitionChanged = false;
  let singleUseDeleted = false;
  try {
    if (consumesAmmunition && weapon) {
      await weapon.update({ "system.weaponUse.loadedShots": before - 1 });
      ammunitionChanged = true;
    }
    if (qualities?.singleUse && weapon) {
      if (!actor.deleteEmbeddedDocuments) throw new Error("Actor does not support Single Use Item deletion.");
      await actor.deleteEmbeddedDocuments("Item", [weapon.id]);
      singleUseDeleted = true;
    }
    const committed: import("@witch-iron/contracts").CombatSharedCostStateV4 = {
      ...current,
      revision: current.revision + 1,
      resources: {
        status: "committed",
        ...(consumesAmmunition && weapon ? { ammunition: { weaponItemUuid: weapon.uuid, before, after: before - 1 } } : {}),
        ...(qualities?.singleUse && weapon ? { singleUse: { weaponItemUuid: weapon.uuid, deleted: true } } : {}),
        checkCostReceiptIds: [...(record.checkResolutionIds?.initiator ? [record.checkResolutionIds.initiator] : [])],
        receiptIds: [...current.resources.receiptIds, `shared:${commandId}`],
      },
    };
    record.receipts = [...(record.receipts ?? []).filter((entry) => entry.commandId !== commandId), { ...preparedReceipt, status: "completed" }];
    record.sharedCosts = committed;
    await persistMessage(message, record);
    return committed;
  } catch (error) {
    const failures: string[] = [];
    if (singleUseDeleted && itemSource) try { await actor.createEmbeddedDocuments("Item", [itemSource], { keepId: true }); } catch (value) { failures.push(messageFor(value)); }
    if (ammunitionChanged && weapon && !singleUseDeleted) try { await weapon.update({ "system.weaponUse.loadedShots": before }); } catch (value) { failures.push(messageFor(value)); }
    const compensated = failures.length === 0;
    record.status = compensated ? "awaitingAttackResources" : "needsRecovery";
    if (!compensated) record.recovery = { code: "COMBAT_SHARED_COST_FAILED", message: messageFor(error), failedCommandId: commandId,
      safeSnapshotIds: [record.workflowId, record.initiator.weaponItemUuid ?? record.initiator.actorUuid], failedCompensations: failures };
    record.receipts = [...(record.receipts ?? []).filter((entry) => entry.commandId !== commandId), { ...preparedReceipt, status: "compensated" }];
    record.sharedCosts = { ...current, revision: current.revision + 1, resources: { ...current.resources, status: "compensated", receiptIds: [...current.resources.receiptIds, `shared:${commandId}:compensated`] } };
    await persistMessage(message, record);
    throw error;
  }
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
  const mobDefender = isMobRole(record, defenderRole);
  const attackerParticipant = participantFor(record, attackerRole);
  const finalLocation = record.location?.final;
  if (!mobDefender && (!finalLocation || !record.location?.path)) throw new Error("Combat location data is incomplete.");
  const liveWeapon = attackerParticipant.weaponItemId ? attacker.items.get(attackerParticipant.weaponItemId) : undefined;
  // A Single Use Area weapon is consumed once at the shared-cost barrier. Its
  // immutable exchange snapshot remains authoritative for later branches, so
  // do not ask the live profile builder to select an Item that was correctly
  // removed from the Actor.
  const attackerProfile = buildActorCombatProfile(attacker, liveWeapon?.type === "weapon" ? attackerParticipant.weaponItemId : undefined);
  const defenderProfile = buildActorCombatProfile(defender);
  const weapon = liveWeapon?.type === "weapon" ? liveWeapon : record.attack?.weaponSnapshot
    ? ({ documentName: "Item", id: record.attack.weaponSnapshot.itemId, uuid: record.attack.weaponSnapshot.itemUuid,
      name: record.attack.weaponSnapshot.name, type: "weapon", parent: attacker,
      system: structuredClone(record.attack.weaponSnapshot.system), async update() { throw new Error("A consumed Weapon snapshot is read-only."); } } as unknown as FoundryItemDocument)
    : undefined;
  if (attackerParticipant.weaponItemId && !weapon) throw new Error("The attacking Weapon is unavailable and no exchange snapshot exists.");
  if (weapon) requireEquipped(weapon);
  const weaponWear = record.battleWear?.attacker?.weaponWear ?? 0;
  const allocations = record.battleWear?.defender?.armorWearAllocations ?? [];
  if (mobDefender) assertMobDefenderProtection(defender, allocations);
  else validateArmorAllocations(defender, finalLocation!, allocations);
  if (weapon) {
    requireConfiguredWeapon(weapon);
    if (weaponWear > 0 && !resolveWeaponQualities(weapon.system.traitIds ?? []).battleWearAllowed) throw new Error(`${weapon.name} cannot be damaged for Battle Wear.`);
    const remaining = Number(weapon.system.baseDamage) - Number(weapon.system.wear);
    if (weaponWear > remaining) throw new Error("Weapon Battle Wear exceeds remaining durability.");
  } else if (weaponWear !== 0) throw new Error("Unarmed attacks cannot spend Weapon Battle Wear.");
  const priorReceipt = record.resolutionReceipt?.commandId === command.commandId ? record.resolutionReceipt : undefined;
  const rolls = priorReceipt?.armorWearRolls ?? command.armorWearRolls ?? allocations.flatMap((allocation) =>
    Array.from({ length: allocation.amount }, () => Math.floor(env.random() * 6) + 1));
  const totalArmorWear = allocations.reduce((sum, value) => sum + value.amount, 0);
  if (rolls.length !== totalArmorWear) throw new Error("Armor roll count must equal committed Armor Battle Wear.");
  for (const roll of rolls) if (!Number.isInteger(roll) || roll < 1 || roll > 6) throw new Error("Armor Battle Wear rolls must be integers from 1 through 6.");
  const weaponEffectiveDamage = record.attack?.damageSnapshot?.weaponEffectiveDamage ?? (weapon
    ? attackerProfile.selectedWeapon?.effectiveDamage ?? 0
    : attackerProfile.legacyWeaponDamageFallback);
  const attackerQualities = weapon ? resolveWeaponQualities(weapon.system.traitIds ?? []) : resolveWeaponQualities([]);
  const weaponQualityDamage = weapon?.system.mechanicalValueMode === "canonicalListed" ? 0 : attackerQualities.damageBonus;
  const actorBaseSoak = mobDefender ? generalMonsterSoak(defender) : defenderProfile.baseSoakByLocation[finalLocation!];
  const baseArmorEffectiveSoak = mobDefender ? 0 : defenderProfile.armorValueByLocation[finalLocation!];
  const defenderParticipant = participantFor(record, defenderRole);
  const defendingWeapon = defenderRole === "opposition" && defenderParticipant.weaponItemId
    ? embedded(defender, defenderParticipant.weaponItemId, "weapon") : undefined;
  const shieldEvaluationResult = defenderRole === "opposition" && record.response?.maneuvers?.includes("melee") && defendingWeapon
    ? shieldEvaluation(defender, defendingWeapon, record, "combatProtection", env) : undefined;
  const shieldArmor = shieldEvaluationResult?.protectionAv ?? 0;
  if (shieldEvaluationResult) record.protectionEvaluationId = shieldEvaluationResult.evaluationId;
  const armorTraits = mobDefender ? { fluted: 0, scaled: 0 } : armorQualityProtection(defender, finalLocation!);
  const effectiveRend = Math.max(0, attackerQualities.rend - armorTraits.fluted);
  const scaledSoak = record.attack?.mode === "ranged" ? armorTraits.scaled : 0;
  const armorEffectiveSoak = Math.max(0, baseArmorEffectiveSoak - effectiveRend) * (attackerQualities.superficial ? 2 : 1) + shieldArmor + scaledSoak;
  const damage = resolveCombatDamage({
    attackerDamage: Math.max(0, (record.attack?.damageSnapshot?.actorBaseDamage ?? attackerProfile.baseDamage) + weaponEffectiveDamage + weaponQualityDamage - (record.attack?.areaDamageReduction ?? 0)),
    defenderSoak: actorBaseSoak + armorEffectiveSoak,
    netHits: record.availableHits ?? 0,
    initialLocation: mobDefender ? "torso" : record.location!.initial!,
    locationPath: mobDefender ? [] : record.location!.path!.slice(1),
    weaponWearSpent: weaponWear,
    armorWearSpent: totalArmorWear,
    armorRolls: rolls,
  }, env.random);
  const forcedInjuryRoll = !mobDefender && attackerRole === "initiator" ? record.attack?.calledShot?.specificLocationRoll : undefined;
  const specificLocationRoll = !mobDefender && damage.finalDamage > 0 ? forcedInjuryRoll ?? priorReceipt?.specificLocationRoll ?? command.injuryRollRequest?.specificLocationRoll ?? Math.floor(env.random() * 10) + 1 : undefined;
  const quantityRolls = !mobDefender && damage.finalDamage > 0 && specificLocationRoll !== undefined
    ? priorReceipt?.quantityRolls ?? canonicalInjuryEntry(finalLocation!, specificLocationRoll, damage.finalDamage).effects.filter((effect) => effect.type === "quantityLoss").map((effect) => Math.floor(env.random() * (effect.formula === "1d4" ? 4 : 10)) + 1)
    : [];
  const baseInjury = !mobDefender && damage.finalDamage > 0 && specificLocationRoll !== undefined
    ? resolveInjury(finalLocation!, damage.finalDamage, { specificLocationRoll, quantityRolls }, env.random)
    : undefined;
  const injury = baseInjury ? applyWeaponQualityConditions(baseInjury, attackerQualities, finalLocation!) : undefined;
  const alchemyHitEffects = weapon ? alchemyWeaponHitEffects(attacker, weapon.uuid, record.attack?.mode ?? "melee") : [];
  const attackConditions = [
    ...weaponAttackConditions(attackerQualities),
    ...alchemyHitEffects.filter((entry) => entry.rating > 0).map((entry) => ({
      id: entry.conditionId as RatedCondition["id"], rating: entry.rating, source: `alchemy:${entry.receiptId}`,
    })),
  ];
  const consumedAlchemyEffectIds = new Set(alchemyHitEffects.filter((entry) => entry.consumeOnHit).map((entry) => entry.receiptId));
  const exhaustConditions: RatedCondition[] = attackerQualities.exhaust > 0 && !record.attack?.maneuvers?.includes("charge")
    ? [{ id: "fatigue", rating: attackerQualities.exhaust, ...(weapon ? { source: weapon.uuid } : {}) }]
    : [];
  const mobStateBefore = mobDefender ? normalizeMobState(defender.system.mob, defender.uuid) : undefined;
  const mobAreaRadiusFeet = mobDefender && attackerQualities.area > 0 ? attackerQualities.area * 5 : undefined;
  const mobPreview = mobDefender && mobStateBefore ? resolveMobDamage({
    bodies: mobStateBefore.bodies,
    netDamage: damage.finalDamage,
    ...(mobAreaRadiusFeet === undefined ? {} : { areaRadiusFeet: mobAreaRadiusFeet }),
  }) : undefined;
  const mobAreaRolls = priorReceipt?.mobAreaRolls ?? (mobPreview?.baseCasualties && mobPreview.areaDiceCount
    ? Array.from({ length: mobPreview.areaDiceCount }, () => Math.floor(env.random() * 6) + 1)
    : []);
  if (!priorReceipt) {
    record.resolutionReceipt = { commandId: command.commandId, armorWearRolls: [...rolls],
      ...(specificLocationRoll === undefined ? {} : { specificLocationRoll }), quantityRolls: [...quantityRolls],
      ...(mobDefender ? { mobAreaRolls: [...mobAreaRolls] } : {}) };
    await persistMessage(message, record);
  }
  const armorItems = allocations.map((allocation) => embedded(defender, allocation.armorItemId, "armor"));
  const effectStateBefore = readActorEffectState(defender);
  const attackerEffectStateBefore = readActorEffectState(attacker);
  const snapshots = {
    weaponWear: weapon ? Number(weapon.system.wear) : undefined,
    weaponUse: weapon?.system.weaponUse ? structuredClone(weapon.system.weaponUse) : undefined,
    singleUseSource: weapon && attackerQualities.singleUse ? { _id: weapon.id, name: weapon.name, type: weapon.type, system: structuredClone(weapon.system) } : undefined,
    singleUseDeleted: false,
    armorWear: armorItems.map((item) => ({ item, wear: Number(item.system.wearByLocation[finalLocation!]) })),
    conditions: structuredClone(defender.system.conditions ?? []),
    effects: structuredClone(defender.system.effects),
    attackerConditions: structuredClone(attacker.system.conditions ?? []),
    attackerEffects: structuredClone(attacker.system.effects),
    attackerAlchemyEffects: structuredClone((attacker.system as any).alchemyEffects ?? []),
    injuryItemId: undefined as string | undefined,
    injuryItemUuid: undefined as string | undefined,
    mob: mobStateBefore ? structuredClone(mobStateBefore) : undefined,
  };
  try {
    if (weapon && record.attack?.exchangeSharedCosts !== "skip") await weapon.update({ "system.wear": applyWeaponWear(weapon.system as WeaponData, weaponWear).wear });
    for (let index = 0; index < allocations.length; index += 1) {
      const allocation = allocations[index]!;
      const item = armorItems[index]!;
      const result = applyArmorWear(item.system as ArmorData, finalLocation!, allocation.amount);
      await item.update({ [`system.wearByLocation.${finalLocation}`]: result.wearByLocation[finalLocation!] });
    }
    const mobDamage = mobDefender && mobStateBefore ? await commitMobDamage(defender, {
      commandId: command.commandId,
      expectedRevision: mobStateBefore.revision,
      finalDamage: damage.finalDamage,
      ...(mobAreaRadiusFeet === undefined ? {} : { areaRadiusFeet: mobAreaRadiusFeet }),
      areaRolls: mobAreaRolls,
      sourceWorkflowId: record.workflowId,
      workflowRevision: record.revision,
    }, env) : undefined;
    let created: FoundryItemDocument | undefined;
    let createdInjuryData: InjuryData | undefined;
    if (injury) {
      createdInjuryData = injuryData(injury);
      [created] = await defender.createEmbeddedDocuments("Item", [{ name: injury.name, type: "injury", system: createdInjuryData }]);
      if (!created) throw new Error("Foundry did not create the resolved Injury Item.");
      snapshots.injuryItemId = created.id;
      snapshots.injuryItemUuid = created.uuid;
    }
    if (injury || attackConditions.length) {
      assertEffectRevision(readActorEffectState(defender), effectStateBefore.revision);
      const defenderState = structuredClone(effectStateBefore);
      defenderState.manualContributions.push(...attackConditions.map((condition, index) =>
        manualConditionContribution(`combat:${record.workflowId}:${command.commandId}:defender:${index}`, condition, "manual", env.now(),
          { kind: "gmManual", label: `${weapon?.name ?? "Attack"} quality` }, env.user().id)));
      const reconciled = reconcileActorEffectState(defender, defenderState, true, {
        ...(created && createdInjuryData ? { additionalContributions: contributionsFromInjury(created.uuid, createdInjuryData) } : {}),
      });
      await persistReconciledEffectState(defender, reconciled);
    }
    if (exhaustConditions.length) {
      assertEffectRevision(readActorEffectState(attacker), attackerEffectStateBefore.revision);
      const attackerState = structuredClone(attackerEffectStateBefore);
      attackerState.manualContributions.push(...exhaustConditions.map((condition, index) =>
        manualConditionContribution(`combat:${record.workflowId}:${command.commandId}:attacker:${index}`, condition, "manual", env.now(),
          { kind: "gmManual", label: `${weapon?.name ?? "Attack"} Exhaust` }, env.user().id)));
      await persistReconciledEffectState(attacker, reconcileActorEffectState(attacker, attackerState, true));
    }
    if (consumedAlchemyEffectIds.size) {
      const ledger = Array.isArray((attacker.system as any).alchemyEffects) ? structuredClone((attacker.system as any).alchemyEffects) : [];
      await attacker.update({ "system.alchemyEffects": ledger.map((entry: any) => consumedAlchemyEffectIds.has(String(entry.receiptId))
        ? { ...entry, active: false, consumedByCombatWorkflowId: record.workflowId, consumedAt: env.now() }
        : entry) });
    }
    const committedWeaponUse = weapon?.system.weaponUse;
    if (weapon && record.attack?.exchangeSharedCosts !== "skip" && committedWeaponUse?.shotCapacity > 0) {
      if (Number(committedWeaponUse.loadedShots) < 1) throw new Error(`${weapon.name} is not loaded.`);
      await weapon.update({ "system.weaponUse.loadedShots": Number(committedWeaponUse.loadedShots) - 1 });
    }
    if (weapon && record.attack?.exchangeSharedCosts !== "skip" && attackerQualities.singleUse) {
      if (!attacker.deleteEmbeddedDocuments) throw new Error("Actor does not support Single Use Item deletion.");
      await attacker.deleteEmbeddedDocuments("Item", [weapon.id]);
      snapshots.singleUseDeleted = true;
    }
    const armorRemainingDurability = allocations.map((allocation, index) => {
      const item = armorItems[index]!;
      const before = snapshots.armorWear[index]!.wear;
      return { armorItemId: allocation.armorItemId, armorItemName: item.name, remaining: Math.max(0, Number(item.system.armorValue) - before - allocation.amount) };
    });
    const resolution: CombatResolutionRecord = {
      resolvedAt: iso(env.now()), resolvedByUserId: env.user().id,
      actingAttacker: attackerRole, actingDefender: defenderRole,
      attackerActorUuid: attacker.uuid, defenderActorUuid: defender.uuid,
      ...(!mobDefender ? { initialLocation: record.location!.initial!, locationPath: [...record.location!.path!], finalLocation: finalLocation! } : {}),
      hitsSpent: record.location?.hitsSpent ?? 0, hitsRemaining: damage.remainingHits,
      actorBaseDamage: record.attack?.damageSnapshot?.actorBaseDamage ?? attackerProfile.baseDamage, weaponEffectiveDamage, weaponQualityDamage, weaponRend: attackerQualities.rend, weaponShieldArmor: shieldArmor, weaponWearSpent: weaponWear,
      attackerDamage: Math.max(0, (record.attack?.damageSnapshot?.actorBaseDamage ?? attackerProfile.baseDamage) + weaponEffectiveDamage + weaponQualityDamage - (record.attack?.areaDamageReduction ?? 0)) + weaponWear,
      actorBaseSoak, armorEffectiveSoak,
      armorAtFinalLocation: mobDefender ? [] : defenderProfile.armor
        .filter((item) => item.equipped && item.coveredLocations.includes(finalLocation!))
        .map((item) => ({ armorItemId: item.itemId, armorName: item.name, effectiveArmor: item.effectiveArmorByLocation[finalLocation!] })),
      armorWearAllocations: allocations.map((value) => ({ ...value })), armorWearRolls: [...rolls],
      armorWearSoak: damage.armorWearSoak,
      defenderSoak: actorBaseSoak + armorEffectiveSoak + damage.armorWearSoak,
      rawDamage: Math.max(0, (record.attack?.damageSnapshot?.actorBaseDamage ?? attackerProfile.baseDamage) + weaponEffectiveDamage + weaponQualityDamage - (record.attack?.areaDamageReduction ?? 0)) + weaponWear + damage.remainingHits - actorBaseSoak - armorEffectiveSoak - damage.armorWearSoak,
      finalDamage: damage.finalDamage, severity: damage.severity,
      ...(mobDamage ? { mobDamage } : {}),
      ...(injury ? { injury, injuryItemUuid: snapshots.injuryItemUuid! } : {}),
      appliedConditions: [...(injury ? injury.appliedConditions.map((value) => ({ ...value })) : []), ...attackConditions.map((value) => ({ ...value }))],
      ...(attackerQualities.pendingInstructions.length ? { pendingInstructions: [...attackerQualities.pendingInstructions] } : {}),
      ...(weapon ? { weaponRemainingDurability: Math.max(0, Number(weapon.system.baseDamage) - Number(snapshots.weaponWear) - weaponWear) } : {}),
      armorRemainingDurability,
    };
    record.resolution = resolution; record.status = "resolved"; delete record.error; bump(record, env);
    const addedResolutions: ResolutionRecordV1[] = [];
    for (const role of ["initiator", "opposition"] as const) {
      if (role === "opposition" && !record.oppositionCheck) continue;
      if (record.checkResolutionIds?.[role]) continue;
      const checkResolution = combatCheckResolution(
        record, role, `${command.commandId}:${role}:legacy-check`, command.type,
        message.uuid, true, env,
      );
      record.checkResolutionIds = { ...(record.checkResolutionIds ?? {}), [role]: checkResolution.resolutionId };
      record.resolutionRecords = [...(record.resolutionRecords ?? []), checkResolution];
      addedResolutions.push(checkResolution);
    }
    const terminalResolution = terminalCombatResolution(record, command.commandId, command.type, message.uuid, env);
    record.resolutionRecords = [...(record.resolutionRecords ?? []), terminalResolution];
    addedResolutions.push(terminalResolution);
    await persistMessage(message, record);
    await env.indexResolutions?.(addedResolutions, message.uuid).catch(() => undefined);
    const createdEvent = workflowEvent(env, "combat.resolved", record, message.uuid, { ...resolution, initiatorCheck: record.initiatorCheck, oppositionCheck: record.oppositionCheck, quarrel: record.quarrel });
    return success(command.type, snapshot(resolution), createdEvent);
  } catch (error) {
    const failures: string[] = [];
    if (snapshots.injuryItemId) try { await defender.deleteEmbeddedDocuments?.("Item", [snapshots.injuryItemId], { witchIronEffectCommand: true }); } catch (value) { failures.push(messageFor(value)); }
    try { await defender.update({ "system.conditions": snapshots.conditions, "system.effects": snapshots.effects }); } catch (value) { failures.push(messageFor(value)); }
    if (attacker.uuid !== defender.uuid) try { await attacker.update({ "system.conditions": snapshots.attackerConditions, "system.effects": snapshots.attackerEffects }); } catch (value) { failures.push(messageFor(value)); }
    try { await attacker.update({ "system.alchemyEffects": snapshots.attackerAlchemyEffects }); } catch (value) { failures.push(messageFor(value)); }
    for (const snapshotValue of [...snapshots.armorWear].reverse()) try {
      await snapshotValue.item.update({ [`system.wearByLocation.${finalLocation}`]: snapshotValue.wear });
    } catch (value) { failures.push(messageFor(value)); }
    if (mobDefender && snapshots.mob) try {
      await defender.update({ "system.mob": snapshots.mob });
      defender.system.mob = structuredClone(snapshots.mob);
    } catch (value) { failures.push(messageFor(value)); }
    if (weapon && snapshots.weaponWear !== undefined && !snapshots.singleUseDeleted) try { await weapon.update({ "system.wear": snapshots.weaponWear }); } catch (value) { failures.push(messageFor(value)); }
    if (weapon && snapshots.weaponUse && !snapshots.singleUseDeleted) try { await weapon.update({ "system.weaponUse": snapshots.weaponUse }); } catch (value) { failures.push(messageFor(value)); }
    if (snapshots.singleUseDeleted && snapshots.singleUseSource) try {
      await attacker.createEmbeddedDocuments("Item", [snapshots.singleUseSource], { keepId: true });
    } catch (value) { failures.push(messageFor(value)); }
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

export async function legalCombatPreviewsForRecord(
  record: CombatWorkflowRecord,
  env: Pick<CombatWorkflowEnvironment, "resolveActor" | "createId">,
): Promise<readonly CombatProposalAlternative[]> {
  if (record.status === "awaitingCoverAndInitialLocation" || record.status === "awaitingLocation") {
    const cover = record.cover?.locations ?? emptyCoverLocations();
    const options = await authoritativeLocationOptions(record, cover, env);
    return freezeDeep(options.map((option) => alternative(option.optionId, `${labelLocation(option.location)} projects ${option.preview.finalDamage} Damage.`, option.preview)));
  }
  if (record.status === "awaitingCoverReview") {
    const final = record.location?.final;
    if (!final) throw new Error("The forced Hit Location is missing.");
    const preview = await authoritativeDamagePreview(record, final, env);
    return freezeDeep([alternative(`location:${final}`, `${labelLocation(final)} is the forced location and projects ${preview.finalDamage} Damage.`, preview)]);
  }
  if (record.status === "awaitingBattleWear") {
    const role = isMobRole(record, record.actingDefender) ? record.actingAttacker! : record.actingDefender!;
    const actorUuid = participantFor(record, role).actorUuid;
    const actor = await requiredActor(env, actorUuid);
    const options = await authoritativeBattleWearOptions(record, actor, env, role === record.actingAttacker ? "attacker" : "defender");
    return freezeDeep(options.map((option) => alternative(option.optionId, `${option.preview.wearSpent} Wear projects ${option.preview.finalDamage} Damage.`, option.preview)));
  }
  return Object.freeze([]);
}

async function createInstinctProposal(
  record: CombatWorkflowRecord,
  actor: FoundryActorDocument,
  decisionType: Extract<WitchIronCommand, { type: "combat.instinct.propose" }>["decisionType"],
  env: CombatWorkflowEnvironment,
): Promise<CombatInstinctProposal> {
  const profile = normalizeCombatInstinctProfile(actor.system.combatInstincts);
  if (profile.executionMode === "askGM") throw new Error("This Actor's Combat Instincts are set to Ask GM.");
  const base = {
    proposalId: env.createId(), actorUuid: actor.uuid, workflowId: record.workflowId,
    evaluatedRevision: record.revision, createdRevision: record.revision + 1,
    policySchemaVersion: profile.schemaVersion, createdAt: iso(env.now()), createdByUserId: env.user().id, valid: true,
  };
  if (decisionType === "coverAndInitialLocation" || decisionType === "locationChoice") {
    const expected = decisionType === "coverAndInitialLocation" ? "awaitingCoverAndInitialLocation" : "awaitingLocation";
    requireStatus(record, expected);
    requireProposalActor(record, actor.uuid, record.actingDefender);
    if (profile.locationPolicy === "manual") throw new Error("This Actor's location policy requires manual choice.");
    const locations = decisionType === "locationChoice" ? record.cover?.locations ?? emptyCoverLocations() : proposedCover(profile);
    const options = await authoritativeLocationOptions(record, locations, env);
    const randomIndex = needsRandom(profile.locationPolicy, profile.locationTieBreakers)
      ? authoritativeRandomIndex(options, profile.locationPolicy, profile.locationTieBreakers, env.random())
      : undefined;
    const ranked = rankLocationOptions(options, profile.locationPolicy, profile.locationTieBreakers, randomIndex);
    const selected = ranked[0]!;
    const rankedAlternatives = ranked.map((option) => alternative(option.optionId, locationReason(profile.locationPolicy, option), option.preview));
    const randomReceipt = randomIndex === undefined ? undefined : { receiptId: env.createId(), selectedIndex: randomIndex, optionIds: options.map((option) => option.optionId) };
    if (decisionType === "coverAndInitialLocation") return freezeDeep({ ...base, decisionType, selectedOptionId: selected.optionId, rankedAlternatives,
      payload: { locations, ...(profile.coverPolicy.sourceLabel ? { sourceLabel: profile.coverPolicy.sourceLabel } : {}), initialLocation: selected.location }, ...(randomReceipt ? { randomReceipt } : {}) });
    return freezeDeep({ ...base, decisionType, selectedOptionId: selected.optionId, rankedAlternatives,
      payload: { initialLocation: selected.location }, ...(randomReceipt ? { randomReceipt } : {}) });
  }
  if (decisionType === "calledShotCoverReview") {
    requireStatus(record, "awaitingCoverReview");
    requireProposalActor(record, actor.uuid, record.actingDefender);
    const locations = proposedCover(profile);
    const final = record.location?.final;
    if (!final) throw new Error("The forced Hit Location is missing.");
    const preview = await authoritativeDamagePreview(record, final, env);
    const optionId = `cover-review:${record.workflowId}:${record.revision}`;
    return freezeDeep({ ...base, decisionType, selectedOptionId: optionId,
      rankedAlternatives: [alternative(optionId, locations[final] ? "Configured Cover blocks the forced location." : "The forced location is uncovered.", preview)],
      payload: { locations, ...(profile.coverPolicy.sourceLabel ? { sourceLabel: profile.coverPolicy.sourceLabel } : {}) } });
  }
  requireStatus(record, "awaitingBattleWear");
  const role = participantFor(record, record.actingAttacker!).actorUuid === actor.uuid ? "attacker"
    : participantFor(record, record.actingDefender!).actorUuid === actor.uuid ? "defender" : undefined;
  if (!role) throw new Error("The Actor cannot commit Battle Wear in this workflow.");
  const options = await authoritativeBattleWearOptions(record, actor, env, role);
  const goal = role === "attacker" ? profile.battleWearPolicy.offensiveGoal : profile.battleWearPolicy.defensiveGoal;
  const maximum = role === "attacker" ? profile.battleWearPolicy.maximumWeaponWear : profile.battleWearPolicy.maximumArmorWear;
  const ranked = rankBattleWearOptions(options, goal, maximum, profile.battleWearPolicy.neverBreakEquipment, profile.battleWearPolicy.allowZeroDamagePrevention);
  if (ranked.length === 0) throw new Error("This Actor's Battle Wear policy requires manual choice.");
  const selected = ranked[0]!;
  const allocations = allocationsForOption(selected.optionId, selected.preview.previewId, record, actor, role);
  return freezeDeep({ ...base, decisionType, selectedOptionId: selected.optionId,
    rankedAlternatives: ranked.map((option) => alternative(option.optionId, `${option.preview.wearSpent} Wear projects ${option.preview.finalDamage} Damage.`, option.preview)),
    payload: { role, allocations } });
}

async function applyApprovedProposal(record: CombatWorkflowRecord, proposal: CombatInstinctProposal, commandId: string, env: CombatWorkflowEnvironment): Promise<void> {
  if (proposal.decisionType === "coverAndInitialLocation" || proposal.decisionType === "calledShotCoverReview") {
    const expected = proposal.decisionType === "coverAndInitialLocation" ? "awaitingCoverAndInitialLocation" : "awaitingCoverReview";
    requireStatus(record, expected);
    requireProposalActor(record, proposal.actorUuid, record.actingDefender);
    const locations = normalizeCoverLocations(proposal.payload.locations);
    const defender = participantFor(record, record.actingDefender!);
    const cover = coverSnapshot(commandId, record, defender.actorUuid, locations, proposal.payload.sourceLabel, env);
    record.cover = cover;
    record.coverReceipt = { commandId, resultRevision: record.revision + 1, snapshotId: cover.snapshotId };
    if (proposal.decisionType === "coverAndInitialLocation") {
      const initial = requireLocation(proposal.payload.initialLocation);
      record.location = { initial };
      record.status = "awaitingAdjustment";
    } else {
      const final = record.location?.final;
      if (!final) throw new Error("The forced Hit Location is missing.");
      if (coverBlocksInjury(locations, final)) blockByCover(record, commandId, final, [final], env);
      else { record.status = "awaitingBattleWear"; record.battleWear = {}; }
    }
    return;
  }
  if (proposal.decisionType === "locationChoice") {
    requireStatus(record, "awaitingLocation");
    requireProposalActor(record, proposal.actorUuid, record.actingDefender);
    record.location = { initial: requireLocation(proposal.payload.initialLocation) };
    record.status = "awaitingAdjustment";
    return;
  }
  requireStatus(record, "awaitingBattleWear");
  const actor = await requiredActor(env, proposal.actorUuid);
  const freshOptions = await authoritativeBattleWearOptions(record, actor, env, proposal.payload.role);
  if (!freshOptions.some((option) => option.optionId === proposal.selectedOptionId)) throw new Error("The proposed Battle Wear option is no longer legal.");
  if (proposal.payload.role === "attacker") {
    requireProposalActor(record, actor.uuid, record.actingAttacker);
    if (record.battleWear?.attacker) throw new Error("Attacker Battle Wear is already committed.");
    const allocation = proposal.payload.allocations[0];
    const weaponWear = allocation?.wear ?? 0;
    const selected = participantFor(record, record.actingAttacker!).weaponItemId;
    if (weaponWear > 0 && (!selected || actor.items.get(selected)?.uuid !== allocation?.itemUuid)) throw new Error("The proposed Weapon allocation no longer matches the selected Weapon.");
    record.battleWear ??= {};
    record.battleWear.attacker = { role: "attacker", weaponWear, committedByUserId: env.user().id };
  } else {
    requireProposalActor(record, actor.uuid, record.actingDefender);
    if (record.battleWear?.defender) throw new Error("Defender Battle Wear is already committed.");
    const final = record.location?.final;
    if (!final) throw new Error("The final Hit Location is missing.");
    const allocations = proposal.payload.allocations.filter((allocation) => allocation.wear > 0).map((allocation) => {
      const item = [...actor.items].find((value) => value.uuid === allocation.itemUuid);
      if (!item) throw new Error(`Proposed Armor Item no longer exists: ${allocation.itemUuid}`);
      return { armorItemId: item.id, armorItemName: item.name, amount: allocation.wear };
    });
    validateArmorAllocations(actor, final, allocations);
    record.battleWear ??= {};
    record.battleWear.defender = { role: "defender", armorWearAllocations: allocations, committedByUserId: env.user().id };
  }
  if (record.battleWear?.attacker && record.battleWear?.defender) record.status = "readyToResolve";
}

async function authoritativeLocationOptions(record: CombatWorkflowRecord, cover: Readonly<Record<HitLocation, boolean>>, env: Pick<CombatWorkflowEnvironment, "resolveActor" | "createId">): Promise<LocationDecisionOption[]> {
  return Promise.all(HIT_LOCATIONS.map(async (location) => ({ optionId: `location:${location}`, location, covered: cover[location], preview: await authoritativeDamagePreview(record, location, env) })));
}

async function authoritativeBattleWearOptions(record: CombatWorkflowRecord, actor: FoundryActorDocument, env: Pick<CombatWorkflowEnvironment, "resolveActor" | "createId">, forcedRole?: "attacker" | "defender"): Promise<BattleWearDecisionOption[]> {
  const role = forcedRole ?? (participantFor(record, record.actingDefender!).actorUuid === actor.uuid ? "defender" : "attacker");
  const mobDefender = isMobRole(record, record.actingDefender);
  const final = record.location?.final ?? (mobDefender ? "torso" : undefined);
  if (!final) throw new Error("The final Hit Location is missing.");
  const locationPath = record.location?.path ?? [final];
  if (role === "attacker") {
    const participant = participantFor(record, record.actingAttacker!);
    const item = participant.weaponItemId ? actor.items.get(participant.weaponItemId) : undefined;
    const remaining = item ? Math.max(0, Number(item.system.baseDamage) - Number(item.system.wear)) : 0;
    return Promise.all(Array.from({ length: remaining + 1 }, async (_, wear) => ({ optionId: `wear:attacker:${wear}`, preview: await authoritativeDamagePreview(record, final, env, wear, undefined, locationPath) })));
  }
  if (mobDefender) throw new Error("Anatomical Armor Battle Wear is not legal for a Mob defender.");
  const armor = buildActorCombatProfile(actor).armor.filter((item) => item.equipped && item.coveredLocations.includes(final));
  const combinations: Array<Array<{ armorItemId: string; amount: number }>> = [];
  const walk = (index: number, values: Array<{ armorItemId: string; amount: number }>) => {
    if (index === armor.length) { combinations.push(values); return; }
    const item = armor[index]!;
    const remaining = item.wearStateByLocation[final].remaining;
    for (let amount = 0; amount <= remaining; amount += 1) walk(index + 1, [...values, { armorItemId: item.itemId, amount }]);
  };
  walk(0, []);
  return Promise.all(combinations.map(async (allocations) => {
    const key = allocations.map((value) => `${value.armorItemId}:${value.amount}`).join(",") || "none";
    return { optionId: `wear:defender:${key}`, preview: await authoritativeDamagePreview(record, final, env, undefined, allocations, locationPath) };
  }));
}

async function authoritativeDamagePreview(
  record: CombatWorkflowRecord,
  location: HitLocation,
  env: Pick<CombatWorkflowEnvironment, "resolveActor" | "createId">,
  weaponWearOverride?: number,
  armorAllocationsOverride?: readonly { armorItemId: string; amount: number }[],
  locationPathOverride?: readonly HitLocation[],
): Promise<CombatOptionPreview> {
  const attackerRole = record.actingAttacker!;
  const defenderRole = record.actingDefender!;
  const mobDefender = isMobRole(record, defenderRole);
  const attacker = await actorForRole(record, attackerRole, env);
  const defender = await actorForRole(record, defenderRole, env);
  const attackerParticipant = participantFor(record, attackerRole);
  const attackerProfile = buildActorCombatProfile(attacker, attackerParticipant.weaponItemId);
  const defenderProfile = buildActorCombatProfile(defender);
  const weapon = attackerParticipant.weaponItemId ? embedded(attacker, attackerParticipant.weaponItemId, "weapon") : undefined;
  if (weapon) requireConfiguredWeapon(weapon);
  const attackQualities = weapon ? resolveWeaponQualities(weapon.system.traitIds ?? []) : resolveWeaponQualities([]);
  const defendingParticipant = participantFor(record, defenderRole);
  const defendingWeapon = defenderRole === "opposition" && defendingParticipant.weaponItemId ? embedded(defender, defendingParticipant.weaponItemId, "weapon") : undefined;
  const shieldArmor = defenderRole === "opposition" && record.response?.maneuvers?.includes("melee") && defendingWeapon
    ? shieldEvaluation(defender, defendingWeapon, record, "combatProtection", env).protectionAv : 0;
  const weaponEffectiveDamage = weapon ? attackerProfile.selectedWeapon?.effectiveDamage ?? 0 : attackerProfile.legacyWeaponDamageFallback;
  const actorBaseSoak = mobDefender ? generalMonsterSoak(defender) : defenderProfile.baseSoakByLocation[location];
  const armorTraits = mobDefender ? { fluted: 0, scaled: 0 } : armorQualityProtection(defender, location);
  const armorEffectiveSoak = mobDefender ? shieldArmor : Math.max(0, defenderProfile.armorValueByLocation[location] - Math.max(0, attackQualities.rend - armorTraits.fluted)) * (attackQualities.superficial ? 2 : 1) + shieldArmor + (record.attack?.mode === "ranged" ? armorTraits.scaled : 0);
  const weaponWear = weaponWearOverride ?? record.battleWear?.attacker?.weaponWear ?? 0;
  const allocations = armorAllocationsOverride ?? record.battleWear?.defender?.armorWearAllocations ?? [];
  if (mobDefender) assertMobDefenderProtection(defender, allocations);
  const armorWear = allocations.reduce((sum, value) => sum + value.amount, 0);
  const locationPath = locationPathOverride ? [...locationPathOverride] : [location];
  const qualityDamage = weapon?.system.mechanicalValueMode === "canonicalListed" ? 0 : attackQualities.damageBonus;
  const request = { attackerDamage: Math.max(0, attackerProfile.baseDamage + weaponEffectiveDamage + qualityDamage - (record.attack?.areaDamageReduction ?? 0)),
    defenderSoak: actorBaseSoak + armorEffectiveSoak, netHits: record.availableHits ?? 0,
    initialLocation: locationPath[0]!, locationPath: locationPath.slice(1), weaponWearSpent: weaponWear, armorWearSpent: armorWear };
  const maximumResult = resolveCombatDamage({ ...request, armorRolls: Array.from({ length: armorWear }, () => 1) });
  const averageResult = resolveCombatDamage({ ...request, armorRolls: Array.from({ length: armorWear }, (_, index) => index % 2 ? 4 : 3) });
  const minimumResult = resolveCombatDamage({ ...request, armorRolls: Array.from({ length: armorWear }, () => 6) });
  const mobPreview = mobDefender ? resolveMobDamage({
    bodies: normalizeMobState(defender.system.mob, defender.uuid).bodies,
    netDamage: averageResult.finalDamage,
    ...(attackQualities.area > 0 ? { areaRadiusFeet: attackQualities.area * 5 } : {}),
  }) : undefined;
  const breaksEquipment = weaponWear > 0 && weapon ? weaponWear >= Math.max(0, Number(weapon.system.baseDamage) - Number(weapon.system.wear))
    : allocations.some((allocation) => {
      const item = defender.items.get(allocation.armorItemId);
      return Boolean(item && allocation.amount > 0 && allocation.amount >= Number(item.system.armorValue) - Number(item.system.wearByLocation[location]));
    });
  return freezeDeep({ previewId: `preview:${record.workflowId}:${record.revision}:${location}:w${weaponWear}:a${allocations.map((value) => `${value.armorItemId}-${value.amount}`).join("_")}`,
    finalDamage: averageResult.finalDamage, minimumDamage: minimumResult.finalDamage, averageDamage: averageResult.finalDamage, maximumDamage: maximumResult.finalDamage,
    effectiveProtection: actorBaseSoak + armorEffectiveSoak + averageResult.armorWearSoak,
    wouldCreateInjury: mobDefender ? false : maximumResult.finalDamage > 0,
    ...(mobPreview ? { mobCasualties: { base: mobPreview.baseCasualties, areaDice: mobPreview.areaDiceCount, areaPending: mobPreview.areaPending } } : {}),
    wearSpent: weaponWear + armorWear, breaksEquipment });
}

function allocationsForOption(optionId: string, previewId: string, record: CombatWorkflowRecord, actor: FoundryActorDocument, role: "attacker" | "defender") {
  if (role === "attacker") {
    const wear = Number(optionId.split(":").at(-1));
    const itemId = participantFor(record, record.actingAttacker!).weaponItemId;
    const item = itemId ? actor.items.get(itemId) : undefined;
    return item ? [{ itemUuid: item.uuid, wear, legalOptionId: optionId, previewId }] : [];
  }
  const encoded = optionId.replace(/^wear:defender:/, "");
  if (encoded === "none") return [];
  return encoded.split(",").map((entry) => {
    const separator = entry.lastIndexOf(":");
    const itemId = entry.slice(0, separator); const wear = Number(entry.slice(separator + 1));
    const item = actor.items.get(itemId); if (!item) throw new Error(`Armor Item no longer exists: ${itemId}`);
    const location = record.location!.final;
    return { itemUuid: item.uuid, ...(location ? { location } : {}), wear, legalOptionId: optionId, previewId };
  });
}

function proposedCover(profile: ReturnType<typeof normalizeCombatInstinctProfile>) {
  if (profile.coverPolicy.mode === "manual") throw new Error("This Actor's Cover policy requires manual choice.");
  return profile.coverPolicy.mode === "configured" ? normalizeCoverLocations(profile.coverPolicy.locations) : emptyCoverLocations();
}
function alternative(optionId: string, reason: string, preview: CombatOptionPreview): CombatProposalAlternative { return { optionId, reason, preview: structuredClone(preview) }; }
function locationReason(policy: string, option: LocationDecisionOption): string { return `${labelLocation(option.location)} ranked by ${policy}; projected Damage ${option.preview.finalDamage}, protection ${option.preview.effectiveProtection}${option.covered ? ", covered" : ""}.`; }
function labelLocation(value: HitLocation): string { return value.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function needsRandom(policy: string, ties: readonly string[]): boolean { return policy === "randomLegal" || ties.includes("authoritativeRandom"); }
function authoritativeRandomIndex(
  options: readonly LocationDecisionOption[],
  policy: Parameters<typeof rankLocationOptions>[1],
  tieBreakers: Parameters<typeof rankLocationOptions>[2],
  randomValue: number,
): number {
  if (policy === "randomLegal") return Math.min(options.length - 1, Math.floor(randomValue * options.length));
  const possibleWinners = [...new Set(options.map((_, index) => rankLocationOptions(options, policy, tieBreakers, index)[0]!.optionId))]
    .map((optionId) => options.findIndex((option) => option.optionId === optionId));
  const chosen = Math.min(possibleWinners.length - 1, Math.floor(randomValue * possibleWinners.length));
  return possibleWinners[chosen]!;
}
function requireProposalActor(record: CombatWorkflowRecord, actorUuid: string, role: CombatParticipantRole | undefined): void { if (!role || participantFor(record, role).actorUuid !== actorUuid) throw new Error("The proposal Actor does not own this combat decision."); }

function participant(actor: FoundryActorDocument, role: CombatParticipantRole, statId: ActorCheckStatId, weaponId?: string, allowAutomaticWeapon = true): CombatParticipant {
  actorCheckTarget(actor, statId);
  if (!weaponId && !allowAutomaticWeapon) return { role, actorUuid: actor.uuid, actorName: actor.name, statId };
  const profile = buildActorCombatProfile(actor, weaponId);
  if (profile.ambiguousWeaponItemIds.length > 0) {
    throw new Error(`Multiple equipped Weapons are ambiguous on ${actor.name}; select one explicitly.`);
  }
  const selected = profile.selectedWeapon;
  return {
    role, actorUuid: actor.uuid, actorName: actor.name, statId,
    ...(selected ? { weaponItemId: selected.itemId, weaponItemUuid: selected.itemUuid, weaponName: selected.name, weaponTraitIds: [...selected.traitIds] } : {}),
  };
}

function actorCheckTarget(actor: FoundryActorDocument, statId: ActorCheckStatId): number {
  if (actor.type === "npc" || statId === "score") {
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

function checkAsRequest(result: CombatWorkflowRecord["initiatorCheck"], edit?: CombatCheckEditRecord) {
  return { target: result.target, roll: result.originalRoll, reverse: result.reversed, luckModifier: edit?.luckModifier ?? 0,
    hitModifier: result.outcome === "success" || result.outcome === "critical" ? result.hits - result.naturalHits : 0,
    difficultyModifier: result.modifiedTarget - result.target };
}

function checkSetupHits(record: CombatWorkflowRecord, role: CombatParticipantRole): number {
  const setup = record.checkSetups?.[role] ?? (role === "initiator" ? record.initiatorCheck.setup : record.oppositionCheck?.setup);
  if (setup) return setup.hitsDelta;
  return role === "initiator" ? (record.attack?.hitModifier ?? 0) : (record.response?.hitModifier ?? 0);
}

function applyQuarrelState(record: CombatWorkflowRecord): void {
  if (!record.oppositionCheck) return;
  const quarrel = resolveQuarrel({ initiator: checkAsRequest(record.initiatorCheck, record.checkEdits?.initiator), opposition: checkAsRequest(record.oppositionCheck, record.checkEdits?.opposition) });
  record.quarrel = { ...quarrel, initiator: record.initiatorCheck, opposition: record.oppositionCheck };
  delete record.cost; delete record.avoidance;
  if (record.quarrel.netHits < 0) {
    if (record.response?.canCounterInjure !== false) {
      record.actingAttacker = "opposition"; record.actingDefender = "initiator";
      record.availableHits = Math.abs(record.quarrel.netHits);
      if (isMobRole(record, record.actingDefender)) enterMobBattleWear(record);
      else record.status = "awaitingCoverAndInitialLocation";
    } else {
      delete record.actingAttacker; delete record.actingDefender; delete record.availableHits;
      record.avoidance = {
        avoidedBy: "opposition",
        maneuver: record.response!.maneuver as Exclude<CombatResponseManeuver, "melee">,
        netHits: record.quarrel.netHits,
        ...(record.response?.movementInstruction ? { movementInstruction: record.response.movementInstruction } : {}),
      };
      record.status = "resolved";
    }
  } else {
    record.actingAttacker = "initiator"; record.actingDefender = "opposition";
    record.availableHits = record.quarrel.netHits;
    const calledShot = record.attack?.calledShot;
    const forcedLocation = calledShot?.generalLocation ?? (record.attack?.area ? "torso" : undefined);
    if (forcedLocation) {
      record.location = { initial: forcedLocation, path: [forcedLocation], final: forcedLocation, hitsSpent: 0, hitsRemaining: record.quarrel.netHits };
    }
    if (record.quarrel.netHits === 0) record.status = "awaitingCost";
    else if (isMobRole(record, record.actingDefender)) enterMobBattleWear(record);
    else if (forcedLocation) record.status = "awaitingCoverReview";
    else record.status = "awaitingCoverAndInitialLocation";
  }
}

function isMobRole(record: CombatWorkflowRecord, role: CombatParticipantRole | undefined): boolean {
  return role ? record.mobParticipants?.[role] !== undefined : false;
}

function assertMobAutomationAvailable(actor: FoundryActorDocument): void {
  const state = normalizeMobState(actor.system.mob, actor.uuid);
  if (!state.enabled) return;
  if (state.routed) throw new Error("Combat Instinct auto-commit is suspended while this Mob is routed.");
  if (state.routCheckpoint?.state === "required" || state.routCheckpoint?.state === "gmDeferred") {
    throw new Error("Combat Instinct auto-commit is suspended until the Mob's Rout checkpoint is resolved.");
  }
}

function enterMobBattleWear(record: CombatWorkflowRecord): void {
  delete record.location;
  delete record.cover;
  record.battleWear = {
    ...(record.battleWear?.attacker ? { attacker: record.battleWear.attacker } : {}),
    defender: { role: "defender", armorWearAllocations: [], committedByUserId: "system" },
  };
  record.status = "awaitingBattleWear";
}

function requireAttackMode(value: string): CombatAttackMode {
  if (value !== "melee" && value !== "ranged") throw new Error("Choose a valid attack mode.");
  return value;
}

function uniqueManeuvers<T extends string>(values: readonly T[]): T[] {
  const unique = [...new Set(values)];
  if (unique.length !== values.length) throw new Error("A maneuver may only be selected once.");
  return unique;
}

function sameManeuvers(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value) => right.includes(value));
}

function requireCalledShot(value: Extract<WitchIronCommand, { type: "combat.start" }>["calledShot"]): NonNullable<CombatWorkflowRecord["attack"]>["calledShot"] {
  if (!value) throw new Error("Choose the exact location for a Called Shot.");
  const generalLocation = requireLocation(value.generalLocation);
  if (!Number.isInteger(value.specificLocationRoll) || value.specificLocationRoll < 1 || value.specificLocationRoll > 10) {
    throw new Error("A Called Shot specific location must use a roll index from 1 through 10.");
  }
  const target = canonicalInjuryEntry(generalLocation, value.specificLocationRoll, 1);
  return {
    targetId: target.targetId,
    generalLocation,
    specificLocationRoll: value.specificLocationRoll,
    specificLocationLabel: specificInjuryLocations(generalLocation)[value.specificLocationRoll - 1]!,
  };
}

function validateArmorAllocations(actor: FoundryActorDocument, location: HitLocation, allocations: readonly ArmorWearAllocation[]): void {
  if (!Array.isArray(allocations)) throw new Error("Armor Wear allocations must be an array.");
  const seen = new Set<string>();
  for (const allocation of allocations) {
    assertNonNegativeInteger(allocation.amount, "Armor Battle Wear");
    if (seen.has(allocation.armorItemId)) throw new Error("Duplicate Armor Item allocation.");
    seen.add(allocation.armorItemId);
    const item = embedded(actor, allocation.armorItemId, "armor"); requireEquipped(item);
    if (allocation.amount > 0 && (item.system.traitIds ?? []).includes("meteoric-iron")) throw new Error(`${item.name} is Meteoric Iron and cannot gain Wear.`);
    if (allocation.amount > 0 && (item.system.traitIds ?? []).some((id: string) => id === "scaled" || id.startsWith("scaled:"))) throw new Error(`${item.name} is Scaled and cannot use Battle Wear.`);
    if (!(item.system.coveredLocations as string[]).includes(location)) throw new Error(`${item.name} does not cover ${location}.`);
    const remaining = Number(item.system.armorValue) - Number(item.system.wearByLocation[location]);
    if (allocation.amount > remaining) throw new Error(`${item.name} Armor Wear exceeds remaining durability at ${location}.`);
  }
}

function armorQualityProtection(actor: FoundryActorDocument, location: HitLocation): { fluted: number; scaled: number } {
  let fluted = 0; let scaled = 0;
  for (const item of actor.items) {
    if (item.type !== "armor" || item.system.equipped !== true || !(item.system.coveredLocations ?? []).includes(location)) continue;
    for (const stableId of item.system.traitIds ?? []) {
      const [id, raw] = String(stableId).split(":");
      const rating = Number(raw);
      if (id === "fluted" && Number.isInteger(rating) && rating > 0) fluted += rating;
      if (id === "scaled" && Number.isInteger(rating) && rating > 0) scaled += rating;
    }
  }
  return { fluted, scaled };
}

function injuryData(injury: NonNullable<CombatResolutionRecord["injury"]>): InjuryData {
  return { schemaVersion: INJURY_SCHEMA_VERSION, canonicalEntryId: injury.canonicalEntryId ?? null, targetId: injury.targetId ?? null, generalLocation: injury.generalLocation, specificLocationId: injury.specificLocationId,
    specificLocationLabel: injury.specificLocationLabel, damage: injury.damage, severity: injury.severity,
    description: injury.description, effect: injury.effect, appliedConditions: injury.appliedConditions.map((value) => ({ ...value })),
    treatmentType: injury.treatmentType, treatmentDifficulty: injury.treatmentDifficulty,
    treatmentProcedure: injury.treatmentProcedure ?? "", failedTreatment: injury.failedTreatment ?? "",
    afterCare: injury.afterCare ?? "", afterCareDifficulty: injury.afterCareDifficulty ?? 0,
    failedAfterCare: injury.failedAfterCare ?? "", stabilized: false, treated: false,
    resolvedEffects: structuredClone(injury.resolvedEffects ?? []), treatment: structuredClone(injury.treatment ?? { requirement: "none" }) };
}

function applyWeaponQualityConditions(
  injury: NonNullable<CombatResolutionRecord["injury"]>,
  qualities: ReturnType<typeof resolveWeaponQualities>,
  location: HitLocation,
): NonNullable<CombatResolutionRecord["injury"]> {
  const extra: RatedCondition[] = [
    ...(qualities.bleed > 0 ? [{ id: "bleed" as const, rating: qualities.bleed }] : []),
    ...(location === "head" && qualities.stun > 0 ? [{ id: "stun" as const, rating: qualities.stun, location }] : []),
  ];
  if (!extra.length) return injury;
  const resolvedEffects = [...(injury.resolvedEffects ?? [])];
  for (const condition of extra) resolvedEffects.push({
    effectIndex: resolvedEffects.length,
    definition: { type: "ratedCondition", conditionId: condition.id, rating: condition.rating, ...(condition.location ? { location: condition.location } : {}) },
    targetInstanceIds: [], lifecycle: "active", resolution: "resolved",
  });
  return { ...injury, appliedConditions: [...injury.appliedConditions, ...extra], resolvedEffects };
}

function weaponAttackConditions(qualities: ReturnType<typeof resolveWeaponQualities>): RatedCondition[] {
  return [
    ...(qualities.aflame > 0 ? [{ id: "aflame" as const, rating: qualities.aflame }] : []),
    ...(qualities.entangle > 0 ? [{ id: "entangle" as const, rating: qualities.entangle }] : []),
  ];
}

function shieldEvaluation(
  actor: FoundryActorDocument,
  weapon: FoundryItemDocument,
  record: CombatWorkflowRecord,
  evaluationKind: "combatResponsePermission" | "combatProtection",
  env: { createId(): string; now?(): number; user?(): CombatUser },
) {
  const base = buildRuleEvaluationContext(actor, {
    schemaVersion: 1, actorUuid: actor.uuid, actionId: "combat.weaponResponse",
    statId: weapon.system.checkStatId as ActorCheckStatId,
    workflowMessageUuid: record.workflowId,
    weaponItemId: weapon.id,
    generalTagChoices: [record.attack?.mode === "ranged" ? "ranged" : "melee", "combat-response"],
  }, evaluationKind, {
    user: env.user?.() ?? { id: "authoritative-preview", isGM: true },
    now: env.now ?? (() => 0), createId: env.createId, grantLedger: undefined,
  });
  const additionalOptions = [
    ...(record.attack?.mode === "ranged" ? ["combat.attackMode.ranged" as const] : []),
    ...(evaluationKind === "combatProtection" ? ["workflow.actingDefender" as const] : []),
  ];
  const value = {
    ...structuredClone(base),
    options: [...new Set([...base.options, ...additionalOptions])].sort(),
  };
  value.contextDigest = ruleContextDigest(value);
  return evaluateDeclarativeRules(value);
}

function coverPhaseFor(record: CombatWorkflowRecord): "awaitingCoverAndInitialLocation" | "awaitingCoverReview" {
  return record.attack?.calledShot || record.attack?.area ? "awaitingCoverReview" : "awaitingCoverAndInitialLocation";
}

function coverSnapshot(
  commandId: string,
  record: CombatWorkflowRecord,
  actingDefenderActorUuid: string,
  locations: Readonly<Record<HitLocation, boolean>>,
  sourceLabel: string | undefined,
  env: CombatWorkflowEnvironment,
): CombatCoverSnapshot {
  return freezeDeep({ snapshotId: env.createId(), workflowId: record.workflowId, sourceRevision: record.revision,
    actingDefenderActorUuid, locations: normalizeCoverLocations(locations), ...(sourceLabel ? { sourceLabel } : {}),
    declaredByUserId: env.user().id, declaredAt: iso(env.now()), commandId, confirmed: true });
}

function blockByCover(record: CombatWorkflowRecord, commandId: string, finalLocation: HitLocation, path: readonly HitLocation[], env: CombatWorkflowEnvironment): void {
  if (!record.cover || !coverBlocksInjury(record.cover.locations, finalLocation)) throw new Error("Cover does not block the confirmed final location.");
  const initial = record.location?.initial ?? path[0];
  if (!initial) throw new Error("The initial Hit Location is missing.");
  const hitsSpent = Math.max(0, (path.length - 1) * 2);
  const resolution = freezeDeep({ outcome: "blockedByCover" as const, resolvedAt: iso(env.now()), resolvedByUserId: env.user().id,
    actingAttacker: record.actingAttacker!, actingDefender: record.actingDefender!,
    attackerActorUuid: participantFor(record, record.actingAttacker!).actorUuid,
    defenderActorUuid: participantFor(record, record.actingDefender!).actorUuid,
    initialLocation: initial, locationPath: [...path], finalLocation, hitsSpent,
    hitsRemaining: Math.max(0, (record.availableHits ?? 0) - hitsSpent), coverSnapshotId: record.cover.snapshotId });
  record.location = { initial, path: [...path], final: finalLocation, hitsSpent, hitsRemaining: resolution.hitsRemaining };
  record.blockedByCover = resolution;
  record.terminalReceipt = { commandId, resultRevision: record.revision + 1, outcome: "blockedByCover" };
  record.status = "blockedByCover";
  delete record.battleWear;
  delete record.resolution;
  delete record.resolutionReceipt;
  expireProposals(record);
}

function expireProposals(record: CombatWorkflowRecord, actorUuid?: string, decisionType?: string): void {
  for (const proposal of record.proposals ?? []) {
    if ((!actorUuid || proposal.actorUuid === actorUuid) && (!decisionType || proposal.decisionType === decisionType)) proposal.valid = false;
  }
}

function resetPostCheckState(record: CombatWorkflowRecord): void {
  delete record.cost; delete record.location; delete record.cover; delete record.coverReceipt; delete record.terminalReceipt;
  delete record.blockedByCover; delete record.battleWear; delete record.resolution; delete record.resolutionReceipt;
  delete record.avoidance; delete record.error; expireProposals(record);
}

function combatCheckResolution(
  record: CombatWorkflowRecord,
  role: CombatParticipantRole,
  commandId: string,
  commandType: Extract<WitchIronCommand["type"], `combat.${string}`>,
  workflowMessageUuid: string,
  manualRoll: boolean,
  env: CombatWorkflowEnvironment,
): ResolutionRecordV1 {
  const participant = participantFor(record, role);
  const result = role === "initiator" ? record.initiatorCheck : record.oppositionCheck;
  if (!result) throw new Error(`The ${role} combat Check is missing.`);
  const setup = record.checkSetups?.[role] ?? result.setup;
  const evaluation = setup?.evaluation;
  const contextDigest = evaluation?.contextDigest ?? setup?.contextDigest
    ?? `combat-context-${stableRuleDigest([record.workflowId, record.revision, role, result])}`;
  const evaluationId = evaluation?.evaluationId
    ?? `evaluation:combat:${stableRuleDigest([contextDigest, result])}`;
  const now = env.now();
  const resolutionId = env.createId();
  const selectedIds = [...new Set([
    ...(setup?.selectedModifierIds ?? []),
    ...(setup?.selectedManeuverIds ?? []).map((id) => `maneuver:${id}`),
  ])];
  return validateResolutionRecord({
    schemaVersion: 1, resolutionId, revision: 0, domain: "check", status: "completed",
    commandId: `${commandId}:${role}:check`, commandType,
    actingUserId: env.user().id, createdAt: now, updatedAt: now,
    actorUuids: [participant.actorUuid],
    itemUuids: participant.weaponItemUuid ? [participant.weaponItemUuid] : [],
    workflowId: record.workflowId, workflowMessageUuid,
    sourceRevisions: [{
      documentUuid: workflowMessageUuid, revisionKind: "workflow",
      revision: `${record.workflowId}:${record.revision}:${setup?.sourceRevision ?? "inline"}`,
    }],
    contextDigest, ...(evaluation ? { evaluation } : {}),
    inputSnapshot: {
      kind: "check", actorUuid: participant.actorUuid,
      actionId: setup?.context.combatActionId
        ?? (role === "initiator" ? "weaponAttack"
          : record.response?.maneuvers?.includes("melee") ? "weaponResponse" : "dodge"),
      previewId: `combat-preview:${record.workflowId}:${role}:${record.revision}`,
      contextDigest, selectedIds, originalRollIntent: manualRoll ? "manual" : "system",
      reverse: result.reversed, luckModifier: record.checkEdits?.[role]?.luckModifier ?? 0,
    },
    outputSnapshot: {
      kind: "check", target: result.target, modifiedTarget: result.modifiedTarget,
      originalRoll: result.originalRoll, roll: result.roll, reversed: result.reversed,
      naturalHits: result.naturalHits, hits: result.hits, outcome: result.outcome,
      evaluationId,
    },
    declaredCosts: evaluation?.declaredCosts ?? [], committedCostReceiptIds: [],
    declaredConsequences: evaluation?.declaredConsequences ?? [],
    appliedConsequenceReceiptIds: [], eventIds: [],
    receiptIds: [`combat-check-receipt:${stableRuleDigest([commandId, role, result])}`],
    links: [],
  });
}

function terminalCombatResolution(
  record: CombatWorkflowRecord,
  commandId: string,
  commandType: Extract<WitchIronCommand["type"], `combat.${string}`>,
  workflowMessageUuid: string,
  env: CombatWorkflowEnvironment,
): ResolutionRecordV1 {
  const attackerRole = record.actingAttacker ?? "initiator";
  const defenderRole = record.actingDefender ?? "opposition";
  const attacker = participantFor(record, attackerRole);
  const defender = participantFor(record, defenderRole);
  const attackCheckResolutionId = record.checkResolutionIds?.[attackerRole]
    ?? record.checkResolutionIds?.initiator;
  if (!attackCheckResolutionId) throw new Error("The terminal combat record requires an attack Check resolution.");
  const responseCheckResolutionId = record.checkResolutionIds?.[
    attackerRole === "initiator" ? "opposition" : "initiator"
  ];
  const now = env.now();
  const resolutionId = env.createId();
  const domainResolution = record.resolution;
  const finalLocation = record.location?.final ?? domainResolution?.finalLocation;
  const blockedByCover = record.status === "blockedByCover" || Boolean(record.blockedByCover);
  return validateResolutionRecord({
    schemaVersion: 1, resolutionId, revision: 0, domain: "combat", status: "completed",
    commandId, commandType, actingUserId: env.user().id, createdAt: now, updatedAt: now,
    // An Area footprint can legitimately include the initiator's own Token.
    // Resolution indexes are sets of affected documents, so a self-hit records
    // that Actor once while the workflow keeps both combat roles intact.
    actorUuids: [...new Set([attacker.actorUuid, defender.actorUuid])],
    itemUuids: domainResolution?.injuryItemUuid ? [domainResolution.injuryItemUuid] : [],
    workflowId: record.workflowId, workflowMessageUuid,
    sourceRevisions: [{
      documentUuid: workflowMessageUuid, revisionKind: "workflow",
      revision: `${record.workflowId}:${record.revision}`,
    }],
    inputSnapshot: {
      kind: "combat", workflowId: record.workflowId, workflowRevision: record.revision,
      actingAttackerActorUuid: attacker.actorUuid, actingDefenderActorUuid: defender.actorUuid,
      attackCheckResolutionId,
      ...(responseCheckResolutionId ? { responseCheckResolutionId } : {}),
      ...(record.protectionEvaluationId ? { protectionEvaluationId: record.protectionEvaluationId } : {}),
      ...(finalLocation ? { finalLocation } : {}),
    },
    outputSnapshot: {
      kind: "combat", status: record.status, availableHits: record.availableHits ?? 0,
      ...(finalLocation ? { finalLocation } : {}),
      ...(domainResolution ? {
        finalDamage: domainResolution.finalDamage, severity: domainResolution.severity,
        ...(domainResolution.injuryItemUuid ? { injuryItemUuid: domainResolution.injuryItemUuid } : {}),
      } : {}),
      blockedByCover,
    },
    declaredCosts: [], committedCostReceiptIds: [], declaredConsequences: [],
    appliedConsequenceReceiptIds: [], eventIds: [],
    receiptIds: [`combat-resolution-receipt:${stableRuleDigest([commandId, record.workflowId, record.revision])}`],
    links: [
      { relation: "originated", resolutionId: attackCheckResolutionId },
      ...(responseCheckResolutionId
        ? [{ relation: "originated" as const, resolutionId: responseCheckResolutionId }]
        : []),
    ],
  });
}

async function persistMessage(message: CombatMessageDocument, record: CombatWorkflowRecord): Promise<void> {
  const workflow = structuredClone(record);
  const replacement = foundry.data.operators?.ForcedReplacement?.create(workflow) ?? workflow;
  await message.update({ "flags.witchIron.combatWorkflow": replacement, content: renderCombatWorkflowCard(record) });
}

function requireRecord(message: CombatMessageDocument | null): CombatWorkflowRecord {
  const stored = message?.flags.witchIron?.combatWorkflow;
  if (!message || !stored) throw new Error("Combat workflow ChatMessage not found.");
  // Foundry may leave a ForcedReplacement proxy on the live Document until its
  // update is reconciled. Proxies cannot be passed to structuredClone, so cross
  // the persistence boundary with the operator's plain underlying value.
  const record = foundry.data.operators?.ForcedReplacement?.get?.(stored) ?? stored;
  return normalizePersistedRecord(record);
}

function normalizePersistedRecord(record: CombatWorkflowRecord): CombatWorkflowRecord {
  const version = Number((record as { schemaVersion: number }).schemaVersion);
  if (version === 1 || version === 2 || version === 3) {
    const normalized = normalizeHistoricalExchange(record);
    if (normalized.checkSetups) {
      for (const role of ["initiator", "opposition"] as const) {
        const setup = normalized.checkSetups[role];
        if (setup && !setup.evaluation) setup.evaluation = legacySnapshotEvaluation(setup);
      }
    }
    return normalized;
  }
  if (version !== COMBAT_WORKFLOW_SCHEMA_VERSION) throw new Error("Unsupported combat workflow schema version.");
  return record.defenders?.length ? record : normalizeHistoricalExchange(record);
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
function requireConfiguredWeapon(item: FoundryItemDocument): void {
  if (item.system.configurationStatus !== "configured") throw new Error(`${item.name} needs its Attack Type and Attack Check configured before combat.`);
  requireAttackMode(item.system.attackMode);
  if (typeof item.system.checkStatId !== "string") throw new Error(`${item.name} has no governing Check.`);
  const unsupported = unsupportedWeaponQualityIds(item.system.traitIds ?? []);
  if (unsupported.length) throw new Error(`${item.name} has unsupported Weapon qualities that cannot be ignored: ${unsupported.join(", ")}.`);
}
function requireLoadedForAttack(item: FoundryItemDocument): void {
  const state = item.system.weaponUse;
  if (!state || Number(state.shotCapacity ?? 0) === 0) return;
  if (Number(state.loadedShots ?? 0) < 1) throw new Error(`${item.name} is not loaded.`);
  if (Number(state.reloadAttacksSpent ?? 0) > 0) throw new Error(`${item.name} has an incomplete Reload.`);
  if (Number(state.readyAttacksSpent ?? 0) < Number(state.readyAttacksRequired ?? 0)) throw new Error(`${item.name} is not Ready.`);
}
function braceReady(actor: FoundryActorDocument): boolean {
  return (actor as unknown as { flags?: { witchIron?: { braceReady?: boolean } } }).flags?.witchIron?.braceReady === true;
}
function requireLocation(value: HitLocation): HitLocation { if (!(HIT_LOCATIONS as readonly string[]).includes(value)) throw new Error(`Unknown Hit Location: ${value}`); return value; }
function terminal(status: CombatWorkflowRecord["status"]) { return status === "resolved" || status === "blockedByCover" || status === "cancelled"; }
function bump(record: CombatWorkflowRecord, env: CombatWorkflowEnvironment): void { record.revision += 1; record.updatedAt = iso(env.now()); delete record.error; }
function iso(value: number): string { return new Date(value).toISOString(); }
function boundedText(value: unknown, label: string, max: number, required: boolean): string {
  if (typeof value !== "string") throw new Error(`${label} must be text.`); const text = value.trim();
  if (required && !text) throw new Error(`${label} is required.`); if (text.length > max) throw new Error(`${label} cannot exceed ${max} characters.`); return text;
}
function assertCommandId(value: string): void { if (typeof value !== "string" || !value.trim() || value.length > 200) throw new Error("A bounded command ID is required."); }
function assertNonNegativeInteger(value: number, label: string): void { if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer.`); }
function requireInteger(value: number, label: string): number { if (!Number.isInteger(value)) throw new Error(`${label} must be an integer.`); return value; }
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
