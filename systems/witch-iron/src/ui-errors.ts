export interface UiErrorPresentation {
  readonly title: string;
  readonly message: string;
  readonly recovery: string;
  readonly changedState: boolean;
  readonly code?: string;
}

const KNOWN: Readonly<Record<string, Omit<UiErrorPresentation, "code">>> = Object.freeze({
  GM_HUB_NO_ELIGIBLE_TARGETS: {
    title: "No eligible targets",
    message: "The current target rule did not find an Actor this procedure can affect.",
    recovery: "Select an eligible Actor token or change the target rule, then prepare the preview again.",
    changedState: false,
  },
  STALE_REVISION: {
    title: "The state changed",
    message: "This preview was prepared from an older revision and was not applied.",
    recovery: "Review the current state and prepare a new preview.",
    changedState: false,
  },
  FORBIDDEN: {
    title: "You cannot perform that action",
    message: "Your current user does not control the required Actor or operation.",
    recovery: "Use an owned Actor or ask the Gamemaster to perform the action.",
    changedState: false,
  },
});

export function presentUiError(value: unknown, fallback = "The action could not be completed."): UiErrorPresentation {
  const raw = value instanceof Error ? value.message : String(value ?? "");
  const code = Object.keys(KNOWN).find((candidate) => raw.includes(candidate));
  if (code) return Object.freeze({ ...KNOWN[code]!, code });
  if (/revision|stale/iu.test(raw)) return Object.freeze({ ...KNOWN.STALE_REVISION!, code: "STALE_REVISION" });
  if (/permission|forbidden|do not own|only a GM/iu.test(raw)) return Object.freeze({ ...KNOWN.FORBIDDEN!, code: "FORBIDDEN" });
  return Object.freeze({
    title: "Action not completed",
    message: raw.trim() || fallback,
    recovery: "Review the current selections and try again. No change was committed unless a completed result says otherwise.",
    changedState: false,
  });
}

export function notifyUiError(value: unknown, fallback?: string): number | void {
  const error = presentUiError(value, fallback);
  return ui.notifications.error(`${error.title}. ${error.message} ${error.recovery}`);
}

export function renderUiErrorState(value: unknown, fallback?: string): string {
  const error = presentUiError(value, fallback);
  const safe = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  return `<section class="wi-error-state" data-wi-surface="notification-error-recovery" role="alert"><i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i><div><strong>${safe(error.title)}</strong><span>${safe(error.message)}</span><small>${safe(error.recovery)}</small></div><button type="button" data-action="retry">Retry</button></section>`;
}
