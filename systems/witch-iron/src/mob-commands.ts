import {
  MOB_ATTACK_SCHEMA_VERSION,
  type ActorCheckStatId,
  type CheckContext,
  type CommandResult,
  type MobAttackSequence,
  type MobStateV1,
  type WitchIronCommand,
  type WitchIronEvent,
} from "@witch-iron/contracts";
import { mobAttacks, mobScale, overwhelmModifier, resolveCheck, resolveQuarrel } from "@witch-iron/rules";
import { assembleCheck, previewCheck } from "./check-builder.ts";
import {
  buildMobProjection,
  checkTarget,
  commitMobDamage,
  defaultMobState,
  normalizeMobFormation,
  normalizeMobState,
  requireEnabled,
  type MobMutationEnvironment,
} from "./mob-state.ts";
import { resolveWeaponQualities } from "@witch-iron/rules";
import { createLinkedMobCombatWorkflow } from "./combat-workflow.ts";
import { alchemyActorAdjustments } from "./alchemy-effects.ts";

export type MobCommand = Extract<WitchIronCommand, { type: `mob.${string}` }>;

export interface MobCommandMessage {
  documentName: "ChatMessage";
  uuid: string;
  content?: string;
  flags: { witchIron?: {
    combatWorkflow?: import("@witch-iron/contracts").CombatWorkflowRecord;
    mobAttackSequence?: MobAttackSequence;
  } };
  update(changes: Record<string, unknown>): Promise<unknown>;
}

export interface MobCommandEnvironment extends MobMutationEnvironment {
  resolveActor(uuid: string): Promise<FoundryActorDocument | null>;
  resolveMessage(uuid: string): Promise<MobCommandMessage | null>;
  createMessage(data: Record<string, unknown>): Promise<MobCommandMessage>;
  emit(event: WitchIronEvent): void;
}

