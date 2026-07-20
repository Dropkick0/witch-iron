import { DescendantDataModel } from "./descendant.ts";
import { NpcDataModel } from "./npc.ts";
import { ArmorDataModel, InjuryDataModel, WeaponDataModel } from "./items.ts";

export function registerDataModels(): void {
  CONFIG.Actor.dataModels.descendant = DescendantDataModel;
  CONFIG.Actor.dataModels.npc = NpcDataModel;
  CONFIG.Item.dataModels.weapon = WeaponDataModel;
  CONFIG.Item.dataModels.armor = ArmorDataModel;
  CONFIG.Item.dataModels.injury = InjuryDataModel;
}
