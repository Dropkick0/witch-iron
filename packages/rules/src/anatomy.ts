import {
  ACTOR_ANATOMY_SCHEMA_VERSION,
  type ActorAnatomyProjection,
  type ActorBodyPartState,
  type AnatomyPartDefinition,
  type AnatomyPartSelector,
  type AnatomyProfileDefinition,
  type AppliedEffectContribution,
  type BodyPartInstanceId,
  type CanonicalInjuryEntry,
  type InjuryEffectDefinition,
} from "@witch-iron/contracts";

const part = (
  instanceId: string,
  partId: AnatomyPartDefinition["partId"],
  label: string,
  generalLocation: AnatomyPartDefinition["generalLocation"],
  side: AnatomyPartDefinition["side"],
  categories: AnatomyPartDefinition["categories"],
  parentInstanceId?: string,
  quantity?: number,
): AnatomyPartDefinition => ({ instanceId, partId, label, generalLocation, side, categories, ...(parentInstanceId ? { parentInstanceId } : {}), ...(quantity === undefined ? {} : { quantity }) });

export const HUMANOID_ANATOMY_PROFILE: AnatomyProfileDefinition = deepFreeze({
  id: "humanoid.v1",
  label: "Humanoid",
  parts: [
    part("humanoid-001", "head", "Head", "head", "none", ["head", "physical"]),
    part("humanoid-002", "nose", "Nose", "head", "none", ["head", "sensory", "physical"], "humanoid-001"),
    part("humanoid-003", "jaw", "Jaw", "head", "none", ["head", "physical"], "humanoid-001"),
    part("humanoid-004", "tooth", "Teeth", "head", "none", ["head", "physical"], "humanoid-003", 32),
    part("humanoid-005", "ear", "Left Ear", "head", "left", ["head", "sensory", "physical"], "humanoid-001"),
    part("humanoid-006", "ear", "Right Ear", "head", "right", ["head", "sensory", "physical"], "humanoid-001"),
    part("humanoid-007", "eye", "Left Eye", "head", "left", ["head", "sensory", "physical"], "humanoid-001"),
    part("humanoid-008", "eye", "Right Eye", "head", "right", ["head", "sensory", "physical"], "humanoid-001"),
    part("humanoid-009", "neck", "Neck", "head", "none", ["head", "physical"], "humanoid-001"),
    part("humanoid-010", "torso", "Torso", "torso", "none", ["torso", "physical"]),
    part("humanoid-011", "shoulder", "Left Shoulder", "torso", "left", ["torso", "arm", "physical"], "humanoid-010"),
    part("humanoid-012", "arm", "Left Arm", "leftArm", "left", ["arm", "limb", "physical"], "humanoid-011"),
    part("humanoid-013", "upperArm", "Left Upper Arm", "leftArm", "left", ["arm", "limb", "physical"], "humanoid-012"),
    part("humanoid-014", "forearm", "Left Forearm", "leftArm", "left", ["arm", "limb", "physical"], "humanoid-013"),
    part("humanoid-015", "hand", "Left Hand", "leftArm", "left", ["arm", "extremity", "physical"], "humanoid-014"),
    part("humanoid-016", "finger", "Left Fingers", "leftArm", "left", ["arm", "extremity", "physical"], "humanoid-015", 5),
    part("humanoid-017", "shoulder", "Right Shoulder", "torso", "right", ["torso", "arm", "physical"], "humanoid-010"),
    part("humanoid-018", "arm", "Right Arm", "rightArm", "right", ["arm", "limb", "physical"], "humanoid-017"),
    part("humanoid-019", "upperArm", "Right Upper Arm", "rightArm", "right", ["arm", "limb", "physical"], "humanoid-018"),
    part("humanoid-020", "forearm", "Right Forearm", "rightArm", "right", ["arm", "limb", "physical"], "humanoid-019"),
    part("humanoid-021", "hand", "Right Hand", "rightArm", "right", ["arm", "extremity", "physical"], "humanoid-020"),
    part("humanoid-022", "finger", "Right Fingers", "rightArm", "right", ["arm", "extremity", "physical"], "humanoid-021", 5),
    part("humanoid-023", "leg", "Left Leg", "leftLeg", "left", ["leg", "limb", "physical"], "humanoid-010"),
    part("humanoid-024", "thigh", "Left Thigh", "leftLeg", "left", ["leg", "limb", "physical"], "humanoid-023"),
    part("humanoid-025", "shin", "Left Shin", "leftLeg", "left", ["leg", "limb", "physical"], "humanoid-024"),
    part("humanoid-026", "foot", "Left Foot", "leftLeg", "left", ["leg", "extremity", "physical"], "humanoid-025"),
    part("humanoid-027", "toe", "Left Toes", "leftLeg", "left", ["leg", "extremity", "physical"], "humanoid-026", 5),
    part("humanoid-028", "leg", "Right Leg", "rightLeg", "right", ["leg", "limb", "physical"], "humanoid-010"),
    part("humanoid-029", "thigh", "Right Thigh", "rightLeg", "right", ["leg", "limb", "physical"], "humanoid-028"),
    part("humanoid-030", "shin", "Right Shin", "rightLeg", "right", ["leg", "limb", "physical"], "humanoid-029"),
    part("humanoid-031", "foot", "Right Foot", "rightLeg", "right", ["leg", "extremity", "physical"], "humanoid-030"),
    part("humanoid-032", "toe", "Right Toes", "rightLeg", "right", ["leg", "extremity", "physical"], "humanoid-031", 5),
  ],
});

