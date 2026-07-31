let liveRegion: HTMLElement | undefined;

export function announceUiStatus(message: string): void {
  if (typeof document === "undefined" || !message.trim()) return;
  if (!liveRegion?.isConnected) {
    liveRegion = document.createElement("div");
    liveRegion.className = "wi-ui-live-region";
    liveRegion.setAttribute("role", "status");
    liveRegion.setAttribute("aria-live", "polite");
    liveRegion.setAttribute("aria-atomic", "true");
    document.body.append(liveRegion);
  }
  liveRegion.textContent = "";
  requestAnimationFrame(() => { if (liveRegion) liveRegion.textContent = message; });
}

export function isVisibleFocusTarget(element: HTMLElement | null | undefined): element is HTMLElement {
  if (!element?.isConnected) return false;
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
}

export function restoreUiFocus(opener: HTMLElement | null | undefined, fallback?: HTMLElement | null): void {
  const target = isVisibleFocusTarget(opener) ? opener : isVisibleFocusTarget(fallback) ? fallback : undefined;
  target?.focus({ preventScroll: true });
}

export function setAsyncControlState(control: HTMLElement, pending: boolean, pendingLabel = "Working…"): void {
  control.setAttribute("aria-busy", String(pending));
  control.dataset.state = pending ? "pending" : "";
  if (control instanceof HTMLButtonElement) {
    if (pending) {
      control.dataset.wiIdleLabel = control.textContent ?? "";
      control.dataset.wiIdleDisabled = String(control.disabled);
      control.disabled = true;
      control.textContent = pendingLabel;
    } else {
      control.disabled = control.dataset.wiIdleDisabled === "true";
      if (control.dataset.wiIdleLabel !== undefined) control.textContent = control.dataset.wiIdleLabel;
      delete control.dataset.wiIdleLabel;
      delete control.dataset.wiIdleDisabled;
    }
  }
}

/** Keep anatomical location out of ordinary Condition workflows. */
export function bindContextualConditionLocations(root: ParentNode): void {
  root.querySelectorAll<HTMLSelectElement>("[data-wi-condition-selector]").forEach((condition) => {
    const scope = condition.closest<HTMLElement>("[data-condition-entry], .gm-hub-grid") ?? root;
    const field = scope.querySelector<HTMLElement>("[data-wi-condition-location-field]");
    const location = field?.querySelector<HTMLSelectElement>("select");
    if (!field || !location) return;
    const synchronize = () => {
      const available = condition.value === "trauma";
      field.hidden = !available;
      location.disabled = !available;
      if (!available) location.value = "";
    };
    if (condition.dataset.wiConditionLocationBound !== "true") {
      condition.dataset.wiConditionLocationBound = "true";
      condition.addEventListener("change", synchronize);
    }
    synchronize();
  });
}
