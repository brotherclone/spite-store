import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { barFrame, realize, type Manifest } from '@spite-store/engine';
import { chromium, type Browser, type BrowserContext, type Page, type Request } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildWav, noiseBytes } from '../../packages/engine/test/helpers/wav-fixtures.js';

const site = join(import.meta.dirname, '..');
const root = join(site, '..');
const RIVER = 'the-river-forgets-to-answer';
const CLIP = 'cello-close-1';
const river = JSON.parse(
  readFileSync(join(root, 'pieces', RIVER, 'manifest.json'), 'utf8'),
) as Manifest;

/** A seed whose first 16 bars play the clip. */
const seed = Array.from({ length: 200 }, (_, i) => `seed-${i}`).find((s) =>
  realize(river, s, { durationBars: 16 }).some((e) => e.clipHash === river.clips[CLIP]!.hash),
)!;

/** Quiet 24-bit noise: ten bars of the River. */
const take = (rate = 48000) => ({
  name: 'take.wav',
  mimeType: 'audio/wav',
  buffer: Buffer.from(
    buildWav({
      samples: noiseBytes(barFrame(river, 10), 3).map((b, i) => (i % 3 === 2 ? b >> 5 : b)),
      rate,
    }),
  ),
});

let server: ViteDevServer;
let browser: Browser;
let origin: string;
let context: BrowserContext;
let page: Page;

beforeAll(async () => {
  server = await createServer({
    root: site,
    configFile: join(site, 'vite.config.ts'),
    logLevel: 'error',
    server: { port: 0 },
  });
  await server.listen();
  origin = new URL(server.resolvedUrls!.local[0]!).origin;
  // Playwright's own Chromium when it is installed, otherwise the machine's Chrome.
  browser = await chromium.launch(
    existsSync(chromium.executablePath()) ? {} : { channel: 'chrome' },
  );
});
afterAll(async () => {
  await browser?.close();
  await server?.close();
});
beforeEach(async () => {
  context = await browser.newContext({ acceptDownloads: true });
  page = await context.newPage();
  return () => context.close();
});

/** Forks the River from its player page, through the link. */
async function fork(id = 'river-remix') {
  await page.goto(`${origin}/?piece=${RIVER}&version=working`);
  await page.click('#fork-link');
  await page.waitForURL('**/create/?fork=*');
  await page.fill('#fork-form [name=title]', 'River Remix');
  await page.fill('#fork-form [name=id]', id);
  await page.click('#fork-form [type=submit]');
  await page.waitForSelector('#editor:visible');
}
const item = () => page.locator('#clip-list > li', { hasText: CLIP }).first();
async function swap(file: ReturnType<typeof take>, start = '5') {
  await item().locator('[type=file]').setInputFiles(file);
  await item().getByLabel('Start bar').fill(start);
  await item().locator('[type=submit]').click();
  await item().locator('.ss-bill__summary[role=status]:not(:text("Cutting…"))').waitFor();
}
/** Plays the preview's chosen seed, once it has loaded everything. */
async function preview() {
  await page.locator('spite-player [part=bars]').fill('16');
  await page.locator('spite-player [part=bars]').press('Enter');
  await page.locator('spite-player [part=seed]').fill(seed);
  await page.locator('spite-player [part=seed]').press('Enter');
  await page.waitForFunction(
    (wanted) => {
      const p = document.querySelector('spite-player') as unknown as {
        performance: { seed: string; final: boolean } | null;
      };
      return p.performance?.seed === wanted && p.performance.final;
    },
    seed,
    { timeout: 60_000 },
  );
  expect(await page.locator('spite-player [part=play]').isEnabled()).toBe(true);
}
async function exported(): Promise<string> {
  const download = page.waitForEvent('download');
  await page.click('#export');
  const file = join(
    mkdtempSync(join(tmpdir(), 'spite-e2e-')),
    (await download).suggestedFilename(),
  );
  await (await download).saveAs(file);
  return file;
}
const spite = (...args: string[]) =>
  spawnSync(process.execPath, [join(root, 'packages/cli/bin/spite.js'), ...args], {
    encoding: 'utf8',
  });

