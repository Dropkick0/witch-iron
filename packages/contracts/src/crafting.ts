export const CRAFTING_WORLD_STATE_SCHEMA_VERSION = 1 as const;
export const CRAFTING_WORKFLOW_SCHEMA_VERSION = 1 as const;
export const ALCHEMY_RECIPE_SCHEMA_VERSION = 1 as const;
export const ALCHEMY_USE_WORKFLOW_SCHEMA_VERSION = 1 as const;
export const ALCHEMY_CONTENT_REGISTRY_VERSION = "2.0.0" as const;

export const ALCHEMY_EFFECT_RANKS = [1, 3, 5, 8] as const;
export type AlchemyEffectRankV1 = typeof ALCHEMY_EFFECT_RANKS[number];

export const ALCHEMY_ESSENCE_IDS = [
  "bygorr", "corvis", "dominus", "furnos", "minera", "nox", "thonjun", "ynir",
] as const;
export type AlchemyEssenceIdV1 = typeof ALCHEMY_ESSENCE_IDS[number];

export type AlchemyAutomationLevelV1 = "automatic" | "assisted" | "needsGmRuling";
export type AlchemyRecipeStatusV1 = "draft" | "submitted" | "approved" | "rejected" | "archived" | "needsConfiguration";
export type CraftingWorkflowStatusV1 =
  | "designing" | "awaitingApproval" | "awaitingIngredients" | "readyForWork" | "workInProgress"
  | "awaitingResearch" | "awaitingTrade" | "readyToFinalize" | "completed" | "cancelled"
  | "compensated" | "needsRecovery";
export type AlchemyUseWorkflowStatusV1 =
  | "prepared" | "awaitingToxicity" | "readyToApply" | "applying" | "resolved" | "cancelled"
  | "compensated" | "needsRecovery";

export type AlchemyDeliveryIdV1 =
  | "ingestSelf" | "ingestTarget" | "applyToWound" | "applyToWeapon" | "contactTarget"
  | "splashTarget" | "throwPoint" | "applyToObject" | "applyToCorpse" | "feedCreature"
  | "environment" | "gmAdjudicated";

export type AlchemyDurationV1 =
  | Readonly<{ kind: "instant" }>
  | Readonly<{ kind: "rounds"; formula: string }>
  | Readonly<{ kind: "untilNextHit" }>
  | Readonly<{ kind: "untilDawn" }>
  | Readonly<{ kind: "minutes" | "hours" | "days"; formula: string }>
  | Readonly<{ kind: "permanent"; explicit: true }>;

export type AlchemyEffectNodeV1 = Readonly<{
  nodeId: string;
  automation: AlchemyAutomationLevelV1;
  duration: AlchemyDurationV1;
  publicText: string;
  gmText?: string;
}> & (
  | Readonly<{ kind: "conditionAdjust"; conditionId: string; amountFormula: string; operation: "apply" | "remove" | "suppress" }>
  | Readonly<{ kind: "statusAdjust"; statusId: string; operation: "apply" | "remove" | "suppress" }>
  | Readonly<{ kind: "checkAdjust"; hitsDelta?: number; percentDelta?: number; tags?: readonly string[] }>
  | Readonly<{ kind: "attack"; damageFormula?: string; tags?: readonly string[] }>
  | Readonly<{ kind: "damageOrSoak"; statistic: "damage" | "soak"; amountFormula: string }>
  | Readonly<{ kind: "weaponOnNextHit"; conditionId?: string; rating?: number; damageFormula?: string }>
  | Readonly<{ kind: "temporaryAction"; actionId: string }>
  | Readonly<{ kind: "temporaryWeapon"; name: string; damageFormula: string; qualities?: readonly string[] }>
  | Readonly<{ kind: "speedAdjust"; multiplier?: number; flatDelta?: number }>
  | Readonly<{ kind: "routAdjust"; operation: "prevent" | "trigger" | "modify"; hitsDelta?: number }>
  | Readonly<{ kind: "immunity"; immunityId: string }>
  | Readonly<{ kind: "light"; radiusFeet: number }>
  | Readonly<{ kind: "inventoryOutput"; catalogId?: string; name: string; quantityFormula: string }>
  | Readonly<{ kind: "informationRequest"; prompt: string }>
  | Readonly<{ kind: "objectInstruction"; instruction: string }>
  | Readonly<{ kind: "delayedConsequence"; trigger: string; consequence: string }>
  | Readonly<{ kind: "gmInstruction"; instruction: string }>
);

