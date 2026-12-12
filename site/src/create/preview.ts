/** The URL the preview player loads the draft from. Nothing is served there: `previewFetch` is. */
export const DRAFT_URL = '/create/draft.json';

const STEM = /^\/stems\/([0-9a-f]{64})\.flac$/;

export interface PreviewDeps {
  /** The page's URL. */
  href: string;
  /** The draft's current manifest bytes. */
  manifest: () => Uint8Array;
  /** A stem kept in the browser, by its lowercase hex sha256. */
  stem: (hex: string) => Promise<Uint8Array | undefined>;
  fetch: typeof fetch;
}

/**
 * The preview player's `fetch`: the draft and the stems kept in the browser come from here, and
 * every other request (the parent's stems) goes to the site.
 */
export function previewFetch(deps: PreviewDeps): typeof fetch {
  const answer = (bytes: Uint8Array, type: string) =>
    new Response(new Uint8Array(bytes), { headers: { 'Content-Type': type } });
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, deps.href);
    if (url.origin === new URL(deps.href).origin) {
      if (url.pathname === DRAFT_URL) return answer(deps.manifest(), 'application/json');
      const hex = STEM.exec(url.pathname)?.[1];
      const stem = hex === undefined ? undefined : await deps.stem(hex);
      if (stem) return answer(stem, 'audio/flac');
    }
    return deps.fetch(input, init);
  };
}
