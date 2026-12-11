import { describe, expect, it } from 'vitest';
import { DRAFT_URL, previewFetch } from '../../src/create/preview.js';

const bytes = (s: string) => new TextEncoder().encode(s);
const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

function setup() {
  const network: string[] = [];
  let manifest = bytes('{"v":1}');
  const fetchImpl = previewFetch({
    href: 'https://site.test/create/?fork=x',
    manifest: () => manifest,
    stem: async (hex) => (hex === A ? bytes('local stem') : undefined),
    fetch: (async (input: RequestInfo | URL) => {
      network.push(String(input));
      return new Response('from the site');
    }) as typeof fetch,
  });
  return { fetchImpl, network, edit: (s: string) => void (manifest = bytes(s)) };
}

describe('previewFetch', () => {
  it("answers the draft's URL with its current bytes", async () => {
    const { fetchImpl, network, edit } = setup();
    expect(await (await fetchImpl(`https://site.test${DRAFT_URL}?r=1`)).text()).toBe('{"v":1}');
    edit('{"v":2}');
    expect(await (await fetchImpl(`https://site.test${DRAFT_URL}?r=2`)).json()).toEqual({ v: 2 });
    expect(network).toEqual([]);
  });

  it('serves a swapped stem from the browser', async () => {
    const { fetchImpl, network } = setup();
    const response = await fetchImpl(`https://site.test/stems/${A}.flac`);
    expect(response.ok).toBe(true);
    expect(await response.text()).toBe('local stem');
    expect(network).toEqual([]);
  });

  it('fetches everything else', async () => {
    const { fetchImpl, network } = setup();
    const urls = [`https://site.test/stems/${B}.flac`, `https://other.test/stems/${A}.flac`];
    for (const url of urls) {
      expect(await (await fetchImpl(url)).text()).toBe('from the site');
    }
    expect(network).toEqual(urls);
  });
});
