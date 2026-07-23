import { WITCH_IRON_API_VERSION, type WitchIronSystemApi } from "@witch-iron/contracts";
import { GroqProvider } from "./providers/groq.ts";

let sessionApiKey: string | undefined;

function connect(api: WitchIronSystemApi): void {
  if (api.version !== WITCH_IRON_API_VERSION) {
    const compatibilityError = `Witch Iron AI GM requires API ${WITCH_IRON_API_VERSION}; system provides ${api.version}. Mutation tools are disabled.`;
    console.error(compatibilityError);
    game.witchIronAiGm = Object.freeze({
      version: "0.8.0",
      compatible: false,
      mutationToolsEnabled: false,
      compatibilityError,
      system: api,
    });
    return;
  }

  const groq = new GroqProvider({ getApiKey: () => sessionApiKey });
  game.witchIronAiGm = Object.freeze({
    version: "0.8.0",
    compatible: true,
    mutationToolsEnabled: true,
    provider: groq,
    setSessionApiKey(value: string | undefined) {
      sessionApiKey = value;
    },
    views: Object.freeze({
      async coverForWorkflow(messageUuid: string) {
        return readOnlyCopy(await api.combat.coverViewForWorkflow(messageUuid));
      },
      async combatInstinctProfile(actorUuid: string) {
        return readOnlyCopy(await api.combatInstincts.profileForActor(actorUuid));
      },
      async combatProposal(messageUuid: string, proposalId?: string) {
        const proposal = await api.combatInstincts.proposalForWorkflow(messageUuid, proposalId);
        return proposal ? readOnlyCopy(proposal) : undefined;
      },
    }),
    system: api,
  });
}

function readOnlyCopy<T>(value: T): T {
  const copy = structuredClone(value);
  const freeze = (entry: unknown): void => {
    if (!entry || typeof entry !== "object" || Object.isFrozen(entry)) return;
    for (const nested of Object.values(entry)) freeze(nested);
    Object.freeze(entry);
  };
  freeze(copy);
  return copy;
}

Hooks.once("ready", () => {
  if (game.witchIron?.api) connect(game.witchIron.api);
});

Hooks.on("witchIron.apiReady", (api) => connect(api as WitchIronSystemApi));