export async function executeMobCommand(command: MobCommand, environment: MobCommandEnvironment): Promise<CommandResult> {
  switch (command.type) {
    case "mob.configure": {
      requireGm(environment, "configure a Mob");
      const actor = await actorFor(environment, command.actorUuid, false);
      requireNpc(actor);
      const current = normalizeMobState(actor.system.mob, actor.uuid);
      const prior = completedReceipt(current, command.commandId);
      if (prior) return replay(command, prior);
      assertRevision(current, command.expectedRevision);
      const bodies = nonNegativeInteger(command.bodies, "Mob Bodies");
      const maximumBodies = command.maximumBodies === undefined ? undefined : nonNegativeInteger(command.maximumBodies, "Maximum Mob Bodies");
      if (maximumBodies !== undefined && maximumBodies < bodies) throw new Error("Maximum Mob Bodies cannot be below current Bodies.");
      const next: MobStateV1 = {
        ...defaultMobState(actor.uuid),
        ...current,
        enabled: command.enabled,
        revision: current.revision + 1,
        bodies: command.enabled ? bodies : 0,
        needsConfiguration: false,
        ...(maximumBodies === undefined ? {} : { maximumBodies }),
        ...(command.steelStatId ? { steelStatId: command.steelStatId } : {}),
        ...(command.leaderActorUuid ? { leaderActorUuid: command.leaderActorUuid } : {}),
        ...(command.origin ? { origin: structuredClone(command.origin) } : {}),
      };
      return persistStateCommand(actor, command, current, next, environment, "mob.configured", {
        actorUuid: actor.uuid,
        enabled: next.enabled,
        bodies: next.bodies,
        scale: mobScale(next.bodies),
        attacks: mobAttacks(next.bodies),
      });
    }
    case "mob.bodies.correct": {
      requireGm(environment, "correct Mob Bodies");
      if (!command.reason.trim()) throw new Error("Mob Bodies correction requires an audit reason.");
      const actor = await actorFor(environment, command.actorUuid, false);
      const current = normalizeMobState(actor.system.mob, actor.uuid);
      requireEnabled(current);
      const prior = completedReceipt(current, command.commandId);
      if (prior) return replay(command, prior);
      assertRevision(current, command.expectedRevision);
      const bodies = nonNegativeInteger(command.bodies, "Mob Bodies");
      const maximumBodies = command.maximumBodies === undefined ? current.maximumBodies : nonNegativeInteger(command.maximumBodies, "Maximum Mob Bodies");
      if (maximumBodies !== undefined && maximumBodies < bodies) throw new Error("Maximum Mob Bodies cannot be below current Bodies.");
      const next = { ...current, revision: current.revision + 1, bodies, ...(maximumBodies === undefined ? {} : { maximumBodies }) };
      return persistStateCommand(actor, command, current, next, environment, "mob.bodiesChanged", {
        actorUuid: actor.uuid,
        previousBodies: current.bodies,
        bodies,
        previousScale: mobScale(current.bodies),
        scale: mobScale(bodies),
        reason: command.reason.trim(),
      });
    }
    case "mob.formation.update": {
      const actor = await actorFor(environment, command.actorUuid, true);
      const current = normalizeMobState(actor.system.mob, actor.uuid);
      requireEnabled(current);
      const prior = completedReceipt(current, command.commandId);
      if (prior) return replay(command, prior);
      assertRevision(current, command.expectedRevision);
      const formation = normalizeMobFormation(command.formation);
      const next = { ...current, revision: current.revision + 1, formation };
      return persistStateCommand(actor, command, current, next, environment, "mob.formationChanged", { actorUuid: actor.uuid, formation });
    }
    case "mob.rout.defer": {
      requireGm(environment, "defer a Rout checkpoint");
      if (!command.reason.trim()) throw new Error("Rout deferral requires a reason.");
      const actor = await actorFor(environment, command.actorUuid, false);
      const current = normalizeMobState(actor.system.mob, actor.uuid);
      requireEnabled(current);
      const prior = completedReceipt(current, command.commandId);
      if (prior) return replay(command, prior);
      assertRevision(current, command.expectedRevision);
      if (current.routCheckpoint?.state !== "required") throw new Error("This Mob has no required Rout checkpoint.");
      const next = {
        ...current,
        revision: current.revision + 1,
        routCheckpoint: { ...current.routCheckpoint, state: "gmDeferred" as const, note: command.reason.trim() },
      };
      return persistStateCommand(actor, command, current, next, environment, "mob.routDeferred", {
        actorUuid: actor.uuid,
        checkpointId: next.routCheckpoint.id,
        reason: command.reason.trim(),
      });
    }
    case "mob.rout.choose": {
      const actor = await actorFor(environment, command.actorUuid, true);
      const current = normalizeMobState(actor.system.mob, actor.uuid);
      requireEnabled(current);
      const prior = completedReceipt(current, command.commandId);
      if (prior) return replay(command, prior);
      assertRevision(current, command.expectedRevision);
      if (current.routCheckpoint?.state !== "required" && current.routCheckpoint?.state !== "gmDeferred") throw new Error("This Mob has no unresolved Rout checkpoint.");
      let checkActor = actor;
      let statId: ActorCheckStatId;
      let leaderAttestation;
      if (command.source === "mobSteel") {
        if (!current.steelStatId) throw new Error("Mob Steel is not configured.");
        statId = current.steelStatId;
      } else {
        if (!command.leaderAttestation) throw new Error("Leader Leadership requires stored GM attestation.");
        if (!environment.user().isGM) throw new Error("A player proposal cannot authoritatively attest a nearby Leader.");
        checkActor = await actorFor(environment, command.leaderAttestation.leaderActorUuid, false);
        statId = command.leaderAttestation.leadershipStatId;
        checkTarget(checkActor, statId);
        leaderAttestation = {
          leaderActorUuid: checkActor.uuid,
          leadershipStatId: statId,
          attestedByUserId: environment.user().id,
          attestedAt: environment.now(),
          ...(command.leaderAttestation.note?.trim() ? { note: command.leaderAttestation.note.trim() } : {}),
        };
      }
      const checkContext: CheckContext = {
        actorUuid: checkActor.uuid,
        statId,
        purpose: command.source === "mobSteel" ? "mob-rout-steel" : "mob-rout-leadership",
        tags: command.source === "mobSteel" ? ["mental"] : ["mental", "social"],
      };
      const checkPreview = previewCheck(checkActor, checkContext);
      const checkSetup = assembleCheck(checkActor, checkContext, command.checkSetup ?? {
        sourceRevision: checkPreview.sourceRevision,
        selectedModifierIds: checkPreview.defaultModifierIds,
        selectedManeuverIds: [],
      }, { isGM: environment.user().isGM });
      const result = resolveCheck({
        ...command.rollRequest,
        target: checkSetup.finalTarget,
        hitModifier: (command.rollRequest.hitModifier ?? 0) + checkSetup.hitsDelta,
      });
      const routPrevented = alchemyActorAdjustments(actor).preventsRout;
      const passed = result.outcome === "success" || result.outcome === "critical" || routPrevented;
      const checkpoint = {
        ...current.routCheckpoint,
        state: passed ? "passed" as const : "failed" as const,
        checkSource: command.source,
        checkStatId: statId,
        ...(leaderAttestation ? { leaderAttestation } : {}),
        checkSnapshot: result,
        ...(routPrevented ? { note: "Rout prevented by an active Alchemy effect." } : {}),
      };
      const next = {
        ...current,
        revision: current.revision + 1,
        routed: !passed,
        routCheckpoint: checkpoint,
      };
      return persistStateCommand(actor, command, current, next, environment, passed ? "mob.routPassed" : "mob.routFailed", {
        actorUuid: actor.uuid,
        checkpoint,
        routed: next.routed,
      });
    }
    case "mob.reconcile": {
      requireGm(environment, "reconcile a Mob");
      if (!command.reason.trim()) throw new Error("Mob reconciliation requires an audit reason.");
      const actor = await actorFor(environment, command.actorUuid, false);
      const current = normalizeMobState(actor.system.mob, actor.uuid);
      const prior = completedReceipt(current, command.commandId);
      if (prior) return replay(command, prior);
      assertRevision(current, command.expectedRevision);
      const next = { ...current, revision: current.revision + 1 };
      return persistStateCommand(actor, command, current, next, environment, "mob.reconciled", {
        actorUuid: actor.uuid,
        reason: command.reason.trim(),
        projection: buildMobProjection(actor, environment.user()),
      });
    }
    case "mob.damage.resolve": {
      requireGm(environment, "resolve Mob casualties");
      const actor = await actorFor(environment, command.actorUuid, false);
      const message = await environment.resolveMessage(command.sourceWorkflowMessageUuid);
      const workflow = message?.flags.witchIron?.combatWorkflow;
      if (!workflow?.resolution) throw new Error("Mob casualties require a resolved authoritative combat workflow.");
      if (workflow.resolution.defenderActorUuid !== actor.uuid) throw new Error("The combat workflow defender does not match this Mob.");
      if (workflow.resolution.mobDamage) {
        return { ok: true, commandType: command.type, data: freezeDeep(structuredClone(workflow.resolution.mobDamage)), events: [] };
      }
      const areaRadiusFeet = workflow.attack?.areaRadiusFeet;
      const data = await commitMobDamage(actor, {
        commandId: command.commandId,
        expectedRevision: command.expectedRevision,
        finalDamage: workflow.resolution.finalDamage,
        ...(areaRadiusFeet === undefined ? {} : { areaRadiusFeet }),
        sourceWorkflowId: workflow.workflowId,
        workflowRevision: workflow.revision,
      }, environment);
      const created = createEvent(environment, "mob.damageResolved", command.commandId, data as unknown as Record<string, unknown>);
      environment.emit(created);
      return { ok: true, commandType: command.type, data, events: [created] };
    }
    case "mob.damage.applyDirect": {
      requireGm(environment, "resolve direct Mob casualties");
      const actor = await actorFor(environment, command.actorUuid, false);
      const data = await commitMobDamage(actor, {
        commandId: command.commandId,
        expectedRevision: command.expectedRevision,
        finalDamage: command.finalDamage,
        ...(command.areaRadiusFeet === undefined ? {} : { areaRadiusFeet: command.areaRadiusFeet }),
        ...(command.areaRolls === undefined ? {} : { areaRolls: command.areaRolls }),
        sourceWorkflowId: `gmHub:${command.batchId}`,
      }, environment);
      const created = createEvent(environment, "mob.damageResolved", command.commandId, data as unknown as Record<string, unknown>);
      environment.emit(created);
      return { ok: true, commandType: command.type, data, events: [created] };
    }
    case "mob.attack.start":
      return startSequence(command, environment);
    case "mob.attack.advance":
      return advanceSequence(command, environment);
    case "mob.attack.rule":
      return ruleSequence(command, environment);
  }
}

