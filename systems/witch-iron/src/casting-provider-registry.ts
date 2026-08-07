export type CastingProviderTreatment = "integrated" | "ratingOnly" | "referenceOnly" | "failClosed";

export interface CastingProviderDefinition {
  readonly id: string;
  readonly label: string;
  readonly treatment: CastingProviderTreatment;
  readonly capabilities: readonly string[];
  readonly reason?: string;
}

export const CASTING_PROVIDER_REGISTRY: readonly CastingProviderDefinition[] = deepFreeze([
  provider("talent.true-devotion", "True Devotion", "integrated", ["rating", "affiliation", "memorization", "spontaneous"]),
  provider("talent.mastering-wickedness", "Mastering Wickedness", "integrated", ["rating", "affiliation", "memorization", "spontaneous"]),
  provider("talent.all-encompassing", "All-Encompassing Devotion", "integrated", ["rating", "allFaces", "spontaneous", "memorizationForbidden"]),
  provider("talent.battle-prayers", "Battle Prayers", "integrated", ["rating", "affiliation", "memorization", "noRollHook", "spontaneousForbidden"]),
  provider("talent.wicked-expertise", "Wicked Expertise", "integrated", ["rating", "affiliation", "memorization", "spontaneousForbidden"]),
  provider("talent.natures-conduit", "Nature's Conduit", "integrated", ["rating", "dualAffiliation", "memorization", "spontaneous"]),
  provider("talent.void-gift", "The Void's Gift", "integrated", ["rating", "foulAffiliation", "memorization", "spontaneous", "corruptionCost"]),
  provider("talent.anointment", "Anointment", "integrated", ["targetMark", "rootDieReroll"]),
  provider("talent.blessed-gift", "Blessed Gift", "integrated", ["prosthesisContribution"]),
  provider("talent.mad-enlightenment", "Mad Enlightenment", "integrated", ["conditionContribution"]),
  provider("talent.circle-of-power", "Circle of Power", "integrated", ["sceneArea", "rootDieReroll"]),
  provider("talent.fueled-by-corruption", "Fueled by Corruption", "integrated", ["corruptionContribution"]),
  provider("talent.wicked-sense", "Wicked Sense", "integrated", ["backlashSuppression", "sessionReset"]),
  provider("trapping.lodestone-splinter", "Lodestone Splinter", "integrated", ["inventoryConsumption", "extraRootDie", "corruptionCost"]),
  provider("trapping.lodestone-chunk", "Lodestone Chunk", "integrated", ["inventoryConsumption", "duration", "ratingMultiplier", "corruptionRoll", "nonStacking"]),
  ...["holy-sustenance", "spirit-walker", "baneful-weapon", "divine-guardian", "natures-flesh", "beast-companion", "arcane-fusion", "spellweaver", "permanence", "sacrifice"].map((id) => provider(`talent.${id}`, label(id), "ratingOnly", ["rating"], "Only the explicit +1 Magick/Faith contribution is active in 1.9.0.")),
  provider("talent.insidious-insights", "Insidious Insights", "referenceOnly", [], "Seasonal authoring execution is deferred."),
  provider("talent.rapid-spellwright", "Rapid Spellwright", "referenceOnly", [], "Seasonal authoring execution is deferred."),
  provider("talent.crystal-sensorium", "Crystal Sensorium", "failClosed", [], "Advanced storage execution requires its owning system."),
  provider("talent.divine-intervention", "Divine Intervention", "failClosed", [], "A divine request is not a normal +45 cast."),
  provider("talent.souls", "Souls", "failClosed", [], "The Soul ledger is not authoritative."),
  provider("talent.null-brand", "Null Brand", "referenceOnly", [], "Null Rating authority is deferred."),
  provider("talent.quietus-field", "Quietus Field", "referenceOnly", [], "Null Rating authority is deferred."),
  provider("talent.godache-presence", "Godache Presence", "referenceOnly", [], "Null Rating authority is deferred."),
  provider("talent.dark-conduit", "Dark Conduit", "referenceOnly", [], "The owning transformation system is deferred."),
  provider("provider.artifact-stage", "Artifact Stage abilities", "referenceOnly", [], "The owning transformation system is deferred."),
]);

export function castingProvider(id: string): CastingProviderDefinition | undefined { return CASTING_PROVIDER_REGISTRY.find((entry) => entry.id === id); }

function provider(id: string, labelValue: string, treatment: CastingProviderTreatment, capabilities: readonly string[], reason?: string): CastingProviderDefinition { return { id, label: labelValue, treatment, capabilities, ...(reason ? { reason } : {}) }; }
function label(value: string): string { return value.split("-").map((part) => part[0]!.toUpperCase() + part.slice(1)).join(" "); }
function deepFreeze<T>(value: T): T { if (value && typeof value === "object" && !Object.isFrozen(value)) { Object.freeze(value); for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child); } return value; }
