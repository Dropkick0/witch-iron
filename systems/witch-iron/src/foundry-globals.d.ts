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
  Item: {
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
      ItemSheetV2: new (...args: any[]) => {
        item: FoundryItemDocument;
        isEditable: boolean;
        _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>>;
        _processFormData(event: unknown, form: unknown, formData: unknown): Record<string, any>;
      };
    };
  };
  documents: {
    collections: {
      Actors: {
        registerSheet(namespace: string, sheet: unknown, options: Record<string, unknown>): void;
      };
      Items: {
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
  items: {
    get(id: string): FoundryItemDocument | undefined;
    [Symbol.iterator](): Iterator<FoundryItemDocument>;
  };
  system: {
    abilities?: Partial<Record<import("@witch-iron/contracts").AbilityId, { value: number; bonus: number }>>;
    stats?: { score?: number; [key: string]: unknown };
    conditions?: import("@witch-iron/contracts").RatedCondition[];
    [key: string]: unknown;
  };
  update(changes: Record<string, unknown>): Promise<unknown>;
  createEmbeddedDocuments(type: "Item", data: Record<string, unknown>[]): Promise<FoundryItemDocument[]>;
}

interface FoundryItemDocument {
  documentName: "Item";
  id: string;
  uuid: string;
  name: string;
  type: string;
  isOwner: boolean;
  parent: FoundryActorDocument | null;
  system: Record<string, any>;
  sheet: { render(force?: boolean): unknown };
  update(changes: Record<string, unknown>): Promise<unknown>;
}

declare function fromUuid(uuid: string): Promise<FoundryActorDocument | FoundryItemDocument | null>;

declare const Item: {
  create(data: Record<string, unknown>, options?: { parent?: FoundryActorDocument }): Promise<FoundryItemDocument>;
};

declare const ChatMessage: {
  getSpeaker(data?: Record<string, unknown>): Record<string, unknown>;
  create(data: Record<string, unknown>): Promise<unknown>;
};

declare const ui: {
  notifications: {
    error(message: string): void;
  };
};