async function startSequence(
  command: Extract<MobCommand, { type: "mob.attack.start" }>,
  environment: MobCommandEnvironment,
): Promise<CommandResult> {
  const mob = await actorFor(environment, command.mobActorUuid, true);
  const target = await actorFor(environment, command.targetActorUuid, false);
  const state = normalizeMobState(mob.system.mob, mob.uuid);
  requireEnabled(state);
  const prior = completedReceipt(state, command.commandId);
  if (prior) return replay(command, prior);
  assertRevision(state, command.expectedRevision);
  if (state.routed) throw new Error("Rout consequences require a ruling before this Mob can act.");
  if (state.routCheckpoint?.state === "required" || state.routCheckpoint?.state === "gmDeferred") throw new Error("Resolve the Mob's Rout checkpoint before beginning another attack.");
  const count = mobAttacks(state.bodies);
  if (count === 0) throw new Error("This Mob has no Mob Attacks at its current Scale.");
  const weapon = requireWeapon(mob, command.weaponItemId);
  const now = environment.now();
  const sequence: MobAttackSequence = {
    schemaVersion: MOB_ATTACK_SCHEMA_VERSION,
    sequenceId: environment.createId(),
    revision: 1,
    state: "active",
    mobActorUuid: mob.uuid,
    targetActorUuid: target.uuid,
    weaponItemId: weapon.id,
    declaredBodies: state.bodies,
    declaredScale: mobScale(state.bodies),
    declaredAttackCount: count,
    currentIndex: 0,
    slots: Array.from({ length: count }, (_, index) => ({ index, mode: "contested", state: "pending", receipts: [] })),
    createdByUserId: environment.user().id,
    createdAt: now,
    updatedAt: now,
  };
  const message = await environment.createMessage({
    content: renderSequence(sequence, mob.name, target.name),
    flags: { witchIron: { mobAttackSequence: sequence } },
  });
  return persistStateCommand(mob, command, state, { ...state, revision: state.revision + 1 }, environment, "mob.attackStarted", {
    workflowMessageUuid: message.uuid,
    sequence,
  });
}

