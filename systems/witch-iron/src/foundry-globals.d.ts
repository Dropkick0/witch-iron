declare const Hooks: {
  once(event: string, callback: (...args: unknown[]) => unknown): void;
  callAll(event: string, ...args: unknown[]): void;
};

declare const game: {
  witchIron?: { api: import("@witch-iron/contracts").WitchIronSystemApi };
  settings: {
    register(namespace: string, key: string, data: Record<string, unknown>): void;
    get(namespace: string, key: string): unknown;
  };
};

declare const CONFIG: {
  Actor: {
    dataModels: Record<string, unknown>;
  };
};

declare const foundry: {
  abstract: {
    TypeDataModel: new (...args: unknown[]) => {
      prepareDerivedData(): void;
    };
  };
  data: {
    fields: {
      ArrayField: new (...args: unknown[]) => unknown;
      BooleanField: new (...args: unknown[]) => unknown;
      HTMLField: new (...args: unknown[]) => unknown;
      NumberField: new (...args: unknown[]) => unknown;
      ObjectField: new (...args: unknown[]) => unknown;
      SchemaField: new (...args: unknown[]) => unknown;
      StringField: new (...args: unknown[]) => unknown;
    };
  };
  applications: {
    api: {
      HandlebarsApplicationMixin<T extends new (...args: any[]) => any>(base: T): T;
    };
    sheets: {
      ActorSheetV2: new (...args: any[]) => {
        actor: FoundryActorDocument;
        isEditable: boolean;
        _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>>;
      };
    };
  };
  documents: {
    collections: {
      Actors: {
        registerSheet(namespace: string, sheet: unknown, options: Record<string, unknown>): void;
      };
    };
  };
  utils: {
    escapeHTML(value: string): string;
  };
};

interface FoundryActorDocument {
  documentName: "Actor";
  uuid: string;
  name: string;
  isOwner: boolean;
  system: {
    abilities?: Partial<Record<import("@witch-iron/contracts").AbilityId, { value: number; bonus: number }>>;
    stats?: { score?: number; [key: string]: unknown };
    conditions?: import("@witch-iron/contracts").RatedCondition[];
    [key: string]: unknown;
  };
  update(changes: Record<string, unknown>): Promise<unknown>;
}

declare function fromUuid(uuid: string): Promise<FoundryActorDocument | null>;

declare const ChatMessage: {
  getSpeaker(data?: Record<string, unknown>): Record<string, unknown>;
  create(data: Record<string, unknown>): Promise<unknown>;
};

declare const ui: {
  notifications: {
    error(message: string): void;
  };
};
