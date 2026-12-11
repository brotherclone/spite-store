import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { expect, it } from 'vitest';
import { withEnv } from '../env.js';

const site = join(import.meta.dirname, '../..');

it('serves the creator page in development, even when an editorial file is broken', async () => {
  const notes = join(mkdtempSync(join(tmpdir(), 'spite-create-')), 'notes');
  mkdirSync(notes);
  writeFileSync(join(notes, 'broken.md'), 'no date, no front matter');
  await withEnv({ SPITE_NOTES_DIR: notes }, async () => {
    const server = await createServer({
      root: site,
      configFile: join(site, 'vite.config.ts'),
      logLevel: 'silent',
      server: { port: 0 },
    });
    try {
      await server.listen();
      const url = new URL('/create/?fork=placeholder', server.resolvedUrls!.local[0]);
      const response = await fetch(url);
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain('id="fork-form"');
      expect(html).toContain('<nav class="ss-marquee__nav"');
      expect(html).not.toContain('aria-current');
    } finally {
      await server.close();
    }
  });
}, 30_000);