async function advanceSequence(
  command: Extract<MobCommand, { type: "mob.attack.advance" }>,
  environment: MobCommandEnvironment,
): Promise<CommandResult> {
  const message = await environment.resolveMessage(command.workflowMessageUuid);
  const current = message?.flags.witchIron?.mobAttackSequence;
  if (!message || !current) throw new Error("Mob Attack sequence not found.");
  if (current.terminalReceipt?.commandId === command.commandId || current.slots.some((entry) => entry.receipts.includes(command.commandId))) {
    return { ok: true, commandType: command.type, data: freezeDeep(structuredClone(current)), events: [] };
  }
  if (current.revision !== command.expectedRevision) throw new Error(`Stale Mob Attack revision: expected ${command.expectedRevision}; current ${current.revision}.`);
  if (current.state !== "active") throw new Error(`Mob Attack sequence is ${current.state}.`);
  const sequence = structuredClone(current);
  const mob = await actorFor(environment, sequence.mobActorUuid, false);
  const target = await actorFor(environment, sequence.targetActorUuid, false);
  const state = normalizeMobState(mob.system.mob, mob.uuid);
  if (state.bodies === 0) {
    for (const slot of sequence.slots) if (!terminalSlot(slot.state)) slot.state = "cancelled";
    sequence.state = "cancelled";
    sequence.revision += 1;
    sequence.updatedAt = environment.now();
    sequence.terminalReceipt = { commandId: command.commandId, resultRevision: sequence.revision };
    return persistSequence(command, message, sequence, mob, target, environment, "mob.attackCompleted");
  }
  if (state.routed || state.routCheckpoint?.state === "required" || state.routCheckpoint?.state === "gmDeferred") {
    sequence.state = "needsGmRuling";
    const slot = sequence.slots[sequence.currentIndex];
    if (slot && !terminalSlot(slot.state)) slot.state = "needsGmRuling";
    sequence.revision += 1;
    sequence.updatedAt = environment.now();
    return persistSequence(command, message, sequence, mob, target, environment, "mob.attackNeedsRuling");
  }
  const slot = sequence.slots[sequence.currentIndex];
  if (!slot) throw new Error("Mob Attack sequence has no current slot.");
  requireOwner(slot.state === "awaitingResponse" ? target : mob, environment, slot.state === "awaitingResponse" ? "respond to this Mob Attack" : "advance this Mob Attack");
  slot.mode = sequence.breachIndex === undefined ? "contested" : "uncontested";
  const weapon = requireWeapon(mob, sequence.weaponItemId);
  const statId = weapon.system.checkStatId as ActorCheckStatId;
  const attackMode = weapon.system.attackMode as "melee" | "ranged";
  const qualities = resolveWeaponQualities(weapon.system.traitIds ?? []);
  const targetIsMob = normalizeMobState(target.system.mob, target.uuid).enabled;
  const targetBodies = targetIsMob ? normalizeMobState(target.system.mob, target.uuid).bodies : 1;
  const attackOverwhelm = state.bodies > targetBodies ? overwhelmModifier(state.bodies, targetBodies) : 0;
  let attackSetup = slot.attackSetup;
  let attackCheck = slot.attackCheck;
  if (slot.state !== "awaitingResponse") {
    const attackContext: CheckContext = {
      actorUuid: mob.uuid,
      statId,
      purpose: "combat-initiation",
      tags: ["physical", "visual", attackMode],
      targetActorUuid: target.uuid,
      ...(targetIsMob ? { targetIsMob: true } : {}),
      weaponItemId: weapon.id,
      attackMode,
      combatActionId: "weaponAttack",
      ...(attackOverwhelm ? { situationalModifiers: [{ id: "overwhelm", label: `Overwhelm (${state.bodies}:${targetBodies})`, targetDelta: attackOverwhelm, hitsDelta: 0, required: true }] } : {}),
    };
    const attackPreview = previewCheck(mob, attackContext);
    attackSetup = assembleCheck(mob, attackContext, command.attackSetup ?? {
      sourceRevision: attackPreview.sourceRevision,
      selectedModifierIds: attackPreview.defaultModifierIds,
      selectedManeuverIds: [],
    }, { isGM: attackOverwhelm > 0 || environment.user().isGM });
    if (!command.attackRollRequest) throw new Error("Advancing a Mob Attack requires its authoritative Attack Check.");
    attackCheck = resolveCheck({
      ...command.attackRollRequest,
      target: attackSetup.finalTarget,
      hitModifier: (command.attackRollRequest.hitModifier ?? 0) + attackSetup.hitsDelta,
    });
    slot.attackCheck = attackCheck;
    slot.attackSetup = attackSetup;
    if (slot.mode === "contested") {
      slot.state = "awaitingResponse";
      slot.receipts.push(command.commandId);
      sequence.revision += 1;
      sequence.updatedAt = environment.now();
      return persistSequence(command, message, sequence, mob, target, environment, "mob.attackAwaitingResponse");
    }
  }
  if (!attackCheck || !attackSetup) throw new Error("The Mob Attack slot is missing its authoritative Attack Check.");
  const attackSuccess = attackCheck.outcome === "success" || attackCheck.outcome === "critical";
  let responseSetup = slot.responseSetup;
  let responseWeapon: FoundryItemDocument | undefined;
  if (slot.mode === "uncontested") {
    slot.state = attackSuccess ? "unblocked" : "missed";
  } else {
    if (!command.responseRollRequest) throw new Error("A contested Mob Attack requires the defender's response Check.");
    responseWeapon = command.responseWeaponItemId ? requireWeapon(target, command.responseWeaponItemId) : undefined;
    if (responseWeapon && responseWeapon.system.attackMode !== "melee") throw new Error("Only an equipped melee Weapon can make a Mob Attack response.");
    const responseStatId: ActorCheckStatId = (responseWeapon?.system.checkStatId
      ?? (target.system.stats?.score === undefined ? "quickness" : "score")) as ActorCheckStatId;
    const targetMobState = normalizeMobState(target.system.mob, target.uuid);
    const responseOverwhelm = responseWeapon && targetMobState.enabled && targetMobState.bodies > state.bodies
      ? overwhelmModifier(targetMobState.bodies, state.bodies)
      : 0;
    const responseContext: CheckContext = {
      actorUuid: target.uuid,
      statId: responseStatId,
      purpose: "combat-response",
      tags: ["physical", "visual", "combat-response", attackMode],
      targetActorUuid: mob.uuid,
      ...(responseWeapon ? { weaponItemId: responseWeapon.id } : {}),
      attackMode,
      combatActionId: responseWeapon ? "weaponResponse" : "dodge",
      ...(responseOverwhelm ? { situationalModifiers: [{
        id: "overwhelm",
        label: `Overwhelm (${targetMobState.bodies}:${state.bodies})`,
        targetDelta: responseOverwhelm,
        hitsDelta: 0,
        required: true,
      }] } : {}),
    };
    const responsePreview = previewCheck(target, responseContext);
    responseSetup = assembleCheck(target, responseContext, command.responseSetup ?? {
      sourceRevision: responsePreview.sourceRevision,
      selectedModifierIds: responsePreview.defaultModifierIds,
      selectedManeuverIds: command.responseManeuvers ?? [],
    }, { isGM: responseOverwhelm > 0 || environment.user().isGM });
    const responseCheck = resolveCheck({
      ...command.responseRollRequest,
      target: responseSetup.finalTarget,
      hitModifier: (command.responseRollRequest.hitModifier ?? 0) + responseSetup.hitsDelta,
    });
    slot.responseCheck = responseCheck;
    slot.responseSetup = responseSetup;
    const quarrel = resolveQuarrel({ initiator: checkRequest(attackCheck), opposition: checkRequest(responseCheck) });
    if (quarrel.netHits < 0) slot.state = "blocked";
    else {
      slot.state = "unblocked";
      sequence.breachIndex = slot.index;
    }
  }
  const shouldLink = slot.state === "unblocked"
    || (slot.state === "blocked" && Boolean(responseWeapon));
  if (shouldLink) {
    const linked = await createLinkedMobCombatWorkflow({
      mob,
      target,
      weapon,
      attackCheck,
      attackSetup,
      ...(slot.responseCheck ? { responseCheck: slot.responseCheck } : {}),
      ...(responseSetup ? { responseSetup } : {}),
      ...(responseWeapon ? { responseWeapon } : {}),
      ...(command.responseManeuvers ? { responseManeuvers: command.responseManeuvers } : {}),
    }, environment);
    if (linked) slot.combatWorkflowId = linked.workflowMessageUuid;
  }
  slot.receipts.push(command.commandId);
  sequence.currentIndex += 1;
  for (const later of sequence.slots.slice(sequence.currentIndex)) later.mode = sequence.breachIndex === undefined ? "contested" : "uncontested";
  if (sequence.currentIndex >= sequence.declaredAttackCount) {
    sequence.state = "completed";
    sequence.terminalReceipt = { commandId: command.commandId, resultRevision: sequence.revision + 1 };
  }
  sequence.revision += 1;
  sequence.updatedAt = environment.now();
  return persistSequence(command, message, sequence, mob, target, environment, sequence.state === "completed" ? "mob.attackCompleted" : "mob.attackSlotResolved");
}

