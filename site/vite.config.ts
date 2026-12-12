import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { serveDev } from './dev-serve.js';
import { editorialSite, formatProblems, navFor, type EditorialDirs } from './editorial.js';
import { trackPages } from './release.js';
import { injectNav } from './src/page-shell.js';

const repo = join(import.meta.dirname, '..');

/**
 * The content directories: `pieces/`, `notes/` and `pages/` at the repo root, or wherever
 * SPITE_PIECES_DIR, SPITE_NOTES_DIR and SPITE_PAGES_DIR point (e.g. a scratch copy for a check).
 * A directory that doesn't exist has no files.
 */
export function contentDirs(): EditorialDirs {
  return {
    piecesDir: resolve(repo, process.env.SPITE_PIECES_DIR ?? 'pieces'),
    notesDir: resolve(repo, process.env.SPITE_NOTES_DIR ?? 'notes'),
    pagesDir: resolve(repo, process.env.SPITE_PAGES_DIR ?? 'pages'),
  };
}

/**
 * Development only: serves /pieces/** and /stems/<hex>.{flac,mp3,json} (from .stems/) by content
 * hash, and renders track pages and editorial pages from the current files on every request.
 * SPITE_STEMS_DIR points it at another stem store, as `contentDirs` does for the content.
 */
function piecesAndStems(): Plugin {
  return {
    name: 'spite-pieces-and-stems',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
        // The feed's links use the dev server's own origin.
        const origin = `http://${req.headers.host ?? 'localhost'}`;
        serveDev(
          pathname,
          { ...contentDirs(), stemsDir: resolve(repo, process.env.SPITE_STEMS_DIR ?? '.stems') },
          origin,
        ).then((response) => {
          if (!response) return next();
          res.statusCode = response.status;
          res.setHeader('Content-Type', response.type);
          res.end(response.body);
        }, next);
      });
    },
  };
}

/**
 * Dev and build: fills the `<!-- nav -->` marker in index.html (the player page) and
 * create/index.html (the creator, which isn't in it) with the site navigation, failing when the marker is missing.
 */
export function playerNav(pagesDir?: string): Plugin {
  return {
    name: 'spite-player-nav',
    transformIndexHtml(html, ctx) {
      const current = ctx?.path.startsWith('/create/') ? null : '/';
      return injectNav(html, navFor(pagesDir ?? contentDirs().pagesDir), current);
    },
  };
}

/**
 * Production only: emits every `pieces/<id>/manifest.json`, and its `versions.json` when the piece
 * has been frozen, byte for byte, at the same paths, and a page at
 * `pieces/<id>/tracks/<track-id>/index.html` for every track in its `release.json`. An invalid
 * `release.json` fails the build. Pack files, READMEs, release files and audio stay out of the
 * build; stems, track audio and frozen manifests come from the stem store (see vercel.json).
 * Also emits every editorial page (notes, their index and Atom feed, piece essays at
 * `pieces/<id>/index.html` and static pages), failing the build with every editorial problem.
 * `origin` is the site's absolute origin for track pages' share metadata and the feed's links.
 * Directories default to `contentDirs()`.
 */
export function pieceFiles(options: Partial<EditorialDirs> & { origin?: string } = {}): Plugin {
  const { origin, ...given } = options;
  return {
    name: 'spite-piece-files',
    apply: 'build',
    generateBundle() {
      const dirs = { ...contentDirs(), ...given };
      const { piecesDir } = dirs;
      const editorial = editorialSite(dirs, origin);
      if (editorial.problems.length > 0) this.error(formatProblems(editorial.problems));
      const ids = readdirSync(piecesDir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
        .sort();
      for (const id of ids) {
        let source: Buffer;
        try {
          source = readFileSync(join(piecesDir, id, 'manifest.json'));
        } catch {
          continue;
        }
        this.emitFile({ type: 'asset', fileName: `pieces/${id}/manifest.json`, source });
        try {
          const versions = readFileSync(join(piecesDir, id, 'versions.json'));
          this.emitFile({
            type: 'asset',
            fileName: `pieces/${id}/versions.json`,
            source: versions,
          });
        } catch {
          // Not frozen.
        }
        const tracks = trackPages(piecesDir, id, origin, editorial.nav);
        if ('problems' in tracks) {
          this.error(
            `${tracks.file} is invalid:\n${tracks.problems.map((p) => `  ${p}`).join('\n')}`,
          );
        }
        for (const { trackId, html } of tracks.pages) {
          this.emitFile({
            type: 'asset',
            fileName: `pieces/${id}/tracks/${trackId}/index.html`,
            source: html,
          });
        }
      }
      for (const [fileName, source] of editorial.files) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [
    piecesAndStems(),
    playerNav(),
    pieceFiles({
      origin: loadEnv(mode, import.meta.dirname, 'VITE_').VITE_SITE_ORIGIN || undefined,
    }),
  ],
  build: {
    rolldownOptions: {
      input: ['index.html', 'create/index.html'].map((f) => join(import.meta.dirname, f)),
    },
  },
  // Pre-bundling would rewrite import.meta.url, which the player uses to find its worklet.
  optimizeDeps: { exclude: ['@spite-store/player'] },
}));
