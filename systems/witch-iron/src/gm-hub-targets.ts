import type {
  GmHubResolvedTargetV1,
  GmHubSavedGroupV1,
  GmHubTargetQueryV1,
  LineStateV1,
} from "@witch-iron/contracts";
import { normalizeLineState } from "./line-state.ts";
import { normalizeMobState } from "./mob-state.ts";

export interface GmHubTargetActor {
  uuid: string; name: string; type?: string; img?: string; system: Record<string, any>;
}
export interface GmHubTargetToken {
  uuid: string; actor?: GmHubTargetActor | null; scene?: { uuid: string } | null; document?: { actorLink?: boolean };
}
export interface GmHubTargetEnvironment {
  actors(): Iterable<GmHubTargetActor>;
  tokens(sceneUuid?: string): Iterable<GmHubTargetToken>;
  resolveActor(uuid: string): Promise<GmHubTargetActor | null>;
  resolveToken(uuid: string): Promise<GmHubTargetToken | null>;
  savedGroups(): readonly GmHubSavedGroupV1[];
}
export interface GmHubTargetResolution {
  eligible: GmHubResolvedTargetV1[];
  exclusions: Array<{ reference: string; reason: string }>;
  randomSelectionRequiresPreparedPreview: boolean;
}

export async function resolveGmHubTargets(query: GmHubTargetQueryV1, environment: GmHubTargetEnvironment): Promise<GmHubTargetResolution> {
  if (query.schemaVersion !== 1) throw new Error("GM_HUB_TARGET_SCHEMA_UNSUPPORTED");
  const exclusions: Array<{ reference: string; reason: string }> = [];
  const candidates: Array<{ actor: GmHubTargetActor; token?: GmHubTargetToken }> = [];
  const pcMode = query.mode === "chosenPlayerCharacters" || query.mode === "randomPlayerCharacters" || query.mode === "allPlayerCharacters";

  if (query.mode === "selectedTokens") {
    for (const uuid of query.tokenUuids ?? []) {
      const token = await environment.resolveToken(uuid);
      if (!token?.actor) exclusions.push({ reference: uuid, reason: "Token or Actor no longer exists." });
      else candidates.push({ actor: token.actor, token });
    }
  } else if (query.mode === "chosenActors") {
    for (const uuid of query.actorUuids ?? []) {
      const actor = await environment.resolveActor(uuid);
      if (!actor) exclusions.push({ reference: uuid, reason: "Actor no longer exists." });
      else candidates.push({ actor });
    }
  } else if (query.mode === "sceneActors") {
    for (const token of environment.tokens(query.sceneUuid)) if (token.actor) candidates.push({ actor: token.actor, token });
  } else if (query.mode === "savedGroup") {
    const group = environment.savedGroups().find((entry) => entry.groupId === query.savedGroupId);
    if (!group) exclusions.push({ reference: query.savedGroupId ?? "", reason: "Saved group no longer exists." });
    else for (const reference of group.targets) {
      if (reference.tokenUuid) {
        const token = await environment.resolveToken(reference.tokenUuid);
        if (!token?.actor) exclusions.push({ reference: reference.tokenUuid, reason: "Saved Token no longer exists." });
        else candidates.push({ actor: token.actor, token });
      } else {
        const actor = await environment.resolveActor(reference.actorUuid);
        if (!actor) exclusions.push({ reference: reference.actorUuid, reason: "Saved Actor no longer exists." });
        else candidates.push({ actor });
      }
    }
  } else if (pcMode) {
    const membership = activeLineMemberships(environment.actors(), query.filters.lineActorUuids);
    const chosen = new Set(query.actorUuids ?? []);
    for (const [actorUuid] of membership) {
      if (query.mode === "chosenPlayerCharacters" && !chosen.has(actorUuid)) continue;
      const actor = await environment.resolveActor(actorUuid);
      if (!actor) exclusions.push({ reference: actorUuid, reason: "Active Line member Actor no longer exists." });
      else candidates.push({ actor });
    }
  }

  const memberships = allLineMemberships(environment.actors());
  const deduped = new Map<string, GmHubResolvedTargetV1>();
  for (const candidate of candidates) {
    const actor = candidate.actor;
    const token = candidate.token;
    const linked = token ? token.document?.actorLink === true : true;
    const synthetic = Boolean(token && !linked);
    const dedupeKey = synthetic ? token!.uuid : actor.uuid;
    const memberOf = memberships.get(actor.uuid) ?? [];
    const mob = mobEnabled(actor);
    const rejection = filterRejection(actor, mob, memberOf, query);
    if (rejection) {
      exclusions.push({ reference: token?.uuid ?? actor.uuid, reason: rejection });
      continue;
    }
    deduped.set(dedupeKey, {
      targetId: opaqueId(synthetic ? `token:${token!.uuid}:actor:${actor.uuid}` : `actor:${actor.uuid}`),
      actorUuid: actor.uuid,
      ...(token ? { tokenUuid: token.uuid, ...(token.scene?.uuid ? { sceneUuid: token.scene.uuid } : {}) } : {}),
      actorName: actor.name,
      actorType: actor.type ?? "unknown",
      ...(actor.img ? { portrait: actor.img } : {}),
      linked,
      synthetic,
      mob,
      lineMemberships: memberOf,
      sourceRevision: sourceRevision(actor),
    });
  }
  const eligible = [...deduped.values()].sort((a, b) => a.targetId.localeCompare(b.targetId));
  if (pcMode && eligible.length === 0) exclusions.push({ reference: query.mode, reason: "No configured Line has an eligible active member." });
  return { eligible, exclusions, randomSelectionRequiresPreparedPreview: query.mode === "randomPlayerCharacters" };
}

