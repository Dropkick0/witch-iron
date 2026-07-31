import {
  MOB_FORMATION_SCHEMA_VERSION,
  MOB_SCHEMA_VERSION,
  type ActorCheckStatId,
  type MobAreaCasualtyReceipt,
  type MobDamageResolution,
  type MobFormationStateV1,
  type MobLegalAction,
  type MobPersistentEvent,
  type MobProjection,
  type MobStateV1,
  type WitchIronCommand,
} from "@witch-iron/contracts";
import { areaDiceForRadius, mobAttacks, mobScale, resolveMobDamage } from "@witch-iron/rules";

export interface MobMutationEnvironment {
  user(): { id: string; isGM: boolean };
  now(): number;
  createId(): string;
  random(): number;
}

export interface MobDamageCommitRequest {
  commandId: string;
  expectedRevision: number;
  finalDamage: number;
  areaRadiusFeet?: number;
  areaRolls?: readonly number[];
  sourceWorkflowId?: string;
  workflowRevision?: number;
}

export function defaultMobFormation(seed = "witch-iron-mob"): MobFormationStateV1 {
  return {
    schemaVersion: MOB_FORMATION_SCHEMA_VERSION,
    layoutId: "cluster",
    spacing: 1,
    facingDegrees: 0,
    seed,
    representativeCap: 24,
  };
}

export function defaultMobState(seed?: string): MobStateV1 {
  return {
    schemaVersion: MOB_SCHEMA_VERSION,
    enabled: false,
    revision: 0,
    bodies: 0,
    routed: false,
    needsConfiguration: false,
    formation: defaultMobFormation(seed),
    commandReceipts: [],
    events: [],
  };
}

export function normalizeMobState(value: unknown, seed?: string): MobStateV1 {
  const fallback = defaultMobState(seed);
  if (!value || typeof value !== "object") return fallback;
  const source = structuredClone(value) as Partial<MobStateV1>;
  const bodies = nonNegativeInteger(source.bodies ?? 0, "Mob Bodies");
  const maximumBodies = source.maximumBodies === undefined ? undefined : nonNegativeInteger(source.maximumBodies, "Maximum Mob Bodies");
  if (maximumBodies !== undefined && maximumBodies < bodies) throw new Error("Maximum Mob Bodies cannot be below current Bodies.");
  const formation = normalizeMobFormation(source.formation ?? fallback.formation);
  return {
    schemaVersion: MOB_SCHEMA_VERSION,
    enabled: source.enabled === true,
    revision: nonNegativeInteger(source.revision ?? 0, "Mob revision"),
    bodies,
    ...(maximumBodies === undefined ? {} : { maximumBodies }),
    routed: source.routed === true,
    needsConfiguration: source.needsConfiguration === true,
    ...(source.steelStatId ? { steelStatId: source.steelStatId } : {}),
    ...(source.routCheckpoint ? { routCheckpoint: structuredClone(source.routCheckpoint) } : {}),
    ...(source.leaderActorUuid ? { leaderActorUuid: String(source.leaderActorUuid) } : {}),
    formation,
    ...(source.origin ? { origin: structuredClone(source.origin) } : {}),
    commandReceipts: Array.isArray(source.commandReceipts) ? structuredClone(source.commandReceipts) : [],
    events: Array.isArray(source.events) ? structuredClone(source.events) : [],
    ...(source.legacyUnmapped ? { legacyUnmapped: structuredClone(source.legacyUnmapped) } : {}),
  };
}

