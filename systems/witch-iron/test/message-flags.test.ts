import assert from "node:assert/strict";
import test from "node:test";
import { readWitchIronMessageFlags } from "../src/message-flags.ts";

test("message flag reader accepts Foundry's literal system namespace", () => {
  const flags = readWitchIronMessageFlags({
    documentName: "ChatMessage",
    flags: { "witch-iron": { type: "check", result: { hits: 3 } } },
  });
  assert.deepEqual(flags, { type: "check", result: { hits: 3 } });
});

test("message flag reader preserves legacy camel-case compatibility", () => {
  const flags = readWitchIronMessageFlags({
    documentName: "ChatMessage",
    flags: { witchIron: { medicalMortality: { actorTurnId: "turn-1" } } },
  });
  assert.deepEqual(flags, { medicalMortality: { actorTurnId: "turn-1" } });
});

test("literal system flags take priority and non-ChatMessage documents fail closed", () => {
  assert.deepEqual(readWitchIronMessageFlags({
    documentName: "ChatMessage",
    flags: {
      "witch-iron": { type: "check" },
      witchIron: { type: "legacy" },
    },
  }), { type: "check" });
  assert.equal(readWitchIronMessageFlags({
    documentName: "Actor",
    flags: { "witch-iron": { type: "check" } },
  }), undefined);
});
