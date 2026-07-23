import { formationOffsets, normalizeMobState } from "./mob-state.ts";

const formations = new WeakMap<object, any>();

export function registerMobFormationRenderer(): void {
  Hooks.on("canvasReady", refreshAllFormations);
  for (const hook of ["refreshToken", "updateToken", "updateActor"]) Hooks.on(hook, refreshAllFormations);
  Hooks.on("deleteToken", (token: object) => destroyFormation(token));
}

export function refreshAllFormations(): void {
  for (const token of canvas?.tokens?.placeables ?? []) refreshFormation(token as any);
}

export function refreshFormation(token: any): void {
  destroyFormation(token);
  const actor = token?.actor as FoundryActorDocument | undefined;
  if (!actor) return;
  const mob = normalizeMobState(actor.system.mob, actor.uuid);
  if (!mob.enabled || mob.bodies <= 0 || mob.formation.representativeCap <= 0) return;
  try {
    const container = new PIXI.Container();
    container.eventMode = "none";
    container.interactiveChildren = false;
    container.visible = token.visible !== false && token.document?.hidden !== true;
    const offsets = formationOffsets(mob.formation, mob.bodies);
    const gridSize = Number(canvas?.grid?.size ?? 100);
    for (const offset of offsets) {
      const sprite = PIXI.Sprite.from(actor.img ?? "icons/svg/mystery-man.svg");
      sprite.anchor?.set?.(0.5, 0.5);
      sprite.width = gridSize * 0.34;
      sprite.height = gridSize * 0.34;
      sprite.alpha = 0.58;
      sprite.tint = 0x6f171d;
      sprite.position?.set?.(offset.x * gridSize, offset.y * gridSize);
      sprite.eventMode = "none";
      container.addChild(sprite);
    }
    if (token.addChildAt) token.addChildAt(container, 0);
    else token.addChild?.(container);
    formations.set(token, container);
  } catch (error) {
    console.warn("Witch Iron | Mob formation decoration unavailable; authoritative Mob state is unchanged.", error);
  }
}

function destroyFormation(token: object): void {
  const existing = formations.get(token);
  if (!existing) return;
  existing.parent?.removeChild?.(existing);
  existing.destroy?.({ children: true });
  formations.delete(token);
}
