import {
  HIT_LOCATIONS,
  RATED_CONDITION_IDS,
  type ActorCheckStatId,
  type CheckContext,
  type GmHubClientStateV1,
  type GmHubPreviewV1,
  type GmHubProcedureRequestV1,
  type GmHubProviderDescriptorV1,
  type GmHubProviderId,
  type GmHubTabId,
  type GmHubTargetMode,
} from "@witch-iron/contracts";
import { createCommandId } from "./ids.ts";
import { openTrappingsShop } from "./commerce-app.ts";
import { openCheckBuilder } from "./check-builder-dialog.ts";
import { notifyUiError } from "./ui-errors.ts";

const Base = foundry.applications.api.HandlebarsApplicationMixin(foundry.applications.api.ApplicationV2);
const SETTING = "gmHubClientState";
let hub: GmOperationsHub | undefined;

function api() {
  if (!game.witchIron?.api) throw new Error("Witch Iron API is not ready.");
  return game.witchIron.api;
}

export class GmOperationsHub extends Base {
  static DEFAULT_OPTIONS = {
    id: "witch-iron-gm-operations-hub",
    classes: ["witch-iron", "witch-iron-gm-hub"],
    position: { width: 960, height: 620, top: 56, left: 96 },
    window: { title: "GM Operations Hub", minimizable: true, resizable: true },
    actions: {
      selectTab(this: GmOperationsHub, _event: PointerEvent, target: HTMLElement) {
        this.clientState.activeTab = target.dataset.tab as GmHubTabId;
        void this.persistClientState();
        void this.render(true);
      },
      selectProvider(this: GmOperationsHub, event: Event, target: HTMLElement) {
        this.providerId = (target.dataset.provider ?? (event.target as HTMLSelectElement).value) as GmHubProviderId;
        this.preview = undefined;
        if (this.clientState.activeTab === "harm") this.harmStage = selectedActors().length ? "configure" : "targets";
        void this.render(true);
      },
      goToHarmStage(this: GmOperationsHub, _event: PointerEvent, target: HTMLElement) {
        const stage = target.dataset.stage;
        if (!["task", "targets", "configure", "preview"].includes(stage ?? "")) return;
        if (stage === "preview" && !this.preview) return;
        this.harmStage = stage as typeof this.harmStage;
        void this.render(true);
      },
      async prepare(this: GmOperationsHub, event: Event) { await this.prepareFromForm(event); },
      async apply(this: GmOperationsHub) { await this.applyPreview(); },
      async cancelPreview(this: GmOperationsHub) { await this.cancelPreview(); },
      togglePin(this: GmOperationsHub) {
        this.clientState.pinned = !this.clientState.pinned;
        void this.persistClientState(); void this.render(true);
      },
      toggleCompact(this: GmOperationsHub) {
        this.clientState.compact = !this.clientState.compact;
        void this.persistClientState(); void this.render(true);
      },
      openShowroom() { game.witchIron?.themes.openShowroom(); },
      resetPosition(this: GmOperationsHub) {
        Object.assign(this.clientState, { left: 96, top: 56, width: 960, height: 620, compact: false, pinned: false });
        void this.persistClientState(); void this.render(true);
      },
      async refreshHistory(this: GmOperationsHub) { this.history = await api().gmHub.getHistory({ limit: 100 }); void this.render(true); },
      openShop() {
        const actor = canvas.tokens.controlled[0]?.actor;
        if (!actor) return ui.notifications.warn("Select one Actor Token before opening the Shop.");
        openTrappingsShop(actor.uuid);
      },
      openMedicine() {
        const actor = canvas.tokens.controlled[0]?.actor;
        if (!actor) return ui.notifications.warn("Select one Actor Token before opening Medicine.");
        actor.sheet?.render(true);
      },
      async resolveMedicalRest(this: GmOperationsHub) {
        const actors = await requestMedicalTargets("Resolve Rest / Night");
        if (!actors?.length) return;
        const nightId = await requestMedicalValue("Resolve Rest / Night", "Stable night ID", "Resolve Rest");
        if (!nightId) return;
        const rest = await requestMedicalRestDetails();
        if (!rest) return;
        if (!await confirmMedicalTargets("Resolve Rest", actors)) return;
        for (const actor of actors) {
          const profile = await api().medical.getActorProfile(actor.uuid);
          const result = await api().commands.execute({
            type: "medical.rest.resolve", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
            expectedActorRevisions: [medicalActorExpectation(profile)],
              actorUuid: actor.uuid, nightId, quality: rest.quality,
              evidence: rest.evidence ? [{ type: "declared", note: rest.evidence }] : [],
          });
          if (!result.ok) return ui.notifications.error(result.error ?? `Rest failed for ${actor.name}.`);
        }
        void this.render(true);
      },
      async recoverMedicalTrauma(this: GmOperationsHub) {
        const actors = await requestMedicalTargets("Recover Trauma");
        if (!actors?.length) return;
        if (!await confirmMedicalTargets("Recover Trauma (Major Seasonal Action)", actors)) return;
        const recoveryId = createCommandId();
        for (const actor of actors) {
          const roll = await (new (globalThis as any).Roll("1d6")).evaluate();
          const profile = await api().medical.getActorProfile(actor.uuid);
          const recovery = await api().medical.getRecoveryState(actor.uuid);
          const proposal = ((recovery as any).traumaRecoveryProposals ?? []).find((entry: any) => entry.state === "pending");
          const result = await api().commands.execute({
            type: "medical.trauma.recover", commandId: createCommandId(), expectedMedicalRevision: profile.medicalRevision,
            expectedActorRevisions: [medicalActorExpectation(profile)],
            actorUuid: actor.uuid, recoveryId: `${recoveryId}:${actor.uuid}`, amount: Number(roll.total),
            ...(proposal ? { proposalId: proposal.proposalId, sourceContributionId: proposal.sourceContributionId } : {}),
          });
          if (!result.ok) return ui.notifications.error(result.error ?? `Trauma recovery failed for ${actor.name}.`);
        }
          void this.render(true);
      },
      async resolveMedicalContagion(this: GmOperationsHub) {
        const selected = selectedActors();
        const sources = selected.flatMap((actor) => [...actor.items]
          .filter((item) => item.type === "disease" && item.system.state === "active")
          .map((item) => ({ actor, item })));
        if (!sources.length) return ui.notifications.warn("Select at least one infected source Actor Token.");
        const actors = await requestMedicalTargets("Choose explicit contagion contacts");
        if (!actors?.length) return;
        const values = await requestContagionFields(sources, actors);
        if (!values) return;
        const source = sources.find(({ actor, item }) => `${actor.uuid}|${item.uuid}` === values.source);
        if (!source) return ui.notifications.error("The selected source Disease is no longer available.");
        const contacts = actors.filter((actor) => actor.uuid !== source.actor.uuid);
        if (!contacts.length) return ui.notifications.warn("Choose at least one contact other than the infected source.");
        if (!await confirmMedicalTargets(`Resolve ${source.item.name} contagion`, contacts)) return;
        openNextContagionCheck(this, source, contacts, values, [], 0);
      },
    },
  };
  static PARTS = { main: { template: "systems/witch-iron/templates/gm-hub/gm-hub.hbs", scrollable: [".gm-hub-body", ".gm-hub-preview"] } };

