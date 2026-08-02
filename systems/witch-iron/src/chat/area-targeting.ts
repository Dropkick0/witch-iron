import type { AreaCenterIntentV1 } from "@witch-iron/contracts";

export async function confirmAreaTargeting(input: { radiusFeet: number; centerTokenUuid: string; centerTokenName: string; initiatorTokenUuid: string; includeSelf: boolean }): Promise<AreaCenterIntentV1 | undefined> {
  const sceneUuid = (canvas as any).scene?.uuid;
  if (!sceneUuid) return undefined;
  const DialogV2 = (foundry.applications.api as unknown as { DialogV2: { wait(options: Record<string, unknown>): Promise<unknown> } }).DialogV2;
  const affected = visibleAffectedPreview(input.centerTokenUuid, input.radiusFeet, input.initiatorTokenUuid, input.includeSelf);
  const value = await DialogV2.wait({
    classes: ["witch-iron", "wi-dialog", "wi-area-targeting-dialog"], position: { width: 560, height: "auto" },
    window: { title: "Choose Area Center", resizable: true }, rejectClose: false,
    content: `<section class="wi-area-targeting" data-wi-surface="workflow-area-targeting"><header><span class="wi-eyebrow">Area ${input.radiusFeet / 5}</span><strong>${input.radiusFeet} ft radius</strong></header><div class="wi-area-targeting__center"><i class="fa-solid fa-crosshairs" aria-hidden="true"></i><span>Centered on <b>${foundry.utils.escapeHTML(input.centerTokenName)}</b></span></div><p>Every eligible Token whose footprint touches the radius is affected. ${input.includeSelf ? "This Weapon also affects its wielder." : "This Weapon excludes its wielder."} The server validates the final set; hidden Tokens are not shown here.</p><details><summary>Visible affected preview (${affected.length})</summary><ul>${affected.map((name) => `<li>${foundry.utils.escapeHTML(name)}</li>`).join("") || "<li>No visible Tokens in preview.</li>"}</ul></details></section>`,
    buttons: [
      { action: "confirm", label: "Use Target Center", default: true, callback: () => "token" },
      { action: "point", label: "Choose Canvas Point", callback: () => "point" },
      { action: "cancel", label: "Cancel" },
    ],
  });
  if (value === "token") return { kind: "tokenCenter", sceneUuid, tokenUuid: input.centerTokenUuid };
  if (value === "point") return await chooseCanvasPoint(sceneUuid);
  return undefined;
}

async function chooseCanvasPoint(sceneUuid: string): Promise<AreaCenterIntentV1 | undefined> {
  const stage = (canvas as any).stage;
  if (!stage?.once) throw new Error("The active canvas cannot select an Area point.");
  ui.notifications.info("Click the canvas to place the Area center. Press Escape to cancel.");
  return await new Promise((resolve) => {
    let settled = false;
    const finish = (value?: AreaCenterIntentV1) => {
      if (settled) return;
      settled = true;
      globalThis.removeEventListener("keydown", onKey);
      resolve(value);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      finish();
    };
    globalThis.addEventListener("keydown", onKey, { once: true });
    stage.once("pointerdown", (event: any) => {
      const local = stage.toLocal?.(event.global) ?? event.global;
      const snapped = (canvas as any).grid?.getSnappedPoint?.({ x: Number(local.x), y: Number(local.y) }) ?? local;
      finish({ kind: "scenePoint", sceneUuid, x: Number(snapped.x), y: Number(snapped.y) });
    });
  });
}

function visibleAffectedPreview(centerTokenUuid: string, radiusFeet: number, initiatorTokenUuid: string, includeSelf: boolean): string[] {
  const tokens = (canvas.tokens?.placeables ?? []) as any[];
  const center = tokens.find((token) => (token.document?.uuid ?? token.uuid) === centerTokenUuid);
  if (!center) return [];
  const gridSize = Number((canvas as any).grid?.size ?? 100);
  const gridDistance = Number((canvas as any).scene?.grid?.distance ?? 5);
  const point = { x: Number(center.center?.x ?? center.x), y: Number(center.center?.y ?? center.y) };
  return tokens.filter((token) => !token.document?.hidden && token.actor)
    .filter((token) => includeSelf || (token.document?.uuid ?? token.uuid) !== initiatorTokenUuid)
    .filter((token) => {
    const bounds = token.bounds ?? { left: token.x, top: token.y, right: token.x + token.w, bottom: token.y + token.h };
    const nearest = { x: Math.max(bounds.left, Math.min(point.x, bounds.right)), y: Math.max(bounds.top, Math.min(point.y, bounds.bottom)) };
    return Math.hypot(point.x - nearest.x, point.y - nearest.y) / gridSize * gridDistance <= radiusFeet;
  }).map((token) => String(token.name)).sort((a, b) => a.localeCompare(b));
}
