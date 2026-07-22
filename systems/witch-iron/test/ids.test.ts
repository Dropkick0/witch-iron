import assert from "node:assert/strict";
import test from "node:test";
import { createCommandId, createDocumentId } from "../src/ids.ts";

test("command IDs use Foundry's V14-compatible randomID surface", () => {
  const previous = (globalThis as any).foundry;
  try {
    let requestedLength = 0;
    (globalThis as any).foundry = { utils: { randomID(length = 0) { requestedLength = length; return "foundry-command-id"; } } };
    assert.equal(createCommandId(), "foundry-command-id");
    assert.equal(requestedLength, 32);
  } finally {
    if (previous === undefined) delete (globalThis as any).foundry;
    else (globalThis as any).foundry = previous;
  }
});

test("Document IDs use Foundry's 16-character generator", () => {
  const previous = (globalThis as any).foundry;
  try {
    const requestedLengths: Array<number | undefined> = [];
    (globalThis as any).foundry = { utils: { randomID(length?: number) { requestedLengths.push(length); return length === undefined ? "1234567890abcdef" : "command-id"; } } };
    assert.equal(createDocumentId(), "1234567890abcdef");
    assert.deepEqual(requestedLengths, [undefined]);
  } finally {
    if (previous === undefined) delete (globalThis as any).foundry;
    else (globalThis as any).foundry = previous;
  }
});