  clientState: GmHubClientStateV1 = readClientState();
  providerId: GmHubProviderId = "condition.apply";
  preview: GmHubPreviewV1 | undefined;
  harmStage: "task" | "targets" | "configure" | "preview" = "task";
  history: readonly unknown[] = [];
  providers: readonly GmHubProviderDescriptorV1[] = [];

  async _prepareContext(): Promise<Record<string, unknown>> {
    if (!game.user.isGM) throw new Error("The GM Operations Hub is available only to Foundry GMs.");
    const availability = await api().gmHub.getAvailability();
    this.providers = await api().gmHub.getProcedureRegistry();
    const tabProviders = this.providers.filter((provider) => provider.tab === this.clientState.activeTab);
    if (!tabProviders.some((provider) => provider.id === this.providerId)) this.providerId = tabProviders.find((provider) => provider.availability.enabled)?.id ?? tabProviders[0]?.id ?? "condition.apply";
    if (this.clientState.activeTab === "history" && !this.history.length) this.history = await api().gmHub.getHistory({ limit: 100 });
    const selectedMedicalActor = canvas.tokens.controlled[0]?.actor;
    const medicalProfile = selectedMedicalActor ? await api().medical.getActorProfile(selectedMedicalActor.uuid) : undefined;
    const selectedTargetChips = selectedActors().map((actor) => ({ actorUuid: actor.uuid, name: actor.name, img: actor.img ?? "icons/svg/mystery-man.svg" }));
    const selectedTargetItems = selectedActors().flatMap((actor) => [...actor.items]
      .filter((item) => item.type === "weapon" || item.type === "armor")
      .map((item) => ({ uuid: item.uuid, name: item.name, actorName: actor.name, type: item.type })));
    const actorNames = new Map([...(game.actors ?? [])].map((actor) => [actor.uuid, actor.name]));
    const previewTargets = this.preview?.targetPlans.map((plan) => ({
      ...plan,
      displayName: actorNames.get(plan.actorUuid) ?? "Scene Actor",
      consequence: plan.steps.map((step) => step.label).join(" → "),
    }));
    const surfaceId = ({
      conditions: "gm-hub-conditions",
      medicine: "gm-hub-medicine",
      quarrels: "gm-hub-quarrels",
      harm: "gm-hub-harm-wear",
      world: "gm-hub-world",
      campaign: "gm-hub-campaign",
      history: "gm-hub-history",
    } as const)[this.clientState.activeTab];
    return {
      availability,
      state: this.clientState,
      surfaceId,
      tabs: [
        ["conditions", "Conditions", "fa-heart-pulse"],
        ["medicine", "Medicine", "fa-kit-medical"],
        ["quarrels", "Quarrels", "fa-scale-balanced"],
        ["harm", "Harm & Wear", "fa-burst"],
        ["world", "World", "fa-earth-americas"],
        ["campaign", "Campaign", "fa-calendar"],
        ["history", "History", "fa-clock-rotate-left"],
      ].map(([id, label, icon]) => ({ id, label, icon, active: id === this.clientState.activeTab })),
      providers: tabProviders.map((provider) => ({ ...provider, selected: provider.id === this.providerId })),
      harmTasks: tabProviders.filter((provider) => provider.availability.enabled && !provider.id.startsWith("mob.")).map((provider) => ({
        ...provider,
        selected: provider.id === this.providerId,
        icon: provider.id === "harm.incomingDamage" || provider.id === "harm.finalNetDamage" ? "fa-burst"
          : provider.id === "harm.createCanonicalInjury" ? "fa-bone"
            : provider.id.startsWith("wear.") ? "fa-hammer" : "fa-heart",
      })),
      provider: this.providers.find((provider) => provider.id === this.providerId),
      conditionIds: RATED_CONDITION_IDS.map((id) => ({ id, label: label(id) })),
      locations: HIT_LOCATIONS.map((id) => ({ id, label: label(id) })),
      preview: this.preview,
      harmStage: this.preview ? "preview" : this.harmStage,
      hasSelectedTargets: selectedTargetChips.length > 0,
      previewTargets,
      selectedTargetChips,
      selectedTargetItems,
      history: this.history,
      isCondition: this.providerId.startsWith("condition.") || this.providerId === "effect.reconcile",
      isConditionRating: this.providerId === "condition.apply" || this.providerId === "condition.reduce" || this.providerId === "condition.removeReversible",
      isContributionAction: this.providerId === "condition.removeContribution" || this.providerId === "condition.acknowledgeInstruction",
      isReconcile: this.providerId === "effect.reconcile",
      isQuarrel: this.providerId.startsWith("quarrel."),
      isOpposedQuarrel: this.providerId === "quarrel.opposed",
      isFixedHitsQuarrel: this.providerId === "quarrel.fixedHits",
      isHarm: this.providerId.startsWith("harm."),
      isIncomingHarm: this.providerId === "harm.incomingDamage",
      isFinalDamage: this.providerId === "harm.finalNetDamage",
      isDirectInjury: this.providerId === "harm.createCanonicalInjury",
      isWear: this.providerId.startsWith("wear."),
      isMob: this.providerId.startsWith("mob."),
      applyLabel: this.providerId === "mob.inspect"
        ? "Open Mob Sheet"
        : this.providerId === "mob.openRout"
          ? "Open Rout Checkpoint"
          : "Apply Atomic Batch",
      isNavigation: this.providerId.startsWith("mob."),
      medicalProfile,
      medicalActorName: selectedMedicalActor?.name,
      medicalProcedures: api().medical.procedures.list(),
      medicalDiseases: api().medical.diseases.list(),
    };
  }

