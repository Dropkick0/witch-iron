import { createSystemApi } from "./api.ts";
import { registerDataModels } from "./data-models/register.ts";
import { registerActorSheets } from "./sheets/actor-sheets.ts";
import { registerItemSheets } from "./sheets/item-sheets.ts";

Hooks.once("init", () => {
  game.settings.register("witch-iron", "encumbranceMultiplier", {
    name: "Encumbrance Multiplier",
    hint: "Temporary compatibility setting while the x2/x3 rules contradiction is resolved.",
    scope: "world",
    config: true,
    type: Number,
    choices: { 2: "x2", 3: "x3" },
    default: 3,
  });
  registerDataModels();
  registerActorSheets();
  registerItemSheets();
  const api = createSystemApi();

  game.witchIron = Object.freeze({ api });
  Hooks.callAll("witchIron.apiReady", api);
});
