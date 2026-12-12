/**
 * The frame every static page shares: the head (charset, viewport, title, description, the font
 * kit and the shared stylesheet) and the Marquee with the site navigation. Track pages and
 * editorial pages render through `renderShell`; the player page, a Vite HTML entry, gets the same
 * navigation from `renderNav` through the build plugin's `transformIndexHtml` hook.
 */

import { escapeHtml } from './escape.js';

export interface NavLink {
  href: string;
  label: string;
}

/** Play, Notes, then each static page by its title, in slug order. */
export function siteNav(pages: readonly { slug: string; title: string }[]): NavLink[] {
  return [
    { href: '/', label: 'Play' },
    { href: '/notes/', label: 'Notes' },
    ...[...pages]
      .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
      .map((p) => ({ href: `/${p.slug}/`, label: p.title })),
  ];
}

/**
 * The `<nav>`, its first line unindented and the rest indented by `indent`, so it can replace a
 * marker in place. `current` is the href of the current section, if the page is in one.
 */
export function renderNav(nav: readonly NavLink[], current?: string, indent = ''): string {
  const links = nav.map(
    (l) =>
      `${indent}  <a href="${escapeHtml(l.href)}"${l.href === current ? ' aria-current="page"' : ''}>${escapeHtml(l.label)}</a>`,
  );
  return [`<nav class="ss-marquee__nav" aria-label="Site">`, ...links, `${indent}</nav>`].join(
    '\n',
  );
}

export interface ShellInput {
  /** The whole `<title>`, already ending `· Spite Store`. */
  title: string;
  description?: string;
  /** Extra head lines (metas, links), each already indented and escaped. */
  headExtra?: readonly string[];
  nav: readonly NavLink[];
  current?: string;
  /** The page's content after the Marquee, already indented and escaped. */
  body: string;
}

export function renderShell(input: ShellInput): string {
  const e = escapeHtml;
  const head = [`    <title>${e(input.title)}</title>`];
  if (input.description !== undefined) {
    head.push(`    <meta name="description" content="${e(input.description)}" />`);
  }
  head.push(...(input.headExtra ?? []));
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
${head.join('\n')}
    <link rel="stylesheet" href="https://use.typekit.net/rvi4wpc.css" />
    <link rel="stylesheet" href="/styles/spite.css" />
  </head>
  <body>
    <div class="ss-page">
      <header class="ss-marquee">
        <div class="ss-decay ss-decay--up" aria-hidden="true"></div>
        <div class="ss-marquee__bar">
          <a class="ss-marquee__name" href="/">Spite Store</a>
          ${renderNav(input.nav, input.current, '          ')}
        </div>
      </header>
${input.body}
    </div>
  </body>
</html>
`;
}

export const NAV_MARKER = '<!-- nav -->';

/**
 * Replaces the `<!-- nav -->` marker in a Vite HTML entry with the navigation, `current` marked
 * (Play, on the player page; none when null). Throws when the marker is missing, so an edit that drops it fails the build.
 */
export function injectNav(
  html: string,
  nav: readonly NavLink[],
  current: string | null = '/',
): string {
  const at = html.indexOf(NAV_MARKER);
  if (at === -1) {
    throw new Error(
      `${current === null ? 'create/index.html' : 'index.html'} has no ${NAV_MARKER} marker in its header for the site navigation`,
    );
  }
  const indent = /[ \t]*$/.exec(html.slice(0, at))![0];
  return (
    html.slice(0, at) +
    renderNav(nav, current ?? undefined, indent) +
    html.slice(at + NAV_MARKER.length)
  );
}