  _onRender(): void {
    const element = (this as unknown as { element?: HTMLElement }).element;
    if (!element) return;
    element.querySelector<HTMLSelectElement>('select[name="providerId"]')?.addEventListener("change", (event) => {
      this.providerId = (event.currentTarget as HTMLSelectElement).value as GmHubProviderId;
      this.preview = undefined;
      void this.render(true);
    });
    element.classList.toggle("gm-hub-compact", this.clientState.compact);
    element.classList.toggle("gm-hub-pinned", this.clientState.pinned);
    const width = Math.min(this.clientState.width, Math.max(360, window.innerWidth - 16));
    const stagedHarmHeight = this.clientState.activeTab === "harm"
      ? ({ task: 300, targets: 250, configure: 620, preview: 560 } as const)[this.harmStage]
      : undefined;
    const preferredHeight = stagedHarmHeight ?? this.clientState.height;
    const height = this.clientState.compact ? 150 : Math.min(preferredHeight, Math.max(300, window.innerHeight - 16));
    const left = Math.max(8, Math.min(this.clientState.left, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(this.clientState.top, window.innerHeight - height - 8));
    Object.assign(this.clientState, { width, height, left, top });
    element.style.minHeight = this.clientState.activeTab === "harm" && ["task", "targets"].includes(this.harmStage)
      ? "210px"
      : "";
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
    element.style.width = `${width}px`;
    element.style.height = `${height}px`;
    if (!this.clientState.compact && this.clientState.activeTab === "harm") {
      const measuredHeight = this.measureActiveHarmStageHeight(element);
      if (measuredHeight !== undefined) {
        element.style.height = `${measuredHeight}px`;
        element.style.top = `${Math.max(8, Math.min(top, window.innerHeight - measuredHeight - 8))}px`;
      }
    }
    if (this.clientState.pinned) {
      const header = element.querySelector<HTMLElement>(".window-header");
      header?.addEventListener("pointerdown", (event) => event.stopImmediatePropagation(), true);
    }
    const observer = new ResizeObserver(() => {
      const rect = element.getBoundingClientRect();
      if (!this.clientState.compact && this.clientState.activeTab === "harm") {
        const measuredHeight = this.measureActiveHarmStageHeight(element);
        if (measuredHeight !== undefined && Math.abs(rect.height - measuredHeight) > 1) {
          element.style.height = `${measuredHeight}px`;
          element.style.top = `${Math.max(8, Math.min(rect.top, window.innerHeight - measuredHeight - 8))}px`;
          return;
        }
      }
      this.clientState.width = Math.round(rect.width);
      // Harm & Wear deliberately sizes each active stage to its actual work.
      // Do not let that temporary stage height overwrite the user's normal
      // Hub height for the other operational sections.
      if (!this.clientState.compact && this.clientState.activeTab !== "harm") this.clientState.height = Math.round(rect.height);
      this.clientState.left = Math.round(rect.left); this.clientState.top = Math.round(rect.top);
      void this.persistClientState();
    });
    observer.observe(element);
  }

  private measureActiveHarmStageHeight(element: HTMLElement): number | undefined {
    const stage = element.querySelector<HTMLElement>(".wi-task-stage");
    const masthead = element.querySelector<HTMLElement>(".wi-task-masthead");
    const tabs = element.querySelector<HTMLElement>(".gm-hub-tabs");
    if (!stage || !masthead || !tabs) return undefined;
    const windowHeader = element.querySelector<HTMLElement>(".window-header");
    const lastStageChild = stage.lastElementChild as HTMLElement | null;
    const stageRect = stage.getBoundingClientRect();
    const stageStyle = getComputedStyle(stage);
    const naturalStageHeight = lastStageChild
      ? Math.ceil(
          lastStageChild.getBoundingClientRect().bottom
          - stageRect.top
          + (Number.parseFloat(stageStyle.paddingBottom) || 0),
        )
      : stage.scrollHeight;
    // Task and empty-target stages should hug their real content. Configure
    // and Preview use the same measurement but remain bounded by the viewport;
    // their stage owns scrolling when its content is taller than that bound.
    const desired = Math.ceil(
      (windowHeader?.getBoundingClientRect().height ?? 0)
      + tabs.getBoundingClientRect().height
      + masthead.getBoundingClientRect().height
      + naturalStageHeight
      + 32,
    );
    return Math.max(210, Math.min(desired, Math.max(210, window.innerHeight - 16)));
  }

  private async prepareFromForm(event: Event): Promise<void> {
    event.preventDefault();
    const form = (event.target as HTMLElement).closest("form") as HTMLFormElement | null;
    if (!form) return;
    const data = Object.fromEntries(new FormData(form).entries());
    const availability = await api().gmHub.getAvailability();
    if (!availability.available || availability.hubRevision === undefined) return ui.notifications.error(availability.reason ?? "GM Hub unavailable.");
    try {
      const targetQuery = targetQueryFrom(data);
      const targetResolution = await api().gmHub.resolveTargets(targetQuery);
      const procedureActorUuids = this.providerId === "quarrel.opposed" && targetQuery.mode === "chosenActors"
        ? (targetQuery.actorUuids ?? []).filter((actorUuid) => targetResolution.eligible.some((target) => target.actorUuid === actorUuid))
        : targetResolution.eligible.map((target) => target.actorUuid);
      const procedureRequest = await procedureFrom(this.providerId, data, procedureActorUuids);
      const result = await api().gmHub.preview({
        type: "gmHub.preview.prepare", schemaVersion: 1, commandId: createCommandId(),
        expectedHubRevision: availability.hubRevision, providerId: this.providerId,
        targetQuery, procedureRequest, overrides: checkOverridesFrom(procedureRequest),
        presentationPolicy: String(data.visibility ?? "public") as any,
      });
      if (!result.ok || !result.data) return ui.notifications.error(result.error ?? "Preview failed.");
      this.preview = result.data;
      this.harmStage = "preview";
      void this.render(true);
    } catch (error) {
      notifyUiError(error, "The preview could not be prepared.");
    }
  }

  private async applyPreview(): Promise<void> {
    if (!this.preview) return;
    const preview = this.preview;
    const availability = await api().gmHub.getAvailability();
    if (!availability.available || availability.hubRevision === undefined) return ui.notifications.error(availability.reason ?? "GM Hub unavailable.");
    const result = await api().gmHub.execute({
      type: "gmHub.batch.execute", schemaVersion: 1, commandId: createCommandId(),
      expectedHubRevision: availability.hubRevision, previewId: this.preview.previewId,
      expectedPreviewRevision: this.preview.revision,
    });
    if (!result.ok) ui.notifications.error(result.error ?? "Batch failed.");
    else {
      ui.notifications.info?.("GM Hub batch completed.");
      if (preview.providerId === "mob.inspect" || preview.providerId === "mob.openRout") {
        const actor = await fromUuid(preview.targetPlans[0]?.actorUuid ?? "").catch(() => null);
        if (actor?.documentName === "Actor") actor.sheet?.render(true);
      }
    }
    this.preview = undefined;
    this.harmStage = "task";
    this.history = await api().gmHub.getHistory({ limit: 100 });
    void this.render(true);
  }

  private async cancelPreview(): Promise<void> {
    if (!this.preview) return;
    const availability = await api().gmHub.getAvailability();
    if (availability.hubRevision === undefined) return;
    const result = await api().commands.execute({ type: "gmHub.preview.cancel", schemaVersion: 1, commandId: createCommandId(), expectedHubRevision: availability.hubRevision, previewId: this.preview.previewId });
    if (!result.ok) return ui.notifications.error(result.error ?? "Preview cancellation failed.");
    this.preview = undefined; this.harmStage = "configure"; void this.render(true);
  }

  private async persistClientState(): Promise<void> {
    await game.settings.set("witch-iron", SETTING, JSON.stringify(this.clientState));
  }
}

function selectedActors(): FoundryActorDocument[] {
  return [...new Map(canvas.tokens.controlled.flatMap((token) => token.actor ? [[token.actor.uuid, token.actor] as const] : [])).values()];
}

async function requestMedicalTargets(title: string): Promise<FoundryActorDocument[] | undefined> {
  const selected = selectedActors();
  const playerCharacters = [...new Map([...(game.users ?? [])]
    .filter((user: any) => !user.isGM && user.character?.documentName === "Actor")
    .map((user: any) => [user.character.uuid, user.character as FoundryActorDocument])).values()];
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    window: { title },
    content: `<fieldset><legend>Targeting</legend>
      <label><input type="radio" name="mode" value="selected" checked> Selected tokens (${selected.length})</label>
      <label><input type="radio" name="mode" value="chosen"> Chosen player characters</label>
      <label><input type="radio" name="mode" value="all"> All player characters (${playerCharacters.length})</label>
      <div class="wi-medical-target-list">${playerCharacters.map((actor) =>
        `<label><input type="checkbox" name="actorUuid" value="${escapeHtml(actor.uuid)}"> ${escapeHtml(actor.name)}</label>`).join("")}</div>
      </fieldset>`,
    buttons: [
      { action: "confirm", label: "Review Targets", default: true, callback: (_event: Event, button: HTMLButtonElement) => {
        const form = button.closest(".dialog")?.querySelector("form") ?? button.closest("form");
        const data = new FormData(form as HTMLFormElement);
        return { mode: String(data.get("mode") ?? "selected"), actorUuids: data.getAll("actorUuid").map(String) };
      } },
      { action: "cancel", label: "Cancel" },
    ],
  });
  if (!value || typeof value !== "object") return undefined;
  if (value.mode === "selected") return selected;
  if (value.mode === "all") return playerCharacters;
  const chosen = new Set(value.actorUuids);
  return playerCharacters.filter((actor) => chosen.has(actor.uuid));
}

