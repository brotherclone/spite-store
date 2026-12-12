import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { DraftStore } from '../../src/create/store.js';

const hex = (c: string) => c.repeat(64);
/** A draft whose clips have these hashes. */
const draft = (id: string, ...stems: string[]) => ({
  id,
  manifest: JSON.stringify({
    id,
    clips: Object.fromEntries(stems.map((s, i) => [`c${i}`, { hash: `sha256:${hex(s)}` }])),
  }),
  lineage: '{}',
});
const stem = (c: string) => ({ hex: hex(c), bytes: new TextEncoder().encode(`stem ${c}`) });

/** Stores over one database, each as a fresh visit, with a clock that always moves on. */
function browser() {
  const factory = new IDBFactory();
  let time = 0;
  return () =>
    new DraftStore(
      () => factory,
      () => ++time,
    );
}
const broken = () =>
  new DraftStore(() => {
    throw new Error('storage is off');
  });

describe('DraftStore', () => {
  it('keeps drafts and stems between visits, latest first', async () => {
    const visit = browser();
    const first = visit();
    expect(await first.create(draft('a', 'd'))).toBe(true);
    expect(await first.create(draft('b'))).toBe(true);
    await first.save(draft('a', 'e'), stem('e'));

    const second = visit();
    expect((await second.list()).map((d) => d.id)).toEqual(['a', 'b']);
    expect(await second.get('a')).toMatchObject(draft('a', 'e'));
    expect(await second.stem(hex('e'))).toEqual(stem('e').bytes);
    expect(await second.stem(hex('d'))).toBeUndefined();
    expect(second.persistent).toBe(true);
  });

  it.each([
    ['in the browser', browser()],
    ['in memory', broken],
  ])('refuses a draft whose id is taken: %s', async (_, visit) => {
    const store = visit();
    expect(await store.create(draft('a', 'd'))).toBe(true);
    expect(await store.create(draft('a', 'e'))).toBe(false);
    expect(await store.get('a')).toMatchObject(draft('a', 'd'));
  });

  it.each([
    ['in the browser', browser()],
    ['in memory', broken],
  ])('deletes a draft with the stems no other draft uses: %s', async (_, visit) => {
    const store = visit();
    await store.create(draft('a'));
    await store.create(draft('b'));
    await store.save(draft('a', 'd'), stem('d')); // replaced by e below
    await store.save(draft('a', 'e', 'f'), stem('e'));
    await store.save(draft('a', 'e', 'f'), stem('f'));
    await store.save(draft('b', 'f'), stem('f'));
    await store.delete('a');
    expect((await store.list()).map((d) => d.id)).toEqual(['b']);
    expect(await store.get('a')).toBeUndefined();
    expect(await store.stem(hex('d'))).toBeUndefined();
    expect(await store.stem(hex('e'))).toBeUndefined();
    expect(await store.stem(hex('f'))).toEqual(stem('f').bytes);
  });

  it('deletes them from the browser too', async () => {
    const visit = browser();
    const store = visit();
    await store.create(draft('a'));
    await store.save(draft('a', 'd'), stem('d'));
    await visit().delete('a');
    const later = visit();
    expect(await later.list()).toEqual([]);
    expect(await later.stem(hex('d'))).toBeUndefined();
  });

  it('works for one visit when every access throws, and says so', async () => {
    const store = broken();
    expect(await store.list()).toEqual([]);
    expect(store.persistent).toBe(false);
    expect(await store.create(draft('a'))).toBe(true);
    await store.save(draft('a', 'd'), stem('d'));
    expect((await store.list()).map((d) => d.id)).toEqual(['a']);
    expect(await store.stem(hex('d'))).toEqual(stem('d').bytes);
    await store.delete('a');
    expect(await store.list()).toEqual([]);
  });

  it('loses nothing from this visit when storage fails part way', async () => {
    const factory = new IDBFactory();
    const store = new DraftStore(() => factory);
    await store.create(draft('a'));
    await store.save(draft('a', 'd'), stem('d'));
    const opened = await (store as unknown as { open(): Promise<IDBDatabase> }).open();
    opened.close(); // every transaction now throws
    await store.save(draft('a', 'd', 'e'), stem('e'));
    expect(store.persistent).toBe(false);
    expect(await store.get('a')).toMatchObject(draft('a', 'd', 'e'));
    expect(await store.stem(hex('d'))).toEqual(stem('d').bytes);
    expect(await store.stem(hex('e'))).toEqual(stem('e').bytes);
  });
});
