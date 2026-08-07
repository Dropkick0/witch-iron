import { DescendantDataModel } from "./descendant.ts";
import { NpcDataModel } from "./npc.ts";
import { LineDataModel } from "./line.ts";
import { AmmunitionDataModel, ArmorDataModel, ConcoctionDataModel, DiseaseDataModel, InjuryDataModel, PowerDataModel, ServiceDataModel, TrappingDataModel, WeaponDataModel } from "./items.ts";

export function registerDataModels(): void {
  CONFIG.Actor.dataModels.descendant = DescendantDataModel;
  CONFIG.Actor.dataModels.npc = NpcDataModel;
  CONFIG.Actor.dataModels.line = LineDataModel;
  CONFIG.Item.dataModels.weapon = WeaponDataModel;
  CONFIG.Item.dataModels.ammunition = AmmunitionDataModel;
  CONFIG.Item.dataModels.armor = ArmorDataModel;
  CONFIG.Item.dataModels.concoction = ConcoctionDataModel;
  CONFIG.Item.dataModels.trapping = TrappingDataModel;
  CONFIG.Item.dataModels.service = ServiceDataModel;
  CONFIG.Item.dataModels.injury = InjuryDataModel;
  CONFIG.Item.dataModels.disease = DiseaseDataModel;
  CONFIG.Item.dataModels.spell = PowerDataModel;
  CONFIG.Item.dataModels.miracle = PowerDataModel;
}