async function ruleSequence(
  command: Extract<MobCommand, { type: "mob.attack.rule" }>,
  environment: MobCommandEnvironment,
): Promise<CommandResult> {
  requireGm(environment, "record a Mob Attack ruling");
  if (!command.reason.trim()) throw new Error("A Mob Attack ruling requires an audit reason.");
  const message = await environment.resolveMessage(command.workflowMessageUuid);
  const current = message?.flags.witchIron?.mobAttackSequence;
  if (!message || !current) throw new Error("Mob Attack sequence not found.");
  if (current.terminalReceipt?.commandId === command.commandId || current.slots.some((entry) => entry.receipts.includes(command.commandId))) {
    return { ok: true, commandType: command.type, data: freezeDeep(structuredClone(current)), events: [] };
  }
  if (current.revision !== command.expectedRevision) throw new Error(`Stale Mob Attack revision: expected ${command.expectedRevision}; current ${current.revision}.`);
  const sequence = structuredClone(current);
  const slot = sequence.slots[command.slotIndex];
  if (!slot || slot.state !== "needsGmRuling") throw new Error("Only a slot awaiting a GM ruling may be ruled.");
  slot.state = command.ruling;
  slot.receipts.push(command.commandId);
  if (command.ruling === "unblocked" && sequence.breachIndex === undefined) sequence.breachIndex = slot.index;
  sequence.state = "active";
  sequence.currentIndex = Math.max(sequence.currentIndex, slot.index + 1);
  sequence.revision += 1;
  sequence.updatedAt = environment.now();
  const mob = await actorFor(environment, sequence.mobActorUuid, false);
  const target = await actorFor(environment, sequence.targetActorUuid, false);
  return persistSequence(command, message, sequence, mob, target, environment, "mob.attackSlotResolved");
}