export interface AlchemyEssenceDefinitionV1 {
  id: AlchemyEssenceIdV1;
  name: string;
  identity: string;
  sourceLocator: string;
  contentHash: string;
}

export interface AlchemyRankedEffectDefinitionV1 {
  id: string;
  essenceId: AlchemyEssenceIdV1;
  rank: AlchemyEffectRankV1;
  name: string;
  ingredientId: string;
  ingredientName: string;
  ingredientPriceSilver: number;
  deliveryIds: readonly AlchemyDeliveryIdV1[];
  automation: AlchemyAutomationLevelV1;
  description: string;
  effects: readonly AlchemyEffectNodeV1[];
  baseRangeFeet?: number;
  baseAreaRadiusFeet?: number;
  sourceLocator: string;
  contentHash: string;
}

export interface AlchemyGeneralEffectDefinitionV1 {
  id: string;
  toxicityDelta: 2 | 4 | 6 | 8 | 10;
  ingredientCostSilver: 10 | 50 | 100 | 250 | 500;
  extraDoses: 1 | 2 | 3 | 4 | 5;
  duration: "d6 rounds" | "d6 minutes" | "d6 x 10 minutes" | "d6 hours" | "d6 days";
  range: "30 ft" | "60 ft" | "90 ft" | "120 ft" | "1/2 mile";
  area: "5 ft" | "10 ft" | "20 ft" | "40 ft" | "80 ft";
  sourceLocator: string;
  contentHash: string;
}

export interface AlchemyEffectStrengthDefinitionV1 {
  id: string;
  rank: AlchemyEffectRankV1;
  quarrelHits: 2 | 4 | 6 | 8;
  ratedCondition: 1 | 2 | 4 | 6;
  directDamageDice: "2d6" | "3d6" | "4d6" | "5d6";
  damageOrSoak: 2 | 4 | 6 | 8;
  sourceLocator: string;
  contentHash: string;
}

export interface AlchemyCommonConcoctionDefinitionV1 {
  id: string;
  name: string;
  encumbrance: number;
  priceSilver: number;
  toxicity: number;
  deliveryIds: readonly AlchemyDeliveryIdV1[];
  automation: AlchemyAutomationLevelV1;
  description: string;
  effects: readonly AlchemyEffectNodeV1[];
  sourceLocator: string;
  contentHash: string;
}

export interface AlchemistTalentDefinitionV1 {
  id: "devils-brew" | "rapid-alchemy" | "alchemic-graft" | "hidden-stockpile" | "precise-dilution";
  name: string;
  support: "supported" | "registeredInert";
  description: string;
  failClosedReason?: string;
  sourceLocator: string;
  contentHash: string;
}

export interface AlchemyContentRegistryV1 {
  registryVersion: typeof ALCHEMY_CONTENT_REGISTRY_VERSION;
  essences: readonly AlchemyEssenceDefinitionV1[];
  rankedEffects: readonly AlchemyRankedEffectDefinitionV1[];
  generalEffects: readonly AlchemyGeneralEffectDefinitionV1[];
  effectStrengths: readonly AlchemyEffectStrengthDefinitionV1[];
  commonConcoctions: readonly AlchemyCommonConcoctionDefinitionV1[];
  talents: readonly AlchemistTalentDefinitionV1[];
}

export type AlchemyIngredientSourceV1 =
  | Readonly<{ kind: "silver"; amount: number }>
  | Readonly<{ kind: "exactItem"; actorUuid: string; itemId: string; itemUuid: string; itemRevision: number; quantity: number }>
  | Readonly<{ kind: "gmAttestation"; userId: string; note: string }>;

export interface AlchemyRecipeGeneralEffectsV1 {
  extraDosesToxicity: number;
  durationToxicity: number;
  rangeToxicity: number;
  areaToxicity: number;
}