describe('the creator', () => {
  it('takes a fork from the player page to a valid piece in the repository', async () => {
    const requests: Request[] = [];
    await fork();
    page.on('request', (r) => requests.push(r));
    await swap(take());
    expect(await item().textContent()).toContain('your audio');
    expect(await item().textContent()).toContain('Swapped.');

    await preview();
    const hash = await page.evaluate(
      (clip) =>
        (
          document.querySelector('spite-player') as unknown as {
            performance: { manifest: Manifest };
          }
        ).performance.manifest.clips[clip]!.hash,
      CLIP,
    );
    expect(hash).not.toBe(river.clips[CLIP]!.hash);
    expect(realize(river, seed, { durationBars: 16 }).length).toBeGreaterThan(0);
    const first = await exported();

    // A fresh visit finds the draft, with the swap, and gives the same bundle.
    await page.reload();
    await page.waitForSelector('#drafts:visible');
    await page.getByRole('button', { name: 'Continue River Remix' }).click();
    await page.waitForSelector('#editor:visible');
    expect(await item().textContent()).toContain('your audio');
    await preview();
    const second = await exported();
    expect(Buffer.compare(readFileSync(first), readFileSync(second))).toBe(0);

    // Nothing but the site's own pieces, stems, pages, scripts and styles, and its font kit.
    const hex = hash.slice('sha256:'.length);
    for (const request of requests) {
      const url = new URL(request.url());
      if (url.protocol === 'blob:' || url.protocol === 'data:') continue;
      expect(request.method(), request.url()).toBe('GET');
      expect(request.url()).not.toContain(hex);
      if (/(^|\.)typekit\.net$/.test(url.hostname)) {
        expect(['stylesheet', 'font'], request.url()).toContain(request.resourceType());
        continue;
      }
      expect(url.origin, request.url()).toBe(origin);
      const own = /^\/(pieces|stems)\//.test(url.pathname);
      const asset = ['document', 'script', 'stylesheet', 'font'].includes(request.resourceType());
      const favicon = url.pathname === '/favicon.ico';
      expect(own || asset || favicon, `${request.resourceType()} ${request.url()}`).toBe(true);
    }
    expect(requests.length).toBeGreaterThan(5);

    const repo = mkdtempSync(join(tmpdir(), 'spite-e2e-repo-'));
    const [pieces, stems] = [join(repo, 'pieces'), join(repo, 'stems')];
    const imported = spite('import', second, '--pieces', pieces, '--stems', stems);
    expect(imported.status, imported.stderr).toBe(0);
    expect(readdirSync(stems)).toContain(`${hex}.flac`);
    const manifest = join(pieces, 'river-remix/manifest.json');
    expect(spite('validate', manifest).status).toBe(0);
    const data = JSON.parse(readFileSync(manifest, 'utf8')) as Manifest;
    expect(data).toMatchObject({ id: 'river-remix', title: 'River Remix' });
    expect(data.fallback).toBeUndefined();
    expect(data.clips[CLIP]!.hash).toBe(hash);
    execFileSync('unzip', ['-t', second]);
  });

  it('converts other audio with a warning, and refuses what it cannot use', async () => {
    await fork();
    const text = { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') };
    await swap(text, '0');
    expect(await item().textContent()).toContain("can't decode the file");
    await swap(take(), '8');
    expect(await item().textContent()).toContain('2 whole bar(s) from bar 8, and 5 are needed');
    expect(await item().textContent()).toContain('from the parent');
    await swap(take(44100), '0');
    expect(await item().textContent()).toContain('may differ between browsers');
    expect(await item().textContent()).toContain('your audio');
  });

  it('refuses a taken id, offering the draft, and deletes a draft only when asked twice', async () => {
    await fork();
    await page.goto(`${origin}/create/?fork=${RIVER}&version=working`);
    await page.fill('#fork-form [name=title]', 'Another');
    await page.fill('#fork-form [name=id]', 'river-remix');
    await page.click('#fork-form [type=submit]');
    await page.click('#fork-continue');
    await page.waitForSelector('#editor:visible');
    expect(await page.textContent('#page-title')).toBe('River Remix');

    await page.goto(`${origin}/create/`);
    await page.getByRole('button', { name: 'Delete River Remix' }).click();
    await page.getByRole('button', { name: 'Really delete River Remix?' }).click();
    await page.waitForSelector('#no-drafts:visible');
  });

  it('works for the visit without storage, and says so', async () => {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', {
        get() {
          throw new Error('storage is off');
        },
      });
    });
    await fork();
    expect(await page.locator('#storage-notice').isVisible()).toBe(true);
    await swap(take());
    await preview();
    expect(
      spite(
        'import',
        await exported(),
        '--pieces',
        mkdtempSync(join(tmpdir(), 'spite-p-')),
        '--stems',
        mkdtempSync(join(tmpdir(), 'spite-s-')),
      ).status,
    ).toBe(0);
  });

  it('shows an unknown version as an error', async () => {
    await page.goto(`${origin}/create/?fork=${RIVER}&version=v9`);
    await page.waitForSelector('#error:visible');
    expect(await page.textContent('#error')).toContain(`${RIVER} has no version "v9"`);
    expect(await page.locator('#fork').isVisible()).toBe(false);
  });
});