async function persistStateCommand(
  actor: FoundryActorDocument,
  command: MobCommand,
  current: MobStateV1,
  nextInput: MobStateV1,
  environment: MobCommandEnvironment,
  eventType: string,
  result: Record<string, unknown>,
): Promise<CommandResult> {
  const timestamp = environment.now();
  const event = {
    id: environment.createId(),
    type: eventType,
    timestamp,
    commandId: command.commandId,
    revision: nextInput.revision,
    payload: structuredClone(result),
  };
  const next: MobStateV1 = {
    ...nextInput,
    commandReceipts: [...current.commandReceipts, {
      commandId: command.commandId,
      commandType: command.type,
      state: "completed",
      createdAt: timestamp,
      completedAt: timestamp,
      result: structuredClone(result),
    }],
    events: [...current.events, event],
  };
  await actor.update({ "system.mob": structuredClone(next) });
  actor.system.mob = structuredClone(next);
  const created = createEvent(environment, eventType, command.commandId, result);
  environment.emit(created);
  return { ok: true, commandType: command.type, data: freezeDeep(structuredClone(result)), events: [created] };
}

async function persistSequence(
  command: MobCommand,
  message: MobCommandMessage,
  sequence: MobAttackSequence,
  mob: FoundryActorDocument,
  target: FoundryActorDocument,
  environment: MobCommandEnvironment,
  eventType: string,
): Promise<CommandResult> {
  await message.update({
    content: renderSequence(sequence, mob.name, target.name),
    "flags.witchIron.mobAttackSequence": structuredClone(sequence),
  });
  message.flags.witchIron ??= {};
  message.flags.witchIron.mobAttackSequence = structuredClone(sequence);
  const created = createEvent(environment, eventType, command.commandId, {
    workflowMessageUuid: message.uuid,
    sequence,
  });
  environment.emit(created);
  return { ok: true, commandType: command.type, data: freezeDeep(structuredClone(sequence)), events: [created] };
}

