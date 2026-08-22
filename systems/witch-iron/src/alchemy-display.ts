import type {
  AlchemyAutomationLevelV1,
  AlchemyDeliveryIdV1,
  AlchemyRecipeStatusV1,
  AlchemyUseWorkflowStatusV1,
  CraftingWorkflowStatusV1,
  AlchemyEffectNodeV1,
} from "@witch-iron/contracts";

const DELIVERY_LABELS: Record<AlchemyDeliveryIdV1, string> = {
  ingestSelf: "Drink it yourself",
  ingestTarget: "Give it to a willing target",
  applyToWound: "Apply to a wound",
  applyToWeapon: "Apply to a Weapon",
  contactTarget: "Touch a target",
  splashTarget: "Splash a target",
  throwPoint: "Throw at a point",
  applyToObject: "Apply to an object",
  applyToCorpse: "Apply to a corpse",
  feedCreature: "Feed a creature",
  environment: "Release into the environment",
  gmAdjudicated: "GM-adjudicated use",
};

const STATUS_LABELS: Record<AlchemyRecipeStatusV1 | CraftingWorkflowStatusV1 | AlchemyUseWorkflowStatusV1, string> = {
  draft: "Draft",
  submitted: "Awaiting GM review",
  approved: "Approved",
  rejected: "Returned for revision",
  archived: "Archived",
  needsConfiguration: "Needs configuration",
  designing: "Designing",
  awaitingApproval: "Awaiting approval",
  awaitingIngredients: "Choose ingredients",
  readyForWork: "Ready to begin work",
  workInProgress: "Work in progress",
  awaitingResearch: "Research refinement",
  awaitingTrade: "Trade refinement",
  readyToFinalize: "Ready to finish",
  completed: "Completed",
  cancelled: "Cancelled",
  compensated: "Compensated",
  needsRecovery: "Needs GM recovery",
  prepared: "Prepared",
  awaitingToxicity: "Toxicity Checks required",
  readyToApply: "Ready to apply",
  applying: "Applying effects",
  resolved: "Resolved",
};

const AUTOMATION_LABELS: Record<AlchemyAutomationLevelV1, string> = {
  automatic: "Automatically resolved",
  assisted: "Guided resolution",
  needsGmRuling: "GM ruling required",
};

const EFFECT_KIND_LABELS: Record<AlchemyEffectNodeV1["kind"], string> = {
  conditionAdjust: "Applies a Condition",
  statusAdjust: "Changes a status",
  checkAdjust: "Modifies Checks",
  attack: "Deals Damage",
  damageOrSoak: "Changes Damage or Soak",
  weaponOnNextHit: "Coats a Weapon",
  temporaryAction: "Grants an Action",
  temporaryWeapon: "Creates a temporary Weapon",
  speedAdjust: "Changes Speed",
  routAdjust: "Changes Rout",
  immunity: "Grants immunity",
  light: "Creates light",
  inventoryOutput: "Produces an Item",
  informationRequest: "Reveals information",
  objectInstruction: "Affects an object",
  delayedConsequence: "Delayed effect",
  gmInstruction: "GM resolution",
};

export function alchemyDeliveryLabel(id: AlchemyDeliveryIdV1): string {
  return DELIVERY_LABELS[id] ?? humanize(id);
}

export function alchemyStatusLabel(id: AlchemyRecipeStatusV1 | CraftingWorkflowStatusV1 | AlchemyUseWorkflowStatusV1): string {
  return STATUS_LABELS[id] ?? humanize(id);
}

export function alchemyAutomationLabel(id: AlchemyAutomationLevelV1): string {
  return AUTOMATION_LABELS[id] ?? humanize(id);
}

export function alchemyEffectKindLabel(id: AlchemyEffectNodeV1["kind"]): string {
  return EFFECT_KIND_LABELS[id] ?? humanize(id);
}

export function alchemyDurationLabel(value: Readonly<{ kind: string; formula?: string }>): string {
  if (value.kind === "instant") return "Instant";
  if (value.kind === "untilNextHit") return "Until the next Hit";
  if (value.kind === "untilDawn") return "Until dawn";
  if (value.kind === "permanent") return "Permanent";
  return `${value.formula ?? "Declared"} ${humanize(value.kind)}`;
}

export function humanize(value: string): string {
  return value.replace(/([a-z0-9])([A-Z])/gu, "$1 $2").replace(/[._:-]+/gu, " ")
    .replace(/\b\w/gu, (letter) => letter.toUpperCase());
}
