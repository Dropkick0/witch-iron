import type { CommandResult, WitchIronCommand } from "@witch-iron/contracts";
import { createGmHubService } from "./gm-hub-service.ts";
import { foundryGmHubStoreEnvironment, locateGmHubStore, readGmHubStore } from "./gm-hub-store.ts";

export function createFoundryGmHubService(
  executeDomain: (command: WitchIronCommand) => Promise<CommandResult>,
  representedUser: () => { id: string; isGM: boolean } = () => ({ id: game.user.id, isGM: game.user.isGM }),
) {
  const store = foundryGmHubStoreEnvironment();
  return createGmHubService({
    user: representedUser,
    executingUserId: () => game.user.id,
    activeGmId: () => [...game.users].filter((user) => user.active && user.isGM).sort((a, b) => a.id.localeCompare(b.id))[0]?.id,
    now: () => Date.now(),
    random: () => Math.random(),
    createId: () => foundry.utils.randomID(32),
    store,
    targets: {
      actors: () => game.actors ?? [],
      tokens: (sceneUuid) => canvas.tokens.placeables
        .map((placeable) => (placeable as any).document ?? placeable)
        .filter((token) => !sceneUuid || token.scene?.uuid === sceneUuid),
      resolveActor: async (uuid) => {
        const document = await fromUuid(uuid);
        return document?.documentName === "Actor" ? document : null;
      },
      resolveToken: async (uuid) => {
        const document = await fromUuid(uuid) as unknown as import("./gm-hub-targets.ts").GmHubTargetToken | null;
        return document?.actor ? document : null;
      },
      savedGroups: () => {
        try {
          const document = locateGmHubStore(game.journal ?? []);
          return document ? readGmHubStore(document).savedGroups : [];
        } catch {
          return [];
        }
      },
    },
    resolveActor: async (uuid) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "Actor" ? document : null;
    },
    resolveItem: async (uuid) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "Item" ? document : null;
    },
    resolveMessage: async (uuid) => {
      const document = await fromUuid(uuid);
      return document?.documentName === "ChatMessage" ? document : null;
    },
    executeDomain,
    postPresentation: async (data) => ChatMessage.create(data),
    emit: (event) => Hooks.callAll("witchIron.event", event),
  });
}
