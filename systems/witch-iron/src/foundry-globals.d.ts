declare const Hooks: {
  once(event: string, callback: (...args: unknown[]) => unknown): number;
  on(event: string, callback: (...args: any[]) => unknown): number;
  off(event: string, hookId: number): void;
  callAll(event: string, ...args: unknown[]): void;
};

declare const game: {
  witchIron?: {
    api: import("@witch-iron/contracts").WitchIronSystemApi;
    themes: import("./ui-foundation.ts").WitchIronThemeApi;
  };
  settings: {
    register(namespace: string, key: string, data: Record<string, unknown>): void;
    get(namespace: string, key: string): unknown;
    set(namespace: string, key: string, value: unknown): Promise<unknown>;
  };
  i18n: { localize(key: string): string };
  user: FoundryUser;
  users: Iterable<FoundryUser> & { get(id: string): FoundryUser | undefined };
  messages?: Iterable<FoundryChatMessageDocument>;
  actors?: Iterable<FoundryActorDocument> & { get(id: string): FoundryActorDocument | undefined };
  items?: Iterable<FoundryItemDocument>;
  journal?: Iterable<FoundryJournalEntryDocument>;
  scenes?: Iterable<{ tokens: Iterable<{ actor?: FoundryActorDocument | null }> }>;
  socket: {
    on(channel: string, callback: (payload: any) => void): void;
    emit(channel: string, payload: any, options?: { recipients?: string[] }): void;
  };
};

interface FoundryUser {
  id: string;
  name: string;
  isGM: boolean;
  active: boolean;
  character?: FoundryActorDocument | null;
  _source?: { character?: string | null };
  targets: Set<{ actor?: FoundryActorDocument }>;
}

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
    operators?: {
      ForcedReplacement?: {
        create<T>(value: T): unknown;
        get<T>(value: T): T;
      };
    };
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
      ApplicationV2: new (...args: any[]) => {
        render(force?: boolean): Promise<unknown>;
        close(): Promise<unknown>;
        element: HTMLElement;
        _onRender(context: unknown, options: unknown): void;
      };
      HandlebarsApplicationMixin<T extends new (...args: any[]) => any>(base: T): T;
    };
    sheets: {
      ActorSheetV2: new (...args: any[]) => {
        actor: FoundryActorDocument;
        isEditable: boolean;
        _prepareContext(options: Record<string, unknown>): Promise<Record<string, unknown>>;
        _preparePartContext(partId: string, context: Record<string, any>, options: Record<string, unknown>): Promise<Record<string, any>>;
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
    randomID(length?: number): string;
  };
};

interface FoundryActorDocument {
  documentName: "Actor";
  id?: string;
  uuid: string;
  name: string;
  img?: string;
  type?: string;
  isOwner: boolean;
  items: {
    get(id: string): FoundryItemDocument | undefined;
    [Symbol.iterator](): Iterator<FoundryItemDocument>;
  };
  system: {
    abilities?: Partial<Record<import("@witch-iron/contracts").AbilityId, { value: number; bonus: number }>>;
    stats?: { score?: number; [key: string]: unknown };
    luck?: { value: number; max: number };
    conditions?: import("@witch-iron/contracts").RatedCondition[];
    effects?: import("@witch-iron/contracts").ActorEffectState;
    combatInstincts?: import("@witch-iron/contracts").CombatInstinctProfile;
    mob?: import("@witch-iron/contracts").MobStateV1;
    inventory?: import("@witch-iron/contracts").InventoryStateV1;
    [key: string]: unknown;
  };
  update(changes: Record<string, unknown>): Promise<unknown>;
  sheet: { render(force?: boolean): unknown };
  createEmbeddedDocuments(type: "Item", data: Record<string, unknown>[], options?: Record<string, unknown>): Promise<FoundryItemDocument[]>;
  deleteEmbeddedDocuments?(type: "Item", ids: string[], options?: Record<string, unknown>): Promise<unknown>;
  testUserPermission?(user: string | FoundryUser, level: "OWNER"): boolean;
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

interface FoundryChatMessageDocument {
  documentName: "ChatMessage";
  uuid: string;
  flags: { witchIron?: {
    combatWorkflow?: import("@witch-iron/contracts").CombatWorkflowRecord;
    mobAttackSequence?: import("@witch-iron/contracts").MobAttackSequence;
    resolution?: import("@witch-iron/contracts").ResolutionRecordV1;
  } };
  update(changes: Record<string, unknown>): Promise<unknown>;
}

interface FoundryJournalEntryDocument {
  documentName: "JournalEntry";
  id: string;
  uuid: string;
  name: string;
  flags: { witchIron?: { gmHubStore?: boolean; gmHubState?: import("@witch-iron/contracts").GmHubWorldStateV1 } };
  update(changes: Record<string, unknown>, options?: Record<string, unknown>): Promise<unknown>;
  delete?(options?: Record<string, unknown>): Promise<unknown>;
  sheet?: { close(options?: Record<string, unknown>): Promise<unknown> | unknown };
}

declare function fromUuid(uuid: string): Promise<FoundryActorDocument | FoundryItemDocument | FoundryChatMessageDocument | FoundryJournalEntryDocument | null>;

declare const Item: {
  create(data: Record<string, unknown>, options?: { parent?: FoundryActorDocument }): Promise<FoundryItemDocument>;
};

declare const Actor: {
  create(data: Record<string, unknown>): Promise<FoundryActorDocument>;
};

declare const ChatMessage: {
  getSpeaker(data?: Record<string, unknown>): Record<string, unknown>;
  create(data: Record<string, unknown>): Promise<FoundryChatMessageDocument>;
};

declare const JournalEntry: {
  create(data: Record<string, unknown>, options?: Record<string, unknown>): Promise<FoundryJournalEntryDocument>;
};

declare const canvas: {
  tokens: { controlled: Array<{ actor?: FoundryActorDocument }>; placeables: Array<{ actor?: FoundryActorDocument; isTargeted?: boolean; [key: string]: any }> };
  grid?: { size?: number };
  scene?: { name?: string };
};

declare const PIXI: any;

declare const ui: {
  chat?: { render(options?: { force?: boolean }): Promise<unknown> | unknown };
  notifications: {
    error(message: string): void;
    info(message: string): void;
    warn(message: string): void;
  };
};
