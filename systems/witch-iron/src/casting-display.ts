import { FACE_REGISTRY, WIND_REGISTRY } from "@witch-iron/rules";

const AFFILIATIONS = new Map<string, string>(
  [...WIND_REGISTRY, ...FACE_REGISTRY].map((entry) => [entry.id, entry.name]),
);

const DISPLAY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  approved: "Approved",
  proposed: "Awaiting approval",
  draft: "Draft",
  archived: "Archived",
  rejected: "Rejected",
  ratedCondition: "Applies a Condition",
  directDamage: "Deals Damage",
  narrativeOnly: "Narrative Effect",
  quarrelRequest: "Requires a Quarrel",
  automatic: "Applies automatically",
  gmInput: "GM resolves",
  externalContent: "External content",
  unsupported: "Not automated",
  onEffect: "When applied",
  onSuccess: "On success",
  onFailure: "On failure",
});

export function castingAffiliationLabel(id: string | undefined): string {
  if (!id) return "Not configured";
  return AFFILIATIONS.get(id) ?? "Unknown Wind or Face";
}

export function castingDisplayLabel(value: string | undefined): string {
  if (!value) return "Not specified";
  return DISPLAY_LABELS[value] ?? value
    .replace(/[._-]+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export function castingSourceLabel(value: string | undefined): string {
  if (!value) return "Source not listed";
  return value
    .split("/")
    .map((part) => part.trim().replace(/^#{1,6}\s*/, ""))
    .filter(Boolean)
    .join(" · ");
}

export function castingTimedEffectLabel(effectNodeId: string | undefined): string {
  if (!effectNodeId) return "Timed Casting effect";
  if (effectNodeId.includes("lodestoneChunk")) return "Lodestone empowerment";
  if (effectNodeId.includes("circleOfPower")) return "Circle of Power";
  if (effectNodeId.includes("anointment")) return "Anointment";
  return "Timed Casting effect";
}
