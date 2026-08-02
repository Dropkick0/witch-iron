import type { GmHubProviderDescriptorV1, GmHubProviderId, GmHubTabId } from "@witch-iron/contracts";

const ENABLED: ReadonlyArray<[GmHubProviderId, GmHubTabId, string, Array<"actor" | "mob">, boolean]> = [
  ["condition.apply", "conditions", "Apply or Increase Condition", ["actor"], false],
  ["condition.reduce", "conditions", "Reduce Condition", ["actor"], false],
  ["condition.removeContribution", "conditions", "Remove Manual Contribution", ["actor"], false],
  ["condition.removeReversible", "conditions", "Remove Reversible Contributions", ["actor"], false],
  ["condition.acknowledgeInstruction", "conditions", "Acknowledge Instruction", ["actor"], false],
  ["effect.reconcile", "conditions", "Reconcile Effects", ["actor"], false],
  ["quarrel.opposed", "quarrels", "Opposed Quarrel", ["actor"], true],
  ["quarrel.fixedHits", "quarrels", "Quarrel versus Fixed Hits", ["actor"], true],
  ["harm.incomingDamage", "harm", "Resolve Incoming Damage", ["actor", "mob"], true],
  ["harm.finalNetDamage", "harm", "Apply Final Net Damage", ["actor", "mob"], true],
  ["harm.createCanonicalInjury", "harm", "Create Canonical Injury", ["actor"], false],
  ["wear.apply", "harm", "Apply Wear", ["actor"], false],
  ["wear.correct", "harm", "Correct Wear", ["actor"], true],
  ["mob.inspect", "harm", "Inspect Mob", ["mob"], false],
  ["mob.openRout", "harm", "Open Rout Checkpoint", ["mob"], false],
];

const DISABLED: ReadonlyArray<[GmHubProviderId, GmHubTabId, string, string]> = [
  ["condition.status", "conditions", "Statuses", "Structured status authoring is not defined."],
  ["condition.duration", "conditions", "Condition Durations", "Duration mechanics are not defined."],
  ["quarrel.customFormula", "quarrels", "Custom Dice Quarrel", "Non-percentile comparison and tie mechanics are unresolved."],
  ["harm.medicalAid", "medicine", "Medical Aid", "Use the revisioned Medicine workspace; generic batch execution is not legal."],
  ["harm.surgery", "medicine", "Surgery", "Use the revisioned Medicine workspace; generic batch execution is not legal."],
  ["harm.afterCare", "medicine", "After Care", "Use the active Treatment Case; generic batch execution is not legal."],
  ["harm.disease", "medicine", "Disease", "Use the canonical Disease Item and nightly medical commands."],
  ["wear.repair", "harm", "Repair", "Repair mechanics are unresolved."],
  ["world.travel", "world", "Travel", "World orchestration is deferred."],
  ["world.terrain", "world", "Terrain", "World orchestration is deferred."],
  ["world.storm", "world", "Storm", "World orchestration is deferred."],
  ["world.contact", "world", "Contact", "World orchestration is deferred."],
  ["campaign.season", "campaign", "Season", "Campaign procedures are deferred."],
  ["campaign.reward", "campaign", "Reward", "Campaign procedures are deferred."],
  ["campaign.advancement", "campaign", "Advancement", "Campaign procedures are deferred."],
  ["campaign.projectContribution", "campaign", "Project Contribution", "Campaign procedures are deferred."],
];

export function gmHubProcedureRegistry(): readonly GmHubProviderDescriptorV1[] {
  return Object.freeze([
    ...ENABLED.map(([id, tab, label, targetKinds, supportsGmOverride]) => descriptor(id, tab, label, targetKinds, true, undefined, supportsGmOverride)),
    ...DISABLED.map(([id, tab, label, reason]) => descriptor(id, tab, label, ["actor"], false, reason, false)),
  ]);
}

export function gmHubProvider(id: GmHubProviderId): GmHubProviderDescriptorV1 {
  const value = gmHubProcedureRegistry().find((descriptor) => descriptor.id === id);
  if (!value) throw new Error("GM_HUB_PROVIDER_UNKNOWN");
  return value;
}

function descriptor(
  id: GmHubProviderId,
  tab: GmHubTabId,
  label: string,
  targetKinds: Array<"actor" | "mob">,
  enabled: boolean,
  reason?: string,
  supportsGmOverride = false,
): GmHubProviderDescriptorV1 {
  return Object.freeze({
    id,
    version: 1,
    tab,
    label,
    targetKinds,
    availability: { enabled, ...(reason ? { reason } : {}) },
    inputSchemaId: `witch-iron.gm-hub.${id}.v1`,
    requiredApiVersion: "1.7.0",
    supportsAtomicBatch: enabled && !id.startsWith("mob."),
    supportsGmOverride,
  });
}
