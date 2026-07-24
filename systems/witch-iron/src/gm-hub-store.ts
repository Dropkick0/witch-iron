import {
  GM_HUB_SCHEMA_VERSION,
  type GmHubWorldStateV1,
} from "@witch-iron/contracts";

export const GM_HUB_STORE_NAME = "[Witch Iron] GM Operations Hub";
export const GM_HUB_INTERNAL_OPTION = "witchIronGmHubInternal";
const PREVIEW_RETENTION = 100;
const BATCH_RETENTION = 500;
const EVENT_RETENTION = 2_000;

export interface GmHubStoreDocument {
  uuid: string;
  name: string;
  flags: { witchIron?: { gmHubStore?: boolean; gmHubState?: unknown } };
  update(changes: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
}

export interface GmHubStoreEnvironment {
  journals(): Iterable<GmHubStoreDocument>;
  create(data: Record<string, unknown>, options?: Record<string, unknown>): Promise<GmHubStoreDocument>;
}

let internalMutationDepth = 0;

export function emptyGmHubWorldState(): GmHubWorldStateV1 {
  return {
    schemaVersion: GM_HUB_SCHEMA_VERSION,
    revision: 0,
    presets: [],
    savedGroups: [],
    previews: [],
    batches: [],
    events: [],
  };
}

export function normalizeGmHubWorldState(source: unknown): GmHubWorldStateV1 {
  if (!source || typeof source !== "object") throw new Error("GM_HUB_STORE_MALFORMED");
  const value = source as Partial<GmHubWorldStateV1>;
  if (value.schemaVersion !== GM_HUB_SCHEMA_VERSION || !Number.isInteger(value.revision) || Number(value.revision) < 0) {
    throw new Error("GM_HUB_STORE_MALFORMED");
  }
  for (const key of ["presets", "savedGroups", "previews", "batches", "events"] as const) {
    if (!Array.isArray(value[key])) throw new Error("GM_HUB_STORE_MALFORMED");
  }
  return structuredClone(value as GmHubWorldStateV1);
}

export function locateGmHubStore(journals: Iterable<GmHubStoreDocument>): GmHubStoreDocument | undefined {
  const matches = [...journals].filter((journal) => journal.flags.witchIron?.gmHubStore === true);
  if (matches.length > 1) throw new Error("GM_HUB_MULTIPLE_STORES");
  return matches[0];
}

export async function ensureGmHubStore(environment: GmHubStoreEnvironment): Promise<GmHubStoreDocument> {
  const existing = locateGmHubStore(environment.journals());
  if (existing) {
    normalizeGmHubWorldState(existing.flags.witchIron?.gmHubState);
    return existing;
  }
  return withInternalGmHubMutation(() => environment.create({
    name: GM_HUB_STORE_NAME,
    ownership: { default: 0 },
    flags: { witchIron: { gmHubStore: true, gmHubState: emptyGmHubWorldState() } },
  }, { [GM_HUB_INTERNAL_OPTION]: true }));
}

export function readGmHubStore(document: GmHubStoreDocument): GmHubWorldStateV1 {
  return normalizeGmHubWorldState(document.flags.witchIron?.gmHubState);
}

export async function writeGmHubStore(
  document: GmHubStoreDocument,
  expectedRevision: number,
  next: GmHubWorldStateV1,
): Promise<GmHubWorldStateV1> {
  const current = readGmHubStore(document);
  if (current.revision !== expectedRevision) throw new Error("GM_HUB_REVISION_CONFLICT");
  const persisted = trimGmHubStore({ ...structuredClone(next), schemaVersion: 1, revision: expectedRevision + 1 });
  await withInternalGmHubMutation(() => document.update(
    { "flags.witchIron.gmHubState": persisted },
    { [GM_HUB_INTERNAL_OPTION]: true },
  ));
  document.flags.witchIron ??= {};
  document.flags.witchIron.gmHubState = structuredClone(persisted);
  return persisted;
}

export function trimGmHubStore(state: GmHubWorldStateV1): GmHubWorldStateV1 {
  return {
    ...state,
    previews: state.previews.slice(-PREVIEW_RETENTION),
    batches: state.batches.slice(-BATCH_RETENTION),
    events: state.events.slice(-EVENT_RETENTION),
  };
}

export function isProtectedGmHubStore(document: unknown): boolean {
  return Boolean((document as GmHubStoreDocument | undefined)?.flags?.witchIron?.gmHubStore);
}

export function permitGmHubDocumentMutation(options?: Record<string, unknown>): boolean {
  return internalMutationDepth > 0 && options?.[GM_HUB_INTERNAL_OPTION] === true;
}

export async function withInternalGmHubMutation<T>(operation: () => Promise<T>): Promise<T> {
  internalMutationDepth += 1;
  try {
    return await operation();
  } finally {
    internalMutationDepth -= 1;
  }
}

export function registerGmHubStoreGuards(): void {
  const guard = (document: unknown, _changes?: unknown, options?: Record<string, unknown>) => {
    if (!isProtectedGmHubStore(document) || permitGmHubDocumentMutation(options)) return true;
    ui.notifications.error(game.i18n.localize("WITCHIRON.GmHub.StoreProtected"));
    return false;
  };
  Hooks.on("preUpdateJournalEntry", guard);
  Hooks.on("preDeleteJournalEntry", (document: unknown, options?: Record<string, unknown>) => guard(document, undefined, options));
  Hooks.on("renderJournalSheet", (application: { close?: () => unknown; document?: unknown }, _html: unknown, data: { document?: unknown }) => {
    if (!isProtectedGmHubStore(application.document ?? data?.document)) return;
    void application.close?.();
    ui.notifications.error(game.i18n.localize("WITCHIRON.GmHub.StoreProtected"));
  });
}

export function foundryGmHubStoreEnvironment(): GmHubStoreEnvironment {
  return {
    journals: () => game.journal ?? [],
    create: (data, options) => JournalEntry.create(data, options),
  };
}
