import assert from "node:assert/strict";
import test from "node:test";
import { projectAlchemyUseWorkflow, projectAlchemyWorkflow } from "../src/api.ts";

test("crafting projections redact private provenance and remain deeply frozen", () => {
  const workflow: any = {
    schemaVersion: 1, workflowId: "craft-private", revision: 3, status: "workInProgress",
    recipeId: "recipe", recipeRevision: 1, crafterActorUuid: "Actor.crafter", startedByUserId: "player",
    startedAt: 1, workRequiredWeeks: 3, workCompletedWeeks: 1, preciseDilution: false,
    ingredientCommit: { sources: [], inventoryReceiptIds: ["private-inventory-receipt"], totalSilverValue: 25 },
    workAttestations: [{ attestationId: "attest", kind: "seasonalAction", weeks: 1, sourceId: "private-ledger-entry", userId: "gm", timestamp: 2 }],
    events: [], receipts: [], recoveryReason: "private recovery note", talentToxicityReduction: 0,
  };
  const projected: any = projectAlchemyWorkflow(workflow, false);
  assert.equal(projected.startedByUserId, undefined); assert.equal(projected.recoveryReason, undefined);
  assert.equal(projected.ingredientCommit.inventoryReceiptIds, undefined);
  assert.equal(projected.workAttestations[0].sourceId, undefined); assert.equal(projected.workAttestations[0].userId, undefined);
  assert.equal(Object.isFrozen(projected), true); assert.equal(Object.isFrozen(projected.workAttestations), true);
  assert.equal(workflow.ingredientCommit.inventoryReceiptIds[0], "private-inventory-receipt");
});

test("target participants can inspect a use while hidden source and branch provenance stay redacted", async () => {
  const player = { id: "player", isGM: false };
  const targetActor: any = { documentName: "Actor", uuid: "Actor.target", isOwner: true, testUserPermission: () => true };
  const hiddenSource: any = { documentName: "Actor", uuid: "Actor.source", isOwner: false, testUserPermission: () => false };
  const hiddenTargetActor: any = { documentName: "Actor", uuid: "Actor.hidden", isOwner: false, testUserPermission: () => false };
  const ownedToken: any = { documentName: "Token", uuid: "Scene.s.Token.owned", hidden: false, actor: targetActor };
  const hiddenToken: any = { documentName: "Token", uuid: "Scene.s.Token.hidden", hidden: true, actor: hiddenTargetActor };
  const documents = new Map([[targetActor.uuid, targetActor], [hiddenSource.uuid, hiddenSource], [hiddenTargetActor.uuid, hiddenTargetActor], [ownedToken.uuid, ownedToken], [hiddenToken.uuid, hiddenToken]]);
  Object.assign(globalThis, { game: { user: player }, fromUuid: async (uuid: string) => documents.get(uuid) ?? null });
  const use: any = {
    schemaVersion: 1, workflowId: "use", revision: 2, status: "readyToApply", sourceActorUuid: hiddenSource.uuid,
    sourceTokenUuid: "Scene.s.Token.source", sourceItemId: "dose", sourceItemUuid: "Actor.source.Item.dose", sourceItemRevision: 1,
    targetItemUuid: "Actor.source.Item.weapon", batch: { batchId: "batch", recipeId: "recipe", recipeRevision: 1, workflowId: "craft", craftingReceiptId: "craft-receipt", crafterActorUuid: hiddenSource.uuid, createdAt: 1, finalToxicity: 0, doseCount: 1 },
    recipeId: "recipe", deliveryId: "splashTarget", automation: "automatic", effectSnapshot: [], startedByUserId: "source-user", startedAt: 1, doseConsumed: true,
    targetBranches: [
      { branchId: "owned", tokenUuid: ownedToken.uuid, actorUuid: targetActor.uuid, tokenName: "Owned Token", actorName: "Target Actor", hidden: false, status: "readyToApply", effectReceiptIds: ["private-effect"] },
      { branchId: "hidden", tokenUuid: hiddenToken.uuid, actorUuid: hiddenTargetActor.uuid, tokenName: "Secret Token", actorName: "Secret Actor", hidden: true, status: "readyToApply", effectReceiptIds: ["secret-effect"] },
    ],
    randomReceipts: [{ receiptId: "private-random", results: [4], total: 4, purpose: "duration" }], effectReceiptIds: ["private-effect"],
    recoveryReason: "private recovery", events: [], receipts: [],
  };
  const projected: any = await projectAlchemyUseWorkflow(use, false);
  assert.equal(projected.sourceActorUuid, "redacted"); assert.equal(projected.sourceItemUuid, "redacted"); assert.equal(projected.batch.batchId, "redacted");
  assert.equal(projected.randomReceipts[0].receiptId, undefined); assert.equal(projected.targetBranches[0].tokenName, "Owned Token");
  assert.equal(projected.targetBranches[0].effectReceiptIds, undefined); assert.equal(projected.targetBranches[1].hidden, true);
  assert.equal(projected.targetBranches[1].tokenUuid, undefined); assert.equal(projected.targetBranches[1].actorName, undefined);
  assert.equal(Object.isFrozen(projected), true); assert.equal(Object.isFrozen(projected.targetBranches), true);
});