async function requestMedicalValue(title: string, label: string, action: string): Promise<string | undefined> {
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    window: { title }, content: `<label>${label} <input name="value" required maxlength="80"></label>`,
    buttons: [
      { action: "confirm", label: action, default: true, callback: (_event: Event, button: HTMLButtonElement) =>
        button.closest("form")?.querySelector<HTMLInputElement>('[name="value"]')?.value.trim() },
      { action: "cancel", label: "Cancel", callback: () => undefined },
    ],
  });
  return typeof value === "string" && value ? value : undefined;
}

async function requestMedicalRestDetails(): Promise<{ quality: "good" | "poor" | "interrupted"; evidence: string } | undefined> {
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    window: { title: "Rest Evidence" },
    content: `<label>Rest quality <select name="quality"><option value="good">Good night's rest</option><option value="poor">Poor</option><option value="interrupted">Interrupted</option></select></label>
      <label>Shelter / bedding evidence <textarea name="evidence" placeholder="Clean Bedding, shelter, camp record, or GM declaration"></textarea></label>
      <p class="hint">Poor or interrupted rest records the declaration but invents no penalty.</p>`,
    buttons: [
      { action: "confirm", label: "Continue", default: true, callback: (_event: Event, button: HTMLButtonElement) => {
        const form = button.closest(".dialog")?.querySelector("form") ?? button.closest("form");
        const data = new FormData(form as HTMLFormElement);
        return { quality: String(data.get("quality")) as "good" | "poor" | "interrupted", evidence: String(data.get("evidence") ?? "").trim() };
      } },
      { action: "cancel", label: "Cancel" },
    ],
  });
  return value && typeof value === "object" ? value : undefined;
}

