export interface WitchIronMessageLike {
  documentName?: string;
  flags?: Readonly<Record<string, unknown>>;
}

/**
 * Foundry stores system-scoped flags under the literal system ID. Older Witch
 * Iron documents used the camel-cased compatibility namespace, so readers must
 * accept both while all new writes continue to use the official system ID.
 */
export function readWitchIronMessageFlags(
  message: WitchIronMessageLike | null | undefined,
): Readonly<Record<string, unknown>> | undefined {
  if (message?.documentName !== "ChatMessage") return undefined;
  const flags = message.flags as Record<string, unknown> | undefined;
  const current = flags?.["witch-iron"];
  if (current && typeof current === "object") return current as Readonly<Record<string, unknown>>;
  const legacy = flags?.witchIron;
  return legacy && typeof legacy === "object"
    ? legacy as Readonly<Record<string, unknown>>
    : undefined;
}
