import type { WitchIronSystemApi } from "@witch-iron/contracts";

declare global {
  const Hooks: {
    once(event: string, callback: (...args: unknown[]) => unknown): void;
    on(event: string, callback: (...args: unknown[]) => unknown): void;
  };

  const game: {
    user: { isGM: boolean };
    witchIron?: { api: WitchIronSystemApi };
    witchIronAiGm?: unknown;
  };
}

export {};