export function sampleGmHubTargets(
  eligible: readonly GmHubResolvedTargetV1[],
  count: number,
  random: () => number,
): { selected: GmHubResolvedTargetV1[]; rolls: number[] } {
  if (!Number.isInteger(count) || count < 1 || count > eligible.length) throw new Error("GM_HUB_RANDOM_COUNT_INVALID");
  const pool = [...eligible];
  const selected: GmHubResolvedTargetV1[] = [];
  const rolls: number[] = [];
  while (selected.length < count) {
    const roll = random();
    if (!Number.isFinite(roll) || roll < 0 || roll >= 1) throw new Error("GM_HUB_RANDOM_SOURCE_INVALID");
    rolls.push(roll);
    selected.push(pool.splice(Math.floor(roll * pool.length), 1)[0]!);
  }
  return { selected, rolls };
}

function activeLineMemberships(actors: Iterable<GmHubTargetActor>, restrict?: readonly string[]): Map<string, Array<{ lineActorUuid: string; memberId: string }>> {
  const all = allLineMemberships(actors, restrict);
  const active = new Map<string, Array<{ lineActorUuid: string; memberId: string }>>();
  for (const actor of actors) {
    if (actor.type !== "line" || (restrict?.length && !restrict.includes(actor.uuid))) continue;
    const state = normalizeLineState(actor.system.state, actor.uuid);
    if (state.needsConfiguration || state.setup.status !== "complete") continue;
    for (const member of state.members.filter((entry) => entry.lifecycle === "active" && entry.actorUuid)) {
      active.set(member.actorUuid!, all.get(member.actorUuid!) ?? []);
    }
  }
  return active;
}

function allLineMemberships(actors: Iterable<GmHubTargetActor>, restrict?: readonly string[]): Map<string, Array<{ lineActorUuid: string; memberId: string }>> {
  const result = new Map<string, Array<{ lineActorUuid: string; memberId: string }>>();
  for (const actor of actors) {
    if (actor.type !== "line" || (restrict?.length && !restrict.includes(actor.uuid))) continue;
    let state: LineStateV1;
    try { state = normalizeLineState(actor.system.state, actor.uuid); } catch { continue; }
    for (const member of state.members) if (member.actorUuid) {
      const values = result.get(member.actorUuid) ?? [];
      values.push({ lineActorUuid: actor.uuid, memberId: member.memberId });
      result.set(member.actorUuid, values);
    }
  }
  return result;
}

function mobEnabled(actor: GmHubTargetActor): boolean {
  if (!actor.system.mob) return false;
  try { return normalizeMobState(actor.system.mob, actor.uuid).enabled; } catch { return false; }
}

function filterRejection(
  actor: GmHubTargetActor,
  mob: boolean,
  memberships: Array<{ lineActorUuid: string; memberId: string }>,
  query: GmHubTargetQueryV1,
): string | undefined {
  const filters = query.filters;
  if (filters.actorTypes?.length && !filters.actorTypes.includes(actor.type ?? "")) return "Actor type is excluded.";
  if (filters.mob === "exclude" && mob) return "Mobs are excluded.";
  if (filters.mob === "only" && !mob) return "Only Mobs are eligible.";
  if (filters.includeActorUuids?.length && !filters.includeActorUuids.includes(actor.uuid)) return "Actor is not included.";
  if (filters.excludeActorUuids?.includes(actor.uuid)) return "Actor is explicitly excluded.";
  if (filters.lineActorUuids?.length && !memberships.some((value) => filters.lineActorUuids!.includes(value.lineActorUuid))) return "Actor is not a member of the selected Line.";
  if (filters.hasCondition) {
    const present = (actor.system.conditions ?? []).some((value: { id?: string }) => value.id === filters.hasCondition!.conditionId);
    if (present !== filters.hasCondition.present) return "Actor does not match the Condition filter.";
  }
  if (filters.actorState) return "Actor-state filters are unavailable because no certified structured source exists.";
  return undefined;
}

function sourceRevision(actor: GmHubTargetActor): string {
  const mechanical = mechanicalValue({
    system: actor.system,
    items: [...((actor as unknown as { items?: Iterable<{ uuid: string; system: unknown }> }).items ?? [])].map((item) => ({ uuid: item.uuid, system: item.system })),
  });
  return opaqueId(stableStringify(mechanical));
}

function mechanicalValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(mechanicalValue);
  if (!value || typeof value !== "object") return value;
  const ignored = new Set(["biography", "description", "notes", "publicNote", "gmAuditNote"]);
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => !ignored.has(key))
    .map(([key, nested]) => [key, mechanicalValue(nested)]));
}

function opaqueId(input: string): string {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `gmh:${(hash >>> 0).toString(16).padStart(8, "0")}`;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") return `{${Object.entries(value as Record<string, unknown>).filter(([key]) => key !== "receipts" && key !== "events").sort(([a], [b]) => a.localeCompare(b)).map(([key, nested]) => `${JSON.stringify(key)}:${stableStringify(nested)}`).join(",")}}`;
  return JSON.stringify(value);
}