export interface AlchemyRecipeV1 {
  schemaVersion: typeof ALCHEMY_RECIPE_SCHEMA_VERSION;
  recipeId: string;
  revision: number;
  ownerActorUuid: string;
  name: string;
  status: AlchemyRecipeStatusV1;
  essenceId: AlchemyEssenceIdV1;
  rankedEffectId: string;
  customEffect?: Readonly<{
    description: string;
    effectFamily: "quarrel" | "condition" | "damage" | "damageOrSoak" | "other";
    typedValue: string;
    automation: AlchemyAutomationLevelV1;
    effects: readonly AlchemyEffectNodeV1[];
  }>;
  effectRank: AlchemyEffectRankV1;
  deliveryId: AlchemyDeliveryIdV1;
  generalEffects: AlchemyRecipeGeneralEffectsV1;
  includesSourceToken: boolean;
  crudeToxicity: number;
  workWeeks: number;
  approvalRequired: boolean;
  approvedByUserId?: string;
  approvedAt?: number;
  rejectionReason?: string;
  sourceRecipeId?: string;
  preciseDilution: boolean;
  exactFinalToxicity?: number;
  createdByUserId: string;
  createdAt: number;
  updatedAt: number;
  archivedAt?: number;
  publicNote?: string;
  gmAuditNote?: string;
}

export interface CraftingResolutionLocatorV1 {
  resolutionId: string;
  revision: number;
  totalHits: number;
  outcome: "critical" | "success" | "failure" | "fumble";
}

export interface AlchemyIngredientCommitV1 {
  commitId: string;
  sources: readonly AlchemyIngredientSourceV1[];
  totalSilverValue: number;
  committedAt: number;
  committedByUserId: string;
  inventoryReceiptIds: readonly string[];
}

export interface CraftingWorkAttestationV1 {
  attestationId: string;
  kind: "seasonalAction" | "gmTimeAttestation" | "rapidAlchemy" | "preciseDilution";
  weeks: number;
  sourceId?: string;
  /** Structured authority reason for GM time or Precise Dilution attestations. */
  reason?: string;
  stressApplied?: number;
  userId: string;
  timestamp: number;
  note?: string;
}

export interface ConcoctionBatchProvenanceV1 {
  batchId: string;
  recipeId: string;
  recipeRevision: number;
  workflowId: string;
  craftingReceiptId: string;
  crafterActorUuid: string;
  createdAt: number;
  finalToxicity: number;
  doseCount: number;
}

export interface AlchemyConcoctionItemDataV1 {
  alchemySchemaVersion: 1;
  registryVersion: typeof ALCHEMY_CONTENT_REGISTRY_VERSION;
  configurationStatus: "configured" | "needsConfiguration";
  recipeId?: string;
  recipeRevision?: number;
  batch?: ConcoctionBatchProvenanceV1;
  deliveryIds: readonly AlchemyDeliveryIdV1[];
  defaultDeliveryId?: AlchemyDeliveryIdV1;
  automation: AlchemyAutomationLevelV1;
  effects: readonly AlchemyEffectNodeV1[];
  rangeFeet?: number;
  areaRadiusFeet?: number;
  includesSourceToken?: boolean;
  useNotes: readonly string[];
}

export interface CraftingWorkflowV1 {
  schemaVersion: typeof CRAFTING_WORKFLOW_SCHEMA_VERSION;
  workflowId: string;
  revision: number;
  status: CraftingWorkflowStatusV1;
  recipeId: string;
  recipeRevision: number;
  crafterActorUuid: string;
  startedByUserId: string;
  startedAt: number;
  ingredientCommit?: AlchemyIngredientCommitV1;
  workRequiredWeeks: number;
  workCompletedWeeks: number;
  /** Exact-copy mode selected when this workflow began. It never mutates the source recipe. */
  preciseDilution: boolean;
  workAttestations: readonly CraftingWorkAttestationV1[];
  researchResolution?: CraftingResolutionLocatorV1;
  tradeResolution?: CraftingResolutionLocatorV1;
  talentToxicityReduction: number;
  finalToxicity?: number;
  output?: ConcoctionBatchProvenanceV1;
  cancellationReason?: string;
  recoveryReason?: string;
}