async function requestContagionFields(
  sources: readonly { actor: FoundryActorDocument; item: FoundryItemDocument }[],
  actors: readonly FoundryActorDocument[],
): Promise<{ source: string; nightId: string; exposureId: string; stats: Record<string, ActorCheckStatId> } | undefined> {
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  const sourceOptions = sources.map(({ actor, item }) =>
    `<option value="${escapeHtml(`${actor.uuid}|${item.uuid}`)}">${escapeHtml(actor.name)} · ${escapeHtml(item.name)} · ${Number(item.system.currentHits ?? 0)} Hits</option>`).join("");
  const checkRows = actors.map((actor) =>
    `<label>${escapeHtml(actor.name)} Hardship Ability <select name="stat:${escapeHtml(actor.uuid)}">${hardshipStats(actor)
      .map((id) => `<option value="${id}">${escapeHtml(label(id))}</option>`).join("")}</select></label>`).join("");
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog"],
    window: { title: "Resolve Contagion" },
    content: `<p>Only explicitly selected Actors are candidates. The chosen source Actor is excluded automatically.</p>
      <label>Source Disease <select name="source">${sourceOptions}</select></label>
      <label>Night ID <input name="nightId" required maxlength="80"></label>
      <label>Exposure ID <input name="exposureId" required maxlength="120"></label>
      <fieldset><legend>Hardship Checks</legend>${checkRows}</fieldset>
      <p class="hint">Each explicit contact receives the universal Check Builder before contagion is committed.</p>`,
    buttons: [
      { action: "confirm", label: "Review Contacts", default: true, callback: (_event: Event, button: HTMLButtonElement) => {
        const form = button.closest(".dialog")?.querySelector("form") ?? button.closest("form");
        const data = new FormData(form as HTMLFormElement);
        return {
          source: String(data.get("source") ?? ""),
          nightId: String(data.get("nightId") ?? "").trim(),
          exposureId: String(data.get("exposureId") ?? "").trim(),
          stats: Object.fromEntries(actors.map((actor) =>
            [actor.uuid, String(data.get(`stat:${actor.uuid}`) ?? "robustness") as ActorCheckStatId])),
        };
      } },
      { action: "cancel", label: "Cancel" },
    ],
  });
  if (!value || typeof value !== "object" || !value.nightId || !value.exposureId) return undefined;
  return value;
}

function hardshipStats(actor: FoundryActorDocument): readonly ActorCheckStatId[] {
  return actor.type === "npc"
    ? ["score"]
    : ["robustness", "willpower", "muscle", "agility", "quickness", "finesse", "intelligence", "personality"];
}

