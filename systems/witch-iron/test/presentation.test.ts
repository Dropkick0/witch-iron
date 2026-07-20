import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("ItemSheetV2 templates keep a single explicit root element", async () => {
  for (const type of ["weapon", "armor", "injury"]) {
    const template = (await readFile(new URL(`../templates/item/${type}.hbs`, import.meta.url), "utf8")).trim();
    assert.match(template, /^<div class="wi-sheet-content">/);
    assert.match(template, /<\/div>$/);
  }
});

test("Condition selector retains a readable practical width", async () => {
  const css = await readFile(new URL("../styles/witch-iron.css", import.meta.url), "utf8");
  assert.match(css, /\.wi-condition-entry select:first-child[\s\S]*?min-width:\s*10rem/);
});
