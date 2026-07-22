/**
 * Foundry V14's browser runtime does not guarantee Web Crypto randomUUID().
 * Prefer Foundry's supported generator and retain Web Crypto only as a
 * non-Foundry test/runtime fallback.
 */
export function createCommandId(): string {
  const utils = (globalThis as typeof globalThis & { foundry?: { utils?: { randomID?: (length?: number) => string } } }).foundry?.utils;
  if (typeof utils?.randomID === "function") return utils.randomID(32);

  const webCrypto = globalThis.crypto as Crypto & { randomUUID?: () => string };
  if (typeof webCrypto?.randomUUID === "function") return webCrypto.randomUUID();
  if (typeof webCrypto?.getRandomValues === "function") {
    const bytes = webCrypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6]! & 0x0f) | 0x40;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    const hex = [...bytes].map((value) => value.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error("No secure command ID generator is available.");
}

/** Generate a 16-character ID suitable for a Foundry Document. */
export function createDocumentId(): string {
  const utils = (globalThis as typeof globalThis & { foundry?: { utils?: { randomID?: (length?: number) => string } } }).foundry?.utils;
  if (typeof utils?.randomID === "function") return utils.randomID();

  return createCommandId().replace(/[^A-Za-z0-9]/g, "").slice(0, 16);
}