function openNextContagionCheck(
  hub: GmOperationsHub,
  source: { actor: FoundryActorDocument; item: FoundryItemDocument },
  contacts: readonly FoundryActorDocument[],
  values: { source: string; nightId: string; exposureId: string; stats: Record<string, ActorCheckStatId> },
  checks: readonly { actorUuid: string; checkReceiptUuid: string }[],
  index: number,
): void {
  if (index >= contacts.length) {
    void commitContagion(hub, source, contacts, values, checks);
    return;
  }
  const actor = contacts[index]!;
  const statId = values.stats[actor.uuid] ?? hardshipStats(actor)[0]!;
  const context: CheckContext = { actorUuid: actor.uuid, statId, purpose: "quarrel", tags: ["treatment", "physical"] };
  openCheckBuilder(context, `${actor.name} Exposure · Hardship`, undefined, async (assembledContext, setup) => {
    const check = await api().commands.execute({
      type: "check.roll", actorUuid: actor.uuid, statId, label: `${actor.name} Exposure · Hardship`,
      request: {}, context: assembledContext, setup, createChatMessage: false,
    });
    if (!check.ok || !check.data) throw new Error(check.error ?? `The Hardship Check failed for ${actor.name}.`);
    const message = await createContagionCheckMessage(actor, check.data as Readonly<Record<string, unknown>>);
    openNextContagionCheck(hub, source, contacts, values,
      [...checks, { actorUuid: actor.uuid, checkReceiptUuid: message.uuid }], index + 1);
  });
}

async function commitContagion(
  hub: GmOperationsHub,
  source: { actor: FoundryActorDocument; item: FoundryItemDocument },
  contacts: readonly FoundryActorDocument[],
  values: { nightId: string; exposureId: string },
  checks: readonly { actorUuid: string; checkReceiptUuid: string }[],
): Promise<void> {
  const profiles = await Promise.all([source.actor, ...contacts].map((actor) => api().medical.getActorProfile(actor.uuid)));
  const sourceProfile = profiles[0]!;
  const result = await api().commands.execute({
    type: "medical.disease.resolveExposure", commandId: createCommandId(),
    expectedMedicalRevision: sourceProfile.medicalRevision,
    expectedActorRevisions: profiles.map(medicalActorExpectation),
    expectedItemRevisions: [{ itemUuid: source.item.uuid, revision: Number(source.item.system.revision ?? 0) }],
    sourceActorUuid: source.actor.uuid, diseaseItemUuid: source.item.uuid,
    exposureId: values.exposureId, nightId: values.nightId, targets: [...checks],
  });
  if (!result.ok) return ui.notifications.error(result.error ?? "Contagion resolution failed.");
  void hub.render(true);
}

async function createContagionCheckMessage(
  actor: FoundryActorDocument, result: Readonly<Record<string, unknown>>,
): Promise<FoundryChatMessageDocument> {
  return await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ actor }),
    content: `<article class="witch-iron chat-card check-card"><header><strong>Exposure · Hardship Check</strong></header><p>Hits: <strong>${Number((result as any).hits)}</strong></p></article>`,
    flags: { "witch-iron": { type: "check", result: structuredClone(result) } },
  }) as FoundryChatMessageDocument;
}

async function confirmMedicalTargets(action: string, actors: readonly FoundryActorDocument[]): Promise<boolean> {
  const DialogV2 = (foundry.applications.api as any).DialogV2;
  return Boolean(await DialogV2.confirm({
    classes: ["witch-iron", "wi-dialog"],
    window: { title: action },
    content: `<p>This will affect:</p><ul>${actors.map((actor) => `<li>${escapeHtml(actor.name)}</li>`).join("")}</ul>`,
    yes: { label: action }, no: { label: "Cancel" },
  }));
}

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
function medicalActorExpectation(profile: import("@witch-iron/contracts").MedicalActorProfile) {
  return { actorUuid: profile.actorUuid, effectRevision: profile.effectRevision, inventoryRevision: profile.inventoryRevision };
}

export function registerGmOperationsHub(): void {
  game.settings.register("witch-iron", SETTING, { name: "GM Operations Hub layout", scope: "client", config: false, type: String, default: "" });
  Hooks.on("getSceneControlButtons", (controls: Record<string, any>) => {
    if (!game.user.isGM) return;
    const tokenControls = controls.tokens ?? controls.token;
    if (tokenControls?.tools) tokenControls.tools.gmOperationsHub = {
      name: "gmOperationsHub", title: "GM Operations Hub", icon: "fa-solid fa-book-skull",
      button: true, onChange: () => openGmOperationsHub(),
    };
  });
  Hooks.on("witchIron.event", (event: { type?: string }) => {
    if (event.type?.startsWith("gmHub.")) void hub?.render(true);
  });
}

export function openGmOperationsHub(): void {
  if (!game.user.isGM) return ui.notifications.error("The GM Operations Hub is available only to Foundry GMs.");
  hub ??= new GmOperationsHub();
  void hub.render(true);
}

function readClientState(): GmHubClientStateV1 {
  const fallback: GmHubClientStateV1 = { schemaVersion: 1, left: 110, top: 70, width: 760, height: 690, activeTab: "conditions", minimized: false, pinned: false, compact: false };
  try {
    const raw = String(game.settings.get("witch-iron", SETTING) ?? "");
    if (!raw) return fallback;
    const value = JSON.parse(raw) as GmHubClientStateV1;
    return value.schemaVersion === 1 ? { ...fallback, ...value } : fallback;
  } catch { return fallback; }
}

function targetQueryFrom(data: Record<string, FormDataEntryValue>) {
  const mode = String(data.targetMode ?? "selectedTokens") as GmHubTargetMode;
  const actorUuids = split(String(data.actorUuids ?? ""));
  const tokenUuids = canvas.tokens.controlled.map((token: any) => token.document?.uuid ?? token.uuid).filter(Boolean);
  return {
    schemaVersion: 1 as const, mode,
    ...(mode === "selectedTokens" ? { tokenUuids } : {}),
    ...(actorUuids.length ? { actorUuids } : {}),
    ...(mode === "randomPlayerCharacters" ? { randomCount: Number(data.randomCount ?? 1) } : {}),
    ...(mode === "sceneActors" && data.sceneUuid ? { sceneUuid: String(data.sceneUuid) } : {}),
    ...(mode === "savedGroup" && data.savedGroupId ? { savedGroupId: String(data.savedGroupId) } : {}),
    filters: {
      mob: String(data.mobFilter ?? "include") as "include" | "exclude" | "only",
      ...(String(data.conditionFilterId ?? "") ? {
        hasCondition: { conditionId: String(data.conditionFilterId) as any, present: true },
      } : {}),
    },
  };
}