export function normalizeMobFormation(value: unknown): MobFormationStateV1 {
  if (!value || typeof value !== "object") return defaultMobFormation();
  const source = value as Partial<MobFormationStateV1>;
  const layouts = ["cluster", "line", "column", "wedge", "ring", "custom"] as const;
  if (!layouts.includes(source.layoutId as (typeof layouts)[number])) throw new Error(`Unknown Mob formation: ${String(source.layoutId)}`);
  const spacing = finiteBounded(source.spacing ?? 1, 0.25, 10, "Formation spacing");
  const facingDegrees = finiteBounded(source.facingDegrees ?? 0, -360, 360, "Formation facing");
  const representativeCap = nonNegativeInteger(source.representativeCap ?? 24, "Formation representative cap");
  if (representativeCap > 50) throw new Error("Formation representative cap cannot exceed 50.");
  const customOffsets = source.layoutId === "custom"
    ? (source.customOffsets ?? []).map((offset) => ({
      x: finiteBounded(offset.x, -100, 100, "Custom formation X"),
      y: finiteBounded(offset.y, -100, 100, "Custom formation Y"),
    }))
    : undefined;
  return {
    schemaVersion: MOB_FORMATION_SCHEMA_VERSION,
    layoutId: source.layoutId!,
    spacing,
    facingDegrees,
    seed: String(source.seed ?? "witch-iron-mob").slice(0, 128),
    representativeCap,
    ...(customOffsets ? { customOffsets } : {}),
  };
}

export function buildMobProjection(
  actor: FoundryActorDocument,
  user: { id: string; isGM: boolean } = { id: "", isGM: false },
): Readonly<MobProjection> {
  const state = normalizeMobState(actor.system.mob, actor.uuid);
  const owns = user.isGM || actor.testUserPermission?.(user.id, "OWNER") === true || actor.isOwner;
  const legalActions: MobLegalAction[] = [];
  if (user.isGM) legalActions.push(action("mob.configure", true));
  if (!state.enabled) return freezeDeep({
    actorUuid: actor.uuid,
    enabled: false,
    revision: state.revision,
    bodies: 0,
    scale: "none",
    attacks: 0,
    routed: false,
    defeated: false,
    routRequired: false,
    needsConfiguration: state.needsConfiguration === true,
    generalSoak: generalMonsterSoak(actor),
    formation: state.formation,
    legalActions,
  });
  if (user.isGM) {
    legalActions.push(action("mob.bodies.correct", true));
    legalActions.push(action("mob.reconcile", true));
  }
  legalActions.push(action("mob.formation.update", owns, owns ? undefined : "Owner permission is required."));
  const blocked = state.routed
    ? "Rout consequences require a GM ruling."
    : state.routCheckpoint?.state === "required" || state.routCheckpoint?.state === "gmDeferred"
      ? "Resolve the pending Rout checkpoint first."
      : state.bodies === 0
        ? "A defeated Mob cannot begin combat."
        : mobAttacks(state.bodies) === 0
          ? "A Mob remnant has no Mob Attacks."
          : undefined;
  legalActions.push(action("mob.attack.start", owns && !blocked, owns ? blocked : "Owner permission is required."));
  if (state.routCheckpoint?.state === "required") {
    legalActions.push(action("mob.rout.choose", owns, owns ? undefined : "Owner permission is required."));
    legalActions.push(action("mob.rout.defer", user.isGM, user.isGM ? undefined : "Only a GM may defer Rout."));
  }
  return freezeDeep({
    actorUuid: actor.uuid,
    enabled: true,
    revision: state.revision,
    bodies: state.bodies,
    ...(state.maximumBodies === undefined ? {} : { maximumBodies: state.maximumBodies }),
    scale: mobScale(state.bodies),
    attacks: mobAttacks(state.bodies),
    routed: state.routed,
    defeated: state.bodies === 0,
    routRequired: state.routCheckpoint?.state === "required",
    needsConfiguration: state.needsConfiguration === true,
    generalSoak: generalMonsterSoak(actor),
    ...(state.leaderActorUuid ? { leaderCandidate: { actorUuid: state.leaderActorUuid } } : {}),
    formation: state.formation,
    legalActions,
  });
}

