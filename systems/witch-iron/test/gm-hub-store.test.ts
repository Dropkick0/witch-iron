import assert from "node:assert/strict";
import test from "node:test";
import {
  GM_HUB_INTERNAL_OPTION,
  emptyGmHubWorldState,
  ensureGmHubStore,
  locateGmHubStore,
  normalizeGmHubWorldState,
  permitGmHubDocumentMutation,
  readGmHubStore,
  trimGmHubStore,
  withInternalGmHubMutation,
  writeGmHubStore,
  type GmHubStoreDocument,
} from "../src/gm-hub-store.ts";
import { gmHubProcedureRegistry, gmHubProvider } from "../src/gm-hub-registry.ts";

function document(state: unknown = emptyGmHubWorldState(), id = "one"): GmHubStoreDocument {
  return {
    uuid: `JournalEntry.${id}`,
    name: "Hub",
    flags: { witchIron: { gmHubStore: true, gmHubState: state } },
    async update() {},
  };
}

test("an empty world creates exactly one private Hub store and reuses it", async () => {
  const journals: GmHubStoreDocument[] = [];
  let creates = 0;
  const environment = {
    journals: () => journals,
    async create(data: Record<string, any>, options?: Record<string, unknown>) {
      creates += 1;
      assert.equal(options?.[GM_HUB_INTERNAL_OPTION], true);
      assert.deepEqual(data.ownership, { default: 0 });
      const created = document(data.flags.witchIron.gmHubState);
      journals.push(created);
      return created;
    },
  };
  const first = await ensureGmHubStore(environment);
  const second = await ensureGmHubStore(environment);
  assert.equal(first, second);
  assert.equal(creates, 1);
  assert.deepEqual(readGmHubStore(first), emptyGmHubWorldState());
});

test("duplicate and malformed Hub stores fail closed without replacement", async () => {
  assert.throws(() => locateGmHubStore([document(), document(emptyGmHubWorldState(), "two")]), /MULTIPLE_STORES/);
  const malformed = document({ schemaVersion: 1, revision: 0 });
  assert.throws(() => normalizeGmHubWorldState(malformed.flags.witchIron?.gmHubState), /STORE_MALFORMED/);
  let created = false;
  await assert.rejects(() => ensureGmHubStore({
    journals: () => [malformed],
    async create() { created = true; return document(); },
  }), /STORE_MALFORMED/);
  assert.equal(created, false);
});

test("Hub writes are revision checked, immutable copies, and retained within limits", async () => {
  const store = document();
  const next = emptyGmHubWorldState();
  next.events = Array.from({ length: 2_010 }, (_, index) => ({
    eventId: `e${index}`, contractVersion: "1.8.0", type: "gmHub.previewCancelled",
    timestamp: index, actingUserId: "gm", hubRevision: index, commandId: `c${index}`, payload: {},
  }));
  const persisted = await writeGmHubStore(store, 0, next);
  assert.equal(persisted.revision, 1);
  assert.equal(persisted.events.length, 2_000);
  assert.equal(readGmHubStore(store).events[0]?.eventId, "e10");
  await assert.rejects(() => writeGmHubStore(store, 0, next), /REVISION_CONFLICT/);
  const trimmed = trimGmHubStore({ ...emptyGmHubWorldState(), revision: 4 });
  trimmed.revision = 99;
  assert.equal(readGmHubStore(store).revision, 1);
});

test("the internal document option is not forgeable without module authority", async () => {
  assert.equal(permitGmHubDocumentMutation({ [GM_HUB_INTERNAL_OPTION]: true }), false);
  await withInternalGmHubMutation(async () => {
    assert.equal(permitGmHubDocumentMutation({ [GM_HUB_INTERNAL_OPTION]: true }), true);
    assert.equal(permitGmHubDocumentMutation(), false);
  });
  assert.equal(permitGmHubDocumentMutation({ [GM_HUB_INTERNAL_OPTION]: true }), false);
});

test("the provider registry is immutable and every disabled procedure explains why", () => {
  const providers = gmHubProcedureRegistry();
  const enabled = providers.filter((value) => value.availability.enabled);
  const disabled = providers.filter((value) => !value.availability.enabled);
  assert.equal(enabled.length, 15);
  assert.equal(disabled.length, 16);
  assert.ok(disabled.every((value) => Boolean(value.availability.reason)));
  assert.ok(providers.every((value) => value.version === 1 && value.requiredApiVersion === "1.8.0"));
  assert.equal(Object.isFrozen(providers), true);
  assert.equal(gmHubProvider("quarrel.customFormula").availability.enabled, false);
  assert.throws(() => gmHubProvider("unknown" as any), /PROVIDER_UNKNOWN/);
});