async function procedureFrom(providerId: GmHubProviderId, data: Record<string, FormDataEntryValue>, actorUuids: string[]): Promise<GmHubProcedureRequestV1> {
  const location = String(data.location ?? "") || undefined;
  if (providerId === "condition.apply") return { kind: "condition.apply", conditionId: String(data.conditionId ?? "pain") as any, rating: Number(data.rating ?? 1), ...(location ? { location: location as any } : {}), source: { kind: String(data.sourceKind ?? "gmManual") as any, label: String(data.sourceLabel ?? "GM Operations Hub") }, publicNote: String(data.publicNote ?? ""), gmAuditNote: String(data.gmAuditNote ?? "") };
  if (providerId === "condition.reduce") return { kind: "condition.reduce", conditionId: String(data.conditionId ?? "pain") as any, amount: Number(data.rating ?? 1), ...(location ? { location: location as any } : {}), source: { kind: String(data.sourceKind ?? "gmManual") as any, label: String(data.sourceLabel ?? "GM Operations Hub") }, gmAuditNote: String(data.gmAuditNote ?? "") };
  if (providerId === "condition.removeContribution" || providerId === "condition.acknowledgeInstruction") {
    const contributionIdsByActorUuid = keyedValues(String(data.contributionIds ?? ""));
    return { kind: providerId, contributionIdsByActorUuid } as GmHubProcedureRequestV1;
  }
  if (providerId === "condition.removeReversible") return { kind: "condition.removeReversible", conditionId: String(data.conditionId ?? "pain") as any, ...(location ? { location: location as any } : {}) };
  if (providerId === "effect.reconcile") return { kind: "effect.reconcile", reason: String(data.reason ?? "") };
  if (providerId === "wear.apply") return { kind: "wear.apply", itemUuid: String(data.itemUuid ?? ""), amount: Number(data.wear ?? 1), ...(location ? { location: location as any } : {}) };
  if (providerId === "wear.correct") return { kind: "wear.correct", itemUuid: String(data.itemUuid ?? ""), resultingWear: Number(data.wear ?? 0), ...(location ? { location: location as any } : {}), reason: String(data.reason ?? "") };
  if (providerId === "mob.inspect" || providerId === "mob.openRout") return { kind: providerId };
  if (providerId === "harm.createCanonicalInjury") return { mode: "canonicalInjury", targetId: String(data.injuryTargetId ?? "head-skull") as any, damageRank: Number(data.damage ?? 1), publicNote: String(data.publicNote ?? "") };
  if (providerId === "harm.incomingDamage" || providerId === "harm.finalNetDamage") {
    const sourceKind = String(data.damageSourceKind ?? "fixed");
    const source = sourceKind === "weaponBacked"
      ? { kind: "weaponBacked" as const, attackerActorUuid: String(data.attackerActorUuid ?? ""), weaponItemUuid: String(data.weaponItemUuid ?? "") }
      : sourceKind === "existingCombatResult"
        ? { kind: "existingCombatResult" as const, workflowMessageUuid: String(data.workflowMessageUuid ?? "") }
        : sourceKind === "dice"
          ? { kind: "dice" as const, count: Number(data.diceCount ?? 1), faces: Number(data.dieFaces ?? 6) }
          : sourceKind === "fixedPlusDice"
            ? { kind: "fixedPlusDice" as const, fixed: Number(data.damage ?? 0), count: Number(data.diceCount ?? 1), faces: Number(data.dieFaces ?? 6) }
            : { kind: "fixed" as const, value: Number(data.damage ?? 0) };
    if (providerId === "harm.finalNetDamage" && (source.kind === "weaponBacked" || source.kind === "existingCombatResult")) throw new Error("Final Net Damage accepts only fixed or dice sources.");
    const locationKind = String(data.locationKind ?? "general");
    const location = locationKind === "randomGeneral"
      ? { kind: "randomGeneral" as const, policy: String(data.locationRollPolicy ?? "perTarget") as "shared" | "perTarget" }
      : locationKind === "randomSpecific"
        ? { kind: "randomSpecific" as const, generalLocation: String(data.location ?? "torso") as any, policy: String(data.locationRollPolicy ?? "perTarget") as "shared" | "perTarget" }
        : locationKind === "canonicalTarget"
          ? { kind: "canonicalTarget" as const, targetId: String(data.injuryTargetId ?? "") as any }
          : { kind: "general" as const, location: String(data.location ?? "torso") as any };
    const common = {
      source: source as any, location, damageRollPolicy: String(data.rollPolicy ?? "shared") as "shared" | "perTarget",
      ...(Number(data.areaRadiusFeet ?? 0) > 0 ? { areaRadiusFeet: Number(data.areaRadiusFeet) } : {}),
      publicNote: String(data.publicNote ?? ""),
    };
    if (providerId === "harm.finalNetDamage") return { mode: "finalNetDamage", ...common, source: source as any, reason: String(data.reason ?? "") };
    return {
      mode: "incomingDamage", ...common, source,
      weaponWearPoints: Number(data.weaponWear ?? 0),
      armorWearAllocationsByActorUuid: armorAllocations(String(data.armorWearAllocations ?? "")),
    };
  }
  const makeSide = async (actorUuid: string, prefix: string, statId: ActorCheckStatId) => {
    const context = { actorUuid, statId, purpose: "quarrel" as const, tags: [] };
    const preview = await api().checks.preview(context);
    const manualValue = String(data[`${prefix}ManualRoll`] ?? "").trim();
    const manualReason = String(data[`${prefix}ManualReason`] ?? "").trim();
    const disabledRequiredModifierIds = split(String(data[`${prefix}DisabledRequired`] ?? ""));
    const forcedOptionalModifierIds = split(String(data[`${prefix}ForcedOptional`] ?? ""));
    const overrideReason = String(data[`${prefix}OverrideReason`] ?? "").trim();
    return {
      actorUuid, context,
      selection: { sourceRevision: preview.sourceRevision, selectedModifierIds: preview.defaultModifierIds, selectedManeuverIds: [] },
      rollMode: manualValue ? { kind: "manual" as const, roll: Number(manualValue), reason: manualReason } : { kind: "system" as const },
      reverse: String(data[`${prefix}Reverse`] ?? "") === "on",
      situationalModifiers: situationalModifiers(String(data[`${prefix}Situational`] ?? ""), prefix),
      ...((disabledRequiredModifierIds.length || forcedOptionalModifierIds.length || overrideReason)
        ? { override: { reason: overrideReason, disabledRequiredModifierIds, forcedOptionalModifierIds } }
        : {}),
    };
  };
  if (providerId === "quarrel.fixedHits") {
    const byActorUuid: Record<string, any> = {};
    const actingStatId = String(data.actingStatId ?? "muscle") as ActorCheckStatId;
    for (const actorUuid of actorUuids) byActorUuid[actorUuid] = await makeSide(actorUuid, "acting", actingStatId);
    return { kind: "quarrel.fixedHits", actingByActorUuid: byActorUuid, difficulty: { policy: "shared", hits: Number(data.fixedHits ?? 0), label: String(data.difficultyLabel ?? "Opposition") }, rollPolicy: "perTarget" };
  }
  if (providerId === "quarrel.opposed") {
    if (actorUuids.length !== 2) throw new Error("Enter exactly two Actor UUIDs for an opposed Quarrel.");
    return {
      kind: "quarrel.opposed",
      initiator: await makeSide(actorUuids[0]!, "initiator", String(data.initiatorStatId ?? "muscle") as ActorCheckStatId),
      opposition: await makeSide(actorUuids[1]!, "opposition", String(data.oppositionStatId ?? "muscle") as ActorCheckStatId),
      visibility: String(data.visibility ?? "public") as any,
    };
  }
  throw new Error("This provider is disabled or has no executable form.");
}