export interface AlchemyUseTargetBranchV1 {
  branchId: string;
  tokenUuid?: string;
  actorUuid?: string;
  tokenName?: string;
  actorName?: string;
  hidden: boolean;
  status: "pending" | "awaitingToxicity" | "ready" | "resolved" | "failed" | "cancelled" | "needsRecovery";
  toxicityResolution?: CraftingResolutionLocatorV1;
  toxicityOutcome?: "victory" | "victoryAtCost" | "failure" | "bypassed";
  effectReceiptIds: readonly string[];
  corruptionApplied: number;
  result?: Readonly<Record<string, unknown>>;
}

export interface AlchemyUseRandomReceiptV1 {
  receiptId: string;
  purpose: string;
  formula: string;
  results: readonly number[];
  total: number;
}

export interface AlchemyUseWorkflowV1 {
  schemaVersion: typeof ALCHEMY_USE_WORKFLOW_SCHEMA_VERSION;
  workflowId: string;
  revision: number;
  status: AlchemyUseWorkflowStatusV1;
  sourceActorUuid: string;
  sourceTokenUuid?: string;
  sourceItemId: string;
  sourceItemUuid: string;
  sourceItemRevision: number;
  batch: ConcoctionBatchProvenanceV1;
  recipeId: string;
  deliveryId: AlchemyDeliveryIdV1;
  automation: AlchemyAutomationLevelV1;
  effectSnapshot: readonly AlchemyEffectNodeV1[];
  targetItemUuid?: string;
  startedByUserId: string;
  startedAt: number;
  doseConsumed: boolean;
  targetBranches: readonly AlchemyUseTargetBranchV1[];
  randomReceipts: readonly AlchemyUseRandomReceiptV1[];
  effectReceiptIds: readonly string[];
  cancellationReason?: string;
  recoveryReason?: string;
}

export interface CraftingEventV1 {
  eventId: string;
  schemaVersion: typeof CRAFTING_WORLD_STATE_SCHEMA_VERSION;
  type: string;
  revisionBefore: number;
  revisionAfter: number;
  commandId: string;
  userId: string;
  timestamp: number;
  payload: Readonly<Record<string, unknown>>;
}

export interface CraftingCommandReceiptV1 {
  receiptId: string;
  commandId: string;
  commandType: CraftingCommandKindV1;
  payloadHash: string;
  previousRevision: number;
  resultingRevision: number;
  status: "prepared" | "completed" | "compensated" | "needsRecovery";
  createdAt: number;
  completedAt?: number;
  eventIds: readonly string[];
  result?: Readonly<Record<string, unknown>>;
  compensationResult?: Readonly<Record<string, unknown>>;
}

export interface CraftingRecoveryCaseV1 {
  recoveryId: string;
  commandId: string;
  workflowId?: string;
  useWorkflowId?: string;
  reason: string;
  status: "open" | "resolved";
  createdAt: number;
  resolvedAt?: number;
  resolvedByUserId?: string;
}

export interface CraftingCorrectionV1 {
  correctionId: string;
  targetKind: "recipe" | "workflow" | "useWorkflow" | "effect" | "world";
  targetId: string;
  reason: string;
  note?: string;
  priorRevision: number;
  correctedByUserId: string;
  correctedAt: number;
}

export interface CraftingWorldStateV1 {
  schemaVersion: typeof CRAFTING_WORLD_STATE_SCHEMA_VERSION;
  registryVersion: typeof ALCHEMY_CONTENT_REGISTRY_VERSION;
  revision: number;
  recipes: readonly AlchemyRecipeV1[];
  workflows: readonly CraftingWorkflowV1[];
  useWorkflows: readonly AlchemyUseWorkflowV1[];
  events: readonly CraftingEventV1[];
  receipts: readonly CraftingCommandReceiptV1[];
  recoveryCases: readonly CraftingRecoveryCaseV1[];
  corrections: readonly CraftingCorrectionV1[];
  migrationReceipts: readonly CraftingCommandReceiptV1[];
}

