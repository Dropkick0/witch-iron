import { LINE_SCHEMA_VERSION, type LineStateV1 } from "@witch-iron/contracts";
import { ObjectField } from "./fields.ts";
import { assertProjectState } from "@witch-iron/rules";

export class LineDataModel extends foundry.abstract.TypeDataModel {
  declare state: LineStateV1;
  static defineSchema(): Record<string, unknown> {
    return { state: new ObjectField({ required: true, nullable: false, initial: emptyLineDataModelState() }) };
  }
  static validateJoint(data: { state?: Partial<LineStateV1> }): void {
    const state = data.state;
    if (!state) throw new Error("Line state is required.");
    if (state.lineId && (state.schemaVersion !== LINE_SCHEMA_VERSION || !Number.isInteger(state.revision) || Number(state.revision) < 0)) throw new Error("Line identity or revision is invalid.");
    if (state.heirs !== undefined && (!Number.isInteger(state.heirs) || state.heirs < 0 || state.heirs > 5)) throw new Error("Heirs must be from 0 through 5.");
    if (state.legacy !== undefined && (!Number.isInteger(state.legacy) || state.legacy < 0)) throw new Error("Legacy must be a non-negative integer.");
    if ((state.members ?? []).filter((member) => member.lifecycle === "active").length > 1) throw new Error("Only one active Descendant is supported.");
    for (const project of Object.values(state.projects ?? {})) if (project) assertProjectState(project);
  }
}

function emptyLineDataModelState(): LineStateV1 {
  return {
    schemaVersion: LINE_SCHEMA_VERSION, lineId: "", revision: 0,
    setup: { status: "unconfigured", allocations: [] }, ownerUserIds: [], unlockedLineages: [], projects: {},
    heirs: 0, legacy: 0, members: [], relationships: [], elders: [], annualElderUses: [], receipts: [], events: [],
    needsConfiguration: true,
  };
}