function completedReceipt(state: MobStateV1, commandId: string) {
  return state.commandReceipts.find((receipt) => receipt.commandId === commandId && receipt.state === "completed" && receipt.result);
}
function replay(command: MobCommand, receipt: NonNullable<ReturnType<typeof completedReceipt>>): CommandResult {
  return { ok: true, commandType: command.type, data: freezeDeep(structuredClone(receipt.result)), events: [] };
}
function assertRevision(state: MobStateV1, expected: number): void {
  if (state.revision !== expected) throw new Error(`Stale Mob revision: expected ${expected}; current ${state.revision}.`);
}
function requireGm(environment: MobCommandEnvironment, action: string): void {
  if (!environment.user().isGM) throw new Error(`Only a GM may ${action}.`);
}
async function actorFor(environment: MobCommandEnvironment, uuid: string, owner: boolean): Promise<FoundryActorDocument> {
  const actor = await environment.resolveActor(uuid);
  if (!actor) throw new Error(`Actor not found: ${uuid}`);
  if (owner && !environment.user().isGM && actor.testUserPermission?.(environment.user().id, "OWNER") !== true && !actor.isOwner) {
    throw new Error(`Owner permission is required for ${actor.name}.`);
  }
  return actor;
}
function requireOwner(actor: FoundryActorDocument, environment: MobCommandEnvironment, action: string): void {
  if (!environment.user().isGM && actor.testUserPermission?.(environment.user().id, "OWNER") !== true && !actor.isOwner) {
    throw new Error(`Owner permission is required to ${action}.`);
  }
}
function requireNpc(actor: FoundryActorDocument): void {
  if (actor.type !== "npc" && actor.system.stats?.score === undefined) throw new Error("Only NPC Actors can be configured as Mobs.");
}
function requireWeapon(actor: FoundryActorDocument, itemId: string): FoundryItemDocument {
  const weapon = actor.items.get(itemId);
  if (!weapon || weapon.type !== "weapon") throw new Error("The selected Mob Weapon was not found.");
  if (weapon.system.equipped !== true) throw new Error("The selected Mob Weapon is not equipped.");
  if (weapon.system.configurationStatus !== "configured") throw new Error("The selected Mob Weapon needs its mechanics configured.");
  return weapon;
}
function terminalSlot(state: string): boolean {
  return ["blocked", "unblocked", "missed", "resolved", "cancelled"].includes(state);
}
function checkRequest(result: ReturnType<typeof resolveCheck>) {
  return {
    target: result.target,
    roll: result.originalRoll,
    reverse: result.reversed,
    difficultyModifier: result.modifiedTarget - result.target,
    hitModifier: result.outcome === "success" || result.outcome === "critical" ? result.hits - result.naturalHits : 0,
  };
}
function createEvent(environment: MobCommandEnvironment, type: string, commandId: string, payload: Record<string, unknown>): WitchIronEvent {
  return {
    id: environment.createId(),
    type,
    timestamp: environment.now(),
    actingUserId: environment.user().id,
    payload: freezeDeep({ commandId, ...structuredClone(payload) }),
  };
}
function renderSequence(sequence: MobAttackSequence, mobName: string, targetName: string): string {
  const slots = sequence.slots.map((slot) => `<li><strong>${slot.index + 1}</strong> ${escape(slot.mode)} · ${escape(slot.state)}
    ${slot.combatWorkflowId ? `<button type="button" class="wi-secondary-action" data-wi-mob-linked="${escape(slot.combatWorkflowId)}">Open Resolution</button>` : ""}</li>`).join("");
  const current = sequence.slots[sequence.currentIndex];
  const controls = sequence.state === "active" && current
    ? `<button type="button" class="wi-primary-action" data-wi-mob-action="advance">${current.state === "awaitingResponse" ? `Respond to Attack ${current.index + 1}` : `Resolve Attack ${current.index + 1}`}</button>`
    : sequence.state === "needsGmRuling"
      ? `<button type="button" class="wi-secondary-action" data-wi-mob-action="ruleBlocked">Rule Blocked</button>
         <button type="button" class="wi-primary-action" data-wi-mob-action="ruleUnblocked">Rule Unblocked</button>`
      : "";
  return `<section class="witch-iron-card wi-mob-attack-card" data-wi-mob-sequence="${escape(sequence.sequenceId)}"><h3>Mob Attack · ${escape(mobName)}</h3><p>${sequence.declaredBodies} Bodies · ${escape(sequence.declaredScale)} · ${sequence.declaredAttackCount} Attacks → ${escape(targetName)}</p><ol>${slots}</ol><p><strong>${escape(sequence.state)}</strong> · Revision ${sequence.revision}</p><div class="wi-combat-controls">${controls}</div></section>`;
}
function escape(value: string): string {
  return String(value).replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[character]!);
}
function nonNegativeInteger(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer.`);
  return value;
}
function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const nested of Object.values(value as Record<string, unknown>)) freezeDeep(nested);
    Object.freeze(value);
  }
  return value;
}
