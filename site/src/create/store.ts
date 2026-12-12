import { clipStems } from '@spite-store/bundle';

/** Drafts and their stems, kept in the browser, or for this visit only when it won't keep them. */

export interface Draft {
  id: string;
  manifest: string;
  lineage: string;
  /** When it last changed, in milliseconds. Only orders the list; never exported. */
  updated: number;
}

const DATABASE = 'spite-creator';

const hexes = (draft: Draft): string[] =>
  [...clipStems(JSON.parse(draft.manifest)).keys()].map((h) => h.slice('sha256:'.length));

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('storage request failed'));
  });

export class DraftStore {
  /** False once the browser's storage has failed: from then on drafts last only for this visit. */
  persistent = true;
  // Everything read or written in this visit, so a storage failure part way loses none of it.
  private readonly drafts = new Map<string, Draft>();
  private readonly stems = new Map<string, Uint8Array>();
  private database: Promise<IDBDatabase> | null = null;

  /** `factory` is called, not passed, because merely reading `indexedDB` can throw. */
  constructor(
    private readonly factory: () => IDBFactory,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private open(): Promise<IDBDatabase> {
    this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.factory().open(DATABASE, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('drafts', { keyPath: 'id' });
        request.result.createObjectStore('stems');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('storage failed to open'));
      request.onblocked = () => reject(new Error('storage is blocked by another tab'));
    });
    return this.database;
  }

  /** Runs `work` in one transaction, which is complete when this resolves. */
  private async stored<T>(
    mode: IDBTransactionMode,
    work: (drafts: IDBObjectStore, stems: IDBObjectStore) => Promise<T>,
  ): Promise<T> {
    const database = await this.open();
    const transaction = database.transaction(['drafts', 'stems'], mode);
    const done = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = transaction.onerror = () =>
        reject(transaction.error ?? new Error('storage transaction failed'));
    });
    const [result] = await Promise.all([
      work(transaction.objectStore('drafts'), transaction.objectStore('stems')),
      done,
    ]);
    return result;
  }

  /** `stored`, or `fallback` when the browser's storage fails now or has failed before. */
  private async attempt<T>(
    mode: IDBTransactionMode,
    work: (drafts: IDBObjectStore, stems: IDBObjectStore) => Promise<T>,
    fallback: () => T,
  ): Promise<T> {
    if (!this.persistent) return fallback();
    try {
      return await this.stored(mode, work);
    } catch {
      this.persistent = false;
      return fallback();
    }
  }

  /** Every draft, latest first. */
  async list(): Promise<Draft[]> {
    const drafts = await this.attempt(
      'readonly',
      (all) => settled(all.getAll() as IDBRequest<Draft[]>),
      () => [...this.drafts.values()],
    );
    for (const draft of drafts) this.drafts.set(draft.id, draft);
    return [...drafts].sort((a, b) => b.updated - a.updated || (a.id < b.id ? -1 : 1));
  }

  async get(id: string): Promise<Draft | undefined> {
    const draft = await this.attempt(
      'readonly',
      (all) => settled(all.get(id) as IDBRequest<Draft | undefined>),
      () => this.drafts.get(id),
    );
    if (draft) this.drafts.set(id, draft);
    return draft;
  }

  /** Saves a new draft. Returns false, saving nothing, when there is one with its id already. */
  async create(given: Omit<Draft, 'updated'>): Promise<boolean> {
    const draft = { ...given, updated: this.now() };
    const created = await this.attempt(
      'readwrite',
      async (all) => {
        if ((await settled(all.getKey(draft.id))) !== undefined) return false;
        await settled(all.put(draft));
        return true;
      },
      () => !this.drafts.has(draft.id),
    );
    if (created) this.drafts.set(draft.id, draft);
    return created;
  }

  /** Saves a draft, and a new stem of it by its lowercase hex sha256, together. */
  async save(
    given: Omit<Draft, 'updated'>,
    stem?: { hex: string; bytes: Uint8Array },
  ): Promise<void> {
    const draft = { ...given, updated: this.now() };
    this.drafts.set(draft.id, draft);
    if (stem) this.stems.set(stem.hex, stem.bytes);
    await this.attempt(
      'readwrite',
      async (all, stems) => {
        await Promise.all([
          settled(all.put(draft)),
          ...(stem ? [settled(stems.put(stem.bytes, stem.hex))] : []),
        ]);
      },
      () => undefined,
    );
  }

  /** A stem kept here, by its lowercase hex sha256. */
  async stem(hex: string): Promise<Uint8Array | undefined> {
    const known = this.stems.get(hex);
    if (known) return known;
    const bytes = await this.attempt(
      'readonly',
      (_, stems) => settled(stems.get(hex) as IDBRequest<Uint8Array | undefined>),
      () => undefined,
    );
    if (bytes) this.stems.set(hex, bytes);
    return bytes;
  }

  /** Deletes a draft, and every stem no remaining draft uses. */
  async delete(id: string): Promise<void> {
    this.drafts.delete(id);
    const unused = (keys: Iterable<string>, remaining: Iterable<Draft>) => {
      const used = new Set([...remaining].flatMap(hexes));
      return [...keys].filter((hex) => !used.has(hex));
    };
    for (const hex of unused(this.stems.keys(), this.drafts.values())) this.stems.delete(hex);
    await this.attempt(
      'readwrite',
      async (all, stems) => {
        await settled(all.delete(id));
        const remaining = await settled(all.getAll() as IDBRequest<Draft[]>);
        const keys = (await settled(stems.getAllKeys())) as string[];
        await Promise.all(unused(keys, remaining).map((hex) => settled(stems.delete(hex))));
      },
      () => undefined,
    );
  }
}
