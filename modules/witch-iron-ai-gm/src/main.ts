import { WITCH_IRON_API_VERSION, type WitchIronSystemApi } from "@witch-iron/contracts";
import { GroqProvider } from "./providers/groq.ts";

let sessionApiKey: string | undefined;

function connect(api: WitchIronSystemApi): void {
  if (api.version !== WITCH_IRON_API_VERSION) {
    console.error(
      `Witch Iron AI GM requires API ${WITCH_IRON_API_VERSION}; system provides ${api.version}.`,
    );
    return;
  }

  const groq = new GroqProvider({ getApiKey: () => sessionApiKey });
  game.witchIronAiGm = Object.freeze({
    version: "0.4.0",
    provider: groq,
    setSessionApiKey(value: string | undefined) {
      sessionApiKey = value;
    },
    system: api,
  });
}

Hooks.once("ready", () => {
  if (game.witchIron?.api) connect(game.witchIron.api);
});

Hooks.on("witchIron.apiReady", (api) => connect(api as WitchIronSystemApi));
