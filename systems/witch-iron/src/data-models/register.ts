import { DescendantDataModel } from "./descendant.ts";
import { NpcDataModel } from "./npc.ts";

export function registerActorDataModels(): void {
  CONFIG.Actor.dataModels.descendant = DescendantDataModel;
  CONFIG.Actor.dataModels.npc = NpcDataModel;
}
