import type { AlchemyEffectNodeV1 } from "@witch-iron/contracts";

export interface ActiveAlchemyEffectV1 {
  receiptId: string;
  commandId: string;
  actorUuid?: string;
  node: Readonly<AlchemyEffectNodeV1>;
  context: Readonly<Record<string, unknown>>;
  contributionId?: string;
  active: true;
  createdAt: number;
}

export interface AlchemyActorAdjustmentsV1 {
  damage: number;
  soak: number;
  speedMultiplier: number;
  speedFlatDelta: number;
  preventsRout: boolean;
  suppressedConditionPenalties: readonly string[];
}

export interface AlchemyWeaponHitEffectV1 {
  receiptId: string;
  conditionId: string;
  rating: number;
  publicText: string;
  consumeOnHit: boolean;
}

export function activeAlchemyEffects(actor: FoundryActorDocument): readonly Readonly<ActiveAlchemyEffectV1>[] {
  const raw = Array.isArray((actor.system as Record<string, unknown>).alchemyEffects)
    ? (actor.system as Record<string, unknown>).alchemyEffects as unknown[]
    : [];
  return deepFreeze(raw.flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const value = entry as Record<string, unknown>;
    if (value.active !== true || !value.node || typeof value.node !== "object") return [];
    const node = value.node as AlchemyEffectNodeV1;
    if (typeof node.nodeId !== "string" || typeof node.kind !== "string") return [];
    return [{
      receiptId: String(value.receiptId ?? ""),
      commandId: String(value.commandId ?? ""),
      ...(typeof value.actorUuid === "string" ? { actorUuid: value.actorUuid } : {}),
      node: structuredClone(node),
      context: value.context && typeof value.context === "object"
        ? structuredClone(value.context as Record<string, unknown>) : {},
      ...(typeof value.contributionId === "string" ? { contributionId: value.contributionId } : {}),
      active: true as const,
      createdAt: whole(value.createdAt),
    }];
  }));
}

export function alchemyActorAdjustments(actor: FoundryActorDocument): Readonly<AlchemyActorAdjustmentsV1> {
  let damage = 0;
  let soak = 0;
  let speedMultiplier = 1;
  let speedFlatDelta = 0;
  let preventsRout = false;
  const suppressed = new Set<string>();
  for (const effect of activeAlchemyEffects(actor)) {
    const node = effect.node;
    if (node.kind === "damageOrSoak") {
      const amount = resolvedAmount(node.amountFormula, effect.context);
      if (node.statistic === "damage") damage += amount;
      else soak += amount;
    } else if (node.kind === "speedAdjust") {
      if (node.multiplier !== undefined) speedMultiplier *= bounded(node.multiplier, 0, 10);
      if (node.flatDelta !== undefined) speedFlatDelta += bounded(node.flatDelta, -10_000, 10_000);
    } else if (node.kind === "routAdjust" && node.operation === "prevent") preventsRout = true;
    else if (node.kind === "conditionAdjust" && node.operation === "suppress") suppressed.add(node.conditionId);
  }
  return deepFreeze({ damage, soak, speedMultiplier, speedFlatDelta, preventsRout,
    suppressedConditionPenalties: [...suppressed].sort() });
}

export function alchemyCheckAdjustments(
  actor: FoundryActorDocument,
  options: readonly string[],
): readonly Readonly<{ receiptId: string; nodeId: string; hitsDelta: number; percentDelta: number; label: string }>[] {
  const optionSet = new Set(options);
  return deepFreeze(activeAlchemyEffects(actor).flatMap((effect) => {
    const node = effect.node;
    if (node.kind !== "checkAdjust") return [];
    if (node.tags?.length && !node.tags.every((tag) => optionSet.has(tag) || optionSet.has(`tag.${tag}`))) return [];
    const hitsDelta = bounded(node.hitsDelta ?? 0, -100, 100);
    const percentDelta = bounded(node.percentDelta ?? 0, -100, 100);
    if (!hitsDelta && !percentDelta) return [];
    return [{ receiptId: effect.receiptId, nodeId: node.nodeId, hitsDelta, percentDelta, label: node.publicText }];
  }));
}

export function alchemyEffectiveSpeed(actor: FoundryActorDocument, baseSpeed: number): number {
  const adjustment = alchemyActorAdjustments(actor);
  return Math.max(0, Math.trunc((Number(baseSpeed) + adjustment.speedFlatDelta) * adjustment.speedMultiplier));
}

/** Closed, source-backed immunity keys currently active on this Actor. */
export function activeAlchemyImmunityIds(actor: FoundryActorDocument): readonly string[] {
  return deepFreeze([...new Set(activeAlchemyEffects(actor)
    .filter((effect) => effect.node.kind === "immunity")
    .map((effect) => effect.node.kind === "immunity" ? effect.node.immunityId : "")
    .filter(Boolean))].sort());
}

export function alchemyImmunityForEffect(
  actor: FoundryActorDocument,
  node: Readonly<AlchemyEffectNodeV1>,
  context: Readonly<Record<string, unknown>>,
): string | undefined {
  const active = new Set(activeAlchemyImmunityIds(actor));
  const delivery = String(context.deliveryId ?? "");
  if (node.kind === "conditionAdjust" && node.operation === "apply" && node.conditionId === "poison"
    && ["ingestSelf", "ingestTarget", "feedCreature"].includes(delivery) && active.has("poison.ingested")) return "poison.ingested";
  if (node.kind === "statusAdjust" && node.operation === "apply" && (node.statusId === "fear" || node.statusId.startsWith("fear.")) && active.has("fear")) return "fear";
  if (context.infectionAfterSurgery === true && active.has("infection.after-surgery")) return "infection.after-surgery";
  return undefined;
}

/**
 * Resolve only the coating/buff nodes that qualify for this exact successful
 * weapon hit. One-use coatings fail closed without an exact Item binding;
 * timed melee effects may apply to any melee Weapon while their source lives.
 */
export function alchemyWeaponHitEffects(
  actor: FoundryActorDocument,
  weaponItemUuid: string,
  attackMode: "melee" | "ranged",
): readonly Readonly<AlchemyWeaponHitEffectV1>[] {
  return deepFreeze(activeAlchemyEffects(actor).flatMap((effect) => {
    const node = effect.node;
    if (node.kind !== "weaponOnNextHit") return [];
    if (typeof node.conditionId !== "string" || !node.conditionId || !Number.isFinite(node.rating)) return [];
    const boundWeapon = typeof effect.context.targetItemUuid === "string" ? effect.context.targetItemUuid : undefined;
    const oneUse = node.duration.kind === "untilNextHit";
    if (boundWeapon ? boundWeapon !== weaponItemUuid : oneUse || attackMode !== "melee") return [];
    return [{
      receiptId: effect.receiptId,
      conditionId: node.conditionId,
      rating: bounded(node.rating!, 0, 100),
      publicText: node.publicText,
      consumeOnHit: oneUse,
    }];
  }));
}

function resolvedAmount(formula: string, context: Readonly<Record<string, unknown>>): number {
  const rolled = Number(context.effectAmount);
  if (Number.isSafeInteger(rolled) && rolled >= 0) return rolled;
  const fixed = Number(formula);
  return Number.isSafeInteger(fixed) && fixed >= 0 ? fixed : 0;
}

function bounded(value: number, minimum: number, maximum: number): number {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(minimum, Math.min(maximum, number)) : 0;
}

function whole(value: unknown): number {
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : 0;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}