export type CraftingCommandKindV1 =
  | "crafting.alchemy.recipe.create" | "crafting.alchemy.recipe.amend" | "crafting.alchemy.recipe.submit"
  | "crafting.alchemy.recipe.approve" | "crafting.alchemy.recipe.reject" | "crafting.alchemy.recipe.archive"
  | "crafting.alchemy.workflow.start" | "crafting.alchemy.ingredients.commit" | "crafting.alchemy.work.begin"
  | "crafting.alchemy.work.attestComplete" | "crafting.alchemy.refinement.research"
  | "crafting.alchemy.refinement.trade" | "crafting.alchemy.workflow.finalize"
  | "crafting.alchemy.workflow.cancel" | "crafting.alchemy.workflow.recover"
  | "alchemy.use.start" | "alchemy.use.toxicity.resolve" | "alchemy.use.effect.commit"
  | "alchemy.use.cancel" | "alchemy.use.recover" | "alchemy.effect.expire" | "alchemy.gm.correct";

export interface CraftingCommandEnvelopeV1 {
  schemaVersion: 1;
  commandId: string;
  type: CraftingCommandKindV1;
  expectedRevision: number;
  expectedActorRevision?: number;
  expectedItemRevision?: number;
  expectedRecipeRevision?: number;
  expectedWorkflowRevision?: number;
  expectedUseWorkflowRevision?: number;
  userId: string;
  actorUuid?: string;
  recipeId?: string;
  workflowId?: string;
  useWorkflowId?: string;
  payload: Readonly<Record<string, unknown>>;
}

export interface AlchemyActorProjectionV1 {
  actorUuid: string;
  /** Current authoritative Crafting world revision for command preconditions. */
  worldRevision: number;
  readyToUse: readonly Readonly<{ itemId: string; name: string; quantity: number; toxicity: number; batchId?: string; legalActions: readonly string[] }>[];
  activeWork: readonly Readonly<CraftingWorkflowV1>[];
  activeUses: readonly Readonly<AlchemyUseWorkflowV1>[];
  activeEffects: readonly Readonly<{ receiptId: string; label: string; status: "active"; createdAt: number; legalActions: readonly string[] }>[];
  recipes: readonly Readonly<AlchemyRecipeV1>[];
  history: readonly Readonly<{ id: string; label: string; status: string; timestamp: number }>[];
  legalActions: readonly string[];
}

export interface AlchemyRecipePreviewV1 {
  valid: boolean;
  reasons: readonly string[];
  crudeToxicity: number;
  workWeeks: number;
  doseCount: number;
  ingredientCostSilver: number;
  automation: AlchemyAutomationLevelV1;
}

export interface AlchemyUsePreviewV1 {
  valid: boolean;
  reasons: readonly string[];
  toxicity: number;
  requiresToxicityQuarrel: boolean;
  deliveryId: AlchemyDeliveryIdV1;
  targets: readonly Readonly<{ tokenUuid?: string; actorUuid?: string; label: string; redacted: boolean }>[];
  legalActions: readonly string[];
}

export interface WitchIronCraftingApiV1 {
  getRegistry(): Readonly<AlchemyContentRegistryV1>;
  getLegalActions(subject: Readonly<{ actorUuid?: string; recipeId?: string; workflowId?: string; useWorkflowId?: string }>): Promise<readonly string[]>;
  getRecipes(actorUuid?: string): Promise<readonly Readonly<AlchemyRecipeV1>[]>;
  getWorkflow(workflowId: string): Promise<Readonly<CraftingWorkflowV1 | AlchemyUseWorkflowV1> | undefined>;
  getActorAlchemy(actorUuid: string): Promise<Readonly<AlchemyActorProjectionV1>>;
  previewRecipe(input: Readonly<Record<string, unknown>>): Promise<Readonly<AlchemyRecipePreviewV1>>;
  previewUse(input: Readonly<Record<string, unknown>>): Promise<Readonly<AlchemyUsePreviewV1>>;
  execute(command: CraftingCommandEnvelopeV1): Promise<Readonly<CraftingCommandReceiptV1>>;
}