export function resolveAnatomySelector(profile: AnatomyProfileDefinition, selector: AnatomyPartSelector): readonly BodyPartInstanceId[] {
  validateProfile(profile);
  const matches = selector.type === "instance" || selector.type === "instanceWithDescendants"
    ? profile.parts.filter((value) => value.instanceId === selector.instanceId)
    : profile.parts.filter((value) => value.partId === selector.partId && (selector.side === undefined || value.side === selector.side));
  if (!matches.length) throw new Error(`Anatomy selector ${JSON.stringify(selector)} resolves to no parts in ${profile.id}.`);
  const includeDescendants = selector.type === "instanceWithDescendants" || selector.type === "matchingWithDescendants";
  const selected = new Set(matches.map((value) => value.instanceId));
  if (includeDescendants) {
    let changed = true;
    while (changed) {
      changed = false;
      for (const value of profile.parts) if (value.parentInstanceId && selected.has(value.parentInstanceId) && !selected.has(value.instanceId)) {
        selected.add(value.instanceId);
        changed = true;
      }
    }
  }
  return Object.freeze(profile.parts.filter((value) => selected.has(value.instanceId)).map((value) => value.instanceId));
}

export function validateProfile(profile: AnatomyProfileDefinition): void {
  const ids = new Set<string>();
  for (const value of profile.parts) {
    if (!value.instanceId || ids.has(value.instanceId)) throw new Error(`Anatomy profile ${profile.id} has a missing or duplicate instance ID: ${value.instanceId}`);
    ids.add(value.instanceId);
  }
  for (const value of profile.parts) if (value.parentInstanceId && !ids.has(value.parentInstanceId)) throw new Error(`Anatomy part ${value.instanceId} has unknown parent ${value.parentInstanceId}.`);
}

export function validateCanonicalSelectors(profile: AnatomyProfileDefinition, entries: readonly CanonicalInjuryEntry[]): void {
  for (const entry of entries) for (const effect of entry.effects) {
    if (effect.type === "anatomy" || effect.type === "quantityLoss") resolveAnatomySelector(profile, effect.selector);
  }
}

export function buildAnatomyProjection(
  profile: AnatomyProfileDefinition,
  sourceEffectRevision: number,
  contributions: readonly AppliedEffectContribution[],
): ActorAnatomyProjection {
  if (!Number.isInteger(sourceEffectRevision) || sourceEffectRevision < 0) throw new RangeError("Effect revision must be a non-negative integer.");
  validateProfile(profile);
  const states = Object.fromEntries(profile.parts.map((definition) => [definition.instanceId, initialState(definition)])) as Record<string, ActorBodyPartState>;
  for (const contribution of contributions) {
    if (contribution.lifecycle === "inactive") continue;
    const effect = contribution.effect.definition;
    if (effect.type !== "anatomy" && effect.type !== "quantityLoss") continue;
    const targetIds = contribution.effect.targetInstanceIds.length
      ? contribution.effect.targetInstanceIds
      : [...resolveAnatomySelector(profile, effect.selector)];
    for (const targetId of targetIds) {
      const state = states[targetId];
      if (!state) throw new Error(`Contribution ${contribution.id} targets unknown anatomy instance ${targetId}.`);
      applyEffect(state, effect, contribution);
    }
  }
  return deepFreeze({
    schemaVersion: ACTOR_ANATOMY_SCHEMA_VERSION,
    sourceEffectRevision,
    profileId: profile.id,
    parts: states,
    contributionIds: contributions.filter((value) => value.lifecycle !== "inactive").map((value) => value.id),
  });
}

function initialState(definition: AnatomyPartDefinition): ActorBodyPartState {
  return {
    instanceId: definition.instanceId,
    integrity: "intact",
    function: "functional",
    permanence: "temporary",
    replacement: { status: "none" },
    ...(definition.quantity === undefined ? {} : { quantity: { total: definition.quantity, present: definition.quantity, functional: definition.quantity, replaced: 0 } }),
    contributionIds: [],
  };
}

function applyEffect(state: ActorBodyPartState, effect: Extract<InjuryEffectDefinition, { type: "anatomy" | "quantityLoss" }>, contribution: AppliedEffectContribution): void {
  if (!state.contributionIds.includes(contribution.id)) state.contributionIds.push(contribution.id);
  if (effect.type === "quantityLoss") {
    if (contribution.effect.resolution === "legacyUnknown") return;
    const amount = Math.max(0, Math.floor(contribution.effect.resolvedQuantity ?? 0));
    if (!state.quantity) throw new Error(`Quantity loss ${contribution.id} targets non-quantity part ${state.instanceId}.`);
    state.quantity.present = Math.max(0, state.quantity.present - amount);
    state.quantity.functional = Math.min(state.quantity.functional, state.quantity.present);
    if (state.quantity.present === 0) state.integrity = "missing";
    if (state.quantity.functional === 0) state.function = "lost";
    if (effect.permanence === "permanent") state.permanence = "permanent";
    return;
  }
  if (effect.integrity === "missing" || (effect.integrity === "damaged" && state.integrity === "intact")) state.integrity = effect.integrity;
  if (effect.function === "lost" || (effect.function === "impaired" && state.function === "functional")) state.function = effect.function;
  if (effect.permanence === "permanent") state.permanence = "permanent";
  if (state.quantity) {
    if (effect.integrity === "missing") state.quantity.present = 0;
    if (effect.function === "lost" || effect.integrity === "missing") state.quantity.functional = 0;
  }
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) deepFreeze(nested);
    Object.freeze(value);
  }
  return value;
}