export async function commitMobDamage(
  actor: FoundryActorDocument,
  request: MobDamageCommitRequest,
  environment: MobMutationEnvironment,
): Promise<Readonly<MobDamageResolution>> {
  let state = normalizeMobState(actor.system.mob, actor.uuid);
  requireEnabled(state);
  const prior = state.commandReceipts.find((receipt) => receipt.commandId === request.commandId && receipt.state === "completed");
  if (prior?.result) return freezeDeep(structuredClone(prior.result) as unknown as MobDamageResolution);
  if (state.revision !== request.expectedRevision) throw new Error(`Stale Mob revision: expected ${request.expectedRevision}; current ${state.revision}.`);
  if (!environment.user().isGM) throw new Error("Only the active GM may commit Mob casualties.");
  if (!Number.isFinite(request.finalDamage) || request.finalDamage < 0) throw new Error("Final Damage must be a non-negative number.");

  const preview = resolveMobDamage({
    bodies: state.bodies,
    netDamage: request.finalDamage,
    ...(request.areaRadiusFeet === undefined ? {} : { areaRadiusFeet: request.areaRadiusFeet }),
  });
  const areaRolls = request.areaRolls
    ? [...request.areaRolls]
    : preview.baseCasualties > 0 && preview.areaDiceCount > 0
      ? Array.from({ length: preview.areaDiceCount }, () => Math.floor(environment.random() * 6) + 1)
    : [];
  const result = resolveMobDamage({
    bodies: state.bodies,
    netDamage: request.finalDamage,
    ...(request.areaRadiusFeet === undefined ? {} : { areaRadiusFeet: request.areaRadiusFeet }),
    areaRolls,
  });
  const now = environment.now();
  const areaReceipt: MobAreaCasualtyReceipt | undefined = areaRolls.length ? {
    id: environment.createId(),
    die: "d6",
    radiusFeet: request.areaRadiusFeet!,
    rolls: [...areaRolls],
    total: areaRolls.reduce((sum, roll) => sum + roll, 0),
    createdByUserId: environment.user().id,
    createdAt: now,
    ...(request.sourceWorkflowId ? { workflowId: request.sourceWorkflowId } : {}),
    ...(request.workflowRevision === undefined ? {} : { workflowRevision: request.workflowRevision }),
  } : undefined;
  const nextRevision = state.revision + 1;
  const checkpoint = result.routRequired ? {
    id: environment.createId(),
    ...(request.sourceWorkflowId ? { sourceWorkflowId: request.sourceWorkflowId } : {}),
    previousScale: result.previousScale,
    currentScale: result.scale,
    bodiesBefore: result.previousBodies,
    bodiesAfter: result.remainingBodies,
    state: "required" as const,
  } : undefined;
  const resolution: MobDamageResolution = {
    actorUuid: actor.uuid,
    priorRevision: state.revision,
    revision: nextRevision,
    finalDamage: request.finalDamage,
    result,
    ...(areaReceipt ? { areaReceipt } : {}),
    ...(checkpoint ? { routCheckpoint: checkpoint } : {}),
  };
  const event: MobPersistentEvent = {
    id: environment.createId(),
    type: "mob.damageResolved",
    timestamp: now,
    commandId: request.commandId,
    revision: nextRevision,
    payload: structuredClone(resolution) as unknown as Readonly<Record<string, unknown>>,
  };
  const { routCheckpoint: _priorCheckpoint, ...stateWithoutCheckpoint } = state;
  state = {
    ...stateWithoutCheckpoint,
    revision: nextRevision,
    bodies: result.remainingBodies,
    ...(checkpoint ? { routCheckpoint: checkpoint } : {}),
    commandReceipts: [...state.commandReceipts, {
      commandId: request.commandId,
      commandType: "mob.damage.resolve",
      state: "completed",
      createdAt: now,
      completedAt: now,
      result: structuredClone(resolution) as unknown as Readonly<Record<string, unknown>>,
      ...(areaReceipt ? { randomReceipt: areaReceipt } : {}),
    }],
    events: [...state.events, event],
  };
  await actor.update({ "system.mob": state });
  actor.system.mob = structuredClone(state);
  return freezeDeep(structuredClone(resolution));
}

