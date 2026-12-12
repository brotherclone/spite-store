import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { injectNav, renderNav, renderShell, siteNav } from '../src/page-shell.js';
import { playerNav } from '../vite.config.js';

const nav = siteNav([
  { slug: 'zines', title: 'Zines' },
  { slug: 'about', title: 'About' },
]);
const hrefs = (html: string) =>
  [...(/<nav[\s\S]*?<\/nav>/.exec(html)?.[0] ?? '').matchAll(/href="([^"]*)"/g)].map((m) => m[1]);

describe('site navigation', () => {
  it('lists Play, Notes, then static pages by slug, labelled by title', () => {
    expect(nav).toEqual([
      { href: '/', label: 'Play' },
      { href: '/notes/', label: 'Notes' },
      { href: '/about/', label: 'About' },
      { href: '/zines/', label: 'Zines' },
    ]);
  });

  it('marks the current section, and only it, with aria-current', () => {
    const html = renderNav(nav, '/notes/');
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(html).toContain('<a href="/notes/" aria-current="page">Notes</a>');
    expect(renderNav(nav)).not.toContain('aria-current');
  });

  it('escapes a page title', () => {
    expect(renderNav(siteNav([{ slug: 'x', title: '<b>X</b>' }]))).toContain('&lt;b&gt;X');
  });
});

describe('page shell', () => {
  const html = renderShell({
    title: 'A · Spite Store',
    description: 'Something "quoted"',
    nav,
    current: '/about/',
    body: '      <p>Body</p>',
  });

  it('writes the head: title, description, the kit and the stylesheet', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toContain('<title>A · Spite Store</title>');
    expect(head).toContain('<meta name="description" content="Something &quot;quoted&quot;" />');
    expect(head).toContain('<link rel="stylesheet" href="https://use.typekit.net/rvi4wpc.css" />');
    expect(head).toContain('<link rel="stylesheet" href="/styles/spite.css" />');
  });

  it('puts the navigation in the Marquee and the body after it', () => {
    expect(hrefs(html)).toEqual(['/', '/notes/', '/about/', '/zines/']);
    expect(html).toContain('<a href="/about/" aria-current="page">About</a>');
    expect(html.indexOf('</header>')).toBeLessThan(html.indexOf('<p>Body</p>'));
    expect(html).not.toMatch(/<script|<style|style="/);
  });

  it('leaves out the description when there is none', () => {
    expect(renderShell({ title: 'T', nav, body: '' })).not.toContain('name="description"');
  });
});

describe('player page navigation', () => {
  const index = readFileSync(join(import.meta.dirname, '../index.html'), 'utf8');

  it('fills the marker in index.html, with Play current', () => {
    const html = injectNav(index, nav);
    expect(html).not.toContain('<!-- nav -->');
    expect(hrefs(html)).toEqual(['/', '/notes/', '/about/', '/zines/']);
    expect(html).toContain('<a href="/" aria-current="page">Play</a>');
  });

  it('marks no link on the creator page', () => {
    const page = readFileSync(join(import.meta.dirname, '../create/index.html'), 'utf8');
    const hook = playerNav('/nonexistent').transformIndexHtml as unknown as (
      html: string,
      ctx: { path: string },
    ) => string;
    const html = hook(page, { path: '/create/index.html' });
    expect(hrefs(html)).toEqual(['/', '/notes/']);
    expect(html).not.toContain('aria-current');
    expect(hook(index, { path: '/index.html' })).toContain('aria-current="page">Play');
  });

  it('fails when the marker is missing', () => {
    expect(() => injectNav(index.replace('<!-- nav -->', ''), nav)).toThrow(
      'index.html has no <!-- nav --> marker',
    );
    const hook = playerNav('/nonexistent').transformIndexHtml as (html: string) => string;
    expect(() => hook('<html><body></body></html>')).toThrow('<!-- nav -->');
  });
});
