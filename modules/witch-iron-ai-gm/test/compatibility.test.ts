import assert from "node:assert/strict";
import test from "node:test";
import { GroqProvider } from "../src/providers/groq.ts";

test("missing Groq credentials fail before any network request", async () => {
  let requested = false;
  const previous = globalThis.fetch;
  globalThis.fetch = async () => { requested = true; throw new Error("unexpected"); };
  try {
    const provider = new GroqProvider({ getApiKey: () => undefined });
    await assert.rejects(() => provider.generate({ messages: [], model: "test" }), /session Groq API key/);
    assert.equal(requested, false);
  } finally { globalThis.fetch = previous; }
});

test("compatible 0.7.0 contracts enable the isolated AI boundary", async () => {
  const hooks = new Map<string, (...args: any[]) => unknown>();
  const api: any = { version: "0.7.0", combat: { workflowForMessage() {}, legalActionsForWorkflow() {} }, anatomy: { profileForActor() {}, legalActionsForActor() {} } };
  Object.assign(globalThis, {
    Hooks: { once(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); }, on(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); } },
    game: { witchIron: { api } },
  });
  await import(`../src/main.ts?compatible=${Date.now()}`);
  hooks.get("ready")?.();
  const boundary: any = (globalThis as any).game.witchIronAiGm;
  assert.equal(boundary.version, "0.7.0"); assert.equal(boundary.compatible, true);
  assert.equal(boundary.mutationToolsEnabled, true); assert.equal(boundary.system, api);
  assert.equal(typeof boundary.system.combat.workflowForMessage, "function");
  assert.equal(typeof boundary.system.anatomy.profileForActor, "function");
});

test("incompatible contracts expose a clear error with mutation tools disabled", async () => {
  const hooks = new Map<string, (...args: any[]) => unknown>();
  const errors: string[] = [];
  const previous = console.error; console.error = (value) => errors.push(String(value));
  try {
    Object.assign(globalThis, {
      Hooks: { once(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); }, on(name: string, callback: (...args: any[]) => unknown) { hooks.set(name, callback); } },
      game: { witchIron: { api: { version: "0.5.0" } } },
    });
    await import(`../src/main.ts?incompatible=${Date.now()}`);
    hooks.get("ready")?.();
    const boundary: any = (globalThis as any).game.witchIronAiGm;
    assert.equal(boundary.compatible, false); assert.equal(boundary.mutationToolsEnabled, false);
    assert.match(boundary.compatibilityError, /requires API 0.7.0/); assert.equal(errors.length, 1);
  } finally { console.error = previous; }
});