export function formationOffsets(formation: MobFormationStateV1, bodies: number): ReadonlyArray<Readonly<{ x: number; y: number }>> {
  const value = normalizeMobFormation(formation);
  const count = Math.min(nonNegativeInteger(bodies, "Mob Bodies"), value.representativeCap);
  const spacing = value.spacing;
  const raw = value.layoutId === "custom"
    ? (value.customOffsets ?? []).slice(0, count)
    : Array.from({ length: count }, (_, index) => layoutOffset(value.layoutId, index, count, spacing, value.seed));
  const angle = value.facingDegrees * Math.PI / 180;
  return freezeDeep(raw.map(({ x, y }) => ({
    x: round(x * Math.cos(angle) - y * Math.sin(angle)),
    y: round(x * Math.sin(angle) + y * Math.cos(angle)),
  })));
}

export function generalMonsterSoak(actor: FoundryActorDocument): number {
  const soak = Number(actor.system.stats?.soak ?? 0);
  if (!Number.isFinite(soak) || soak < 0) throw new Error(`${actor.name} has invalid general monster Soak.`);
  return soak;
}

export function assertMobDefenderProtection(
  actor: FoundryActorDocument,
  armorWearAllocations: readonly unknown[],
): void {
  if (armorWearAllocations.length) throw new Error("Anatomical Armor Battle Wear is not legal for a Mob defender.");
  const anatomicalArmor = [...actor.items].filter((item) => item.type === "armor" && item.system.equipped === true);
  if (anatomicalArmor.length) throw new Error("Anatomical Armor cannot supply protection to a Mob defender; use general monster Soak or explicit non-location protection.");
}

export function requireEnabled(state: MobStateV1): void {
  if (!state.enabled) throw new Error("This NPC is not configured as a Mob.");
}

export function checkTarget(actor: FoundryActorDocument, statId: ActorCheckStatId): number {
  if (actor.type === "npc" || statId === "score") {
    const score = actor.system.stats?.score;
    if (score === undefined) throw new Error(`${actor.name} has no NPC Score.`);
    return Number(score);
  }
  const ability = actor.system.abilities?.[statId];
  if (!ability) throw new Error(`${actor.name} has no ${statId} Ability.`);
  return Number(ability.value);
}

function action(type: WitchIronCommand["type"], enabled: boolean, reason?: string): MobLegalAction {
  return { type, enabled, ...(reason ? { reason } : {}) };
}

function layoutOffset(layout: MobFormationStateV1["layoutId"], index: number, count: number, spacing: number, seed: string): { x: number; y: number } {
  if (layout === "line") return { x: (index - (count - 1) / 2) * spacing, y: 0 };
  if (layout === "column") return { x: 0, y: (index - (count - 1) / 2) * spacing };
  if (layout === "ring") {
    const angle = count ? index / count * Math.PI * 2 : 0;
    const radius = Math.max(spacing, count * spacing / (Math.PI * 2));
    return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
  }
  if (layout === "wedge") {
    const row = Math.ceil((Math.sqrt(8 * (index + 1) + 1) - 1) / 2) - 1;
    const first = row * (row + 1) / 2;
    const position = index - first;
    return { x: (position - row / 2) * spacing, y: row * spacing };
  }
  const random = seeded(`${seed}:${index}`);
  const angle = random * Math.PI * 2;
  const radius = Math.sqrt((index + 1) / Math.max(1, count)) * Math.max(spacing, Math.sqrt(count) * spacing);
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
}

function seeded(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0x100000000;
}

function nonNegativeInteger(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer.`);
  return value;
}

function finiteBounded(value: number, minimum: number, maximum: number, label: string): number {
  if (!Number.isFinite(value) || value < minimum || value > maximum) throw new Error(`${label} must be between ${minimum} and ${maximum}.`);
  return value;
}

function round(value: number): number { return Math.round(value * 1000) / 1000; }
function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested);
    Object.freeze(value);
  }
  return value;
}