function split(value: string) { return value.split(/[\s,]+/).map((entry) => entry.trim()).filter(Boolean); }
function situationalModifiers(value: string, prefix: string) {
  return value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line, index) => {
    const [label, rawTarget, rawHits, extra] = line.split("|").map((entry) => entry.trim());
    if (!label || rawTarget === undefined || rawHits === undefined || extra !== undefined) {
      throw new Error("Situational modifier rows must use Label | target % delta | +Hits delta.");
    }
    const targetDelta = Number(rawTarget);
    const hitsDelta = Number(rawHits);
    if (!Number.isInteger(targetDelta) || !Number.isInteger(hitsDelta)) throw new Error("Situational modifier deltas must be whole numbers.");
    return { id: `gm-hub:${prefix}:${index}`, label, targetDelta, hitsDelta };
  });
}

function checkOverridesFrom(request: GmHubProcedureRequestV1) {
  const procedure = request as any;
  const sides = procedure.kind === "quarrel.opposed"
    ? [procedure.initiator, procedure.opposition]
    : procedure.kind === "quarrel.fixedHits"
      ? Object.values(procedure.actingByActorUuid ?? {})
      : [];
  return sides.flatMap((side: any, index: number) => side.override ? [{
    overrideId: `check:${index}`,
    field: "check.modifiers",
    normalValue: { requiredModifiers: "enabled", optionalModifiers: "selected normally" },
    replacementValue: {
      disabledRequiredModifierIds: side.override.disabledRequiredModifierIds,
      forcedOptionalModifierIds: side.override.forcedOptionalModifierIds,
    },
    reason: side.override.reason,
  }] : []);
}
function keyedValues(value: string): Record<string, string> {
  return Object.fromEntries(value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const separator = line.indexOf("=");
    if (separator < 1) throw new Error("Contribution rows must use Actor UUID = contribution ID.");
    return [line.slice(0, separator).trim(), line.slice(separator + 1).trim()];
  }).filter(([key, entry]) => key && entry));
}
function armorAllocations(value: string): Record<string, Array<{ armorItemUuid: string; location: any; points: number }>> {
  const result: Record<string, Array<{ armorItemUuid: string; location: any; points: number }>> = {};
  for (const line of value.split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean)) {
    const [actorUuid, armorItemUuid, location, rawPoints, extra] = line.split("|").map((entry) => entry.trim());
    if (!actorUuid || !armorItemUuid || !location || !rawPoints || extra) throw new Error("Armor Wear rows must use Actor UUID | Armor Item UUID | location | points.");
    (result[actorUuid] ??= []).push({ armorItemUuid, location, points: Number(rawPoints) });
  }
  return result;
}
function label(value: string) { return value.replace(/([A-Z])/g, " $1").replace(/^./, (entry) => entry.toUpperCase()); }
