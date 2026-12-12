import { parseLineage } from '@spite-store/bundle';
import { ENGINE_FORMATS, type Manifest } from '@spite-store/engine';
import { loadVersion, webDigest } from '../url.js';
import { exportDraft } from './export.js';
import { forkLineage, forkManifest, forkProblems, replaceClipHash } from './fork.js';
import { DRAFT_URL, previewFetch } from './preview.js';
import { DraftStore, type Draft } from './store.js';
import { MAX_FILE_BYTES, MAX_TAIL_BARS, swapClip } from './swap.js';

/** The creator page: the browser's side of forking, swapping, previewing and exporting. */

const find = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const encode = (text: string) => new TextEncoder().encode(text);
const decodeText = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<HTMLElementTagNameMap[K]> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

/** Shows a message in an element, as an error or not; hides the element when there is none. */
function say(target: HTMLElement, message: string, error = false): void {
  target.textContent = message;
  target.hidden = message === '';
  target.classList.toggle('ss-direction--error', error);
}

const store = new DraftStore(() => indexedDB);
const showError = (message: string) => say(find('error'), message, true);
/** Runs an event's work, showing anything unexpected as an error. */
const run = (work: () => Promise<void>) => {
  work().catch((error: unknown) => showError(`Something went wrong: ${String(error)}`));
};
const checkStorage = () => {
  find('storage-notice').hidden = store.persistent;
};

/** Any audio file as 48 kHz float channels, resampled by the browser. */
async function decode(file: Uint8Array<ArrayBuffer>): Promise<Float32Array[]> {
  // decodeAudioData takes the buffer it is given, so it gets a copy.
  const audio = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(file.slice().buffer);
  return Array.from({ length: audio.numberOfChannels }, (_, c) => audio.getChannelData(c));
}

function setTitle(title: string): void {
  find('page-title').textContent = title;
  document.title = `${title} · Spite Store`;
}

/** The editor of one draft. */
async function edit(draft: Pick<Draft, 'id' | 'manifest' | 'lineage'>): Promise<void> {
  // A reload comes back to the list of drafts, not to the form for a fork that now exists.
  history.replaceState(null, '', '/create/');
  let manifestBytes: Uint8Array<ArrayBuffer> = encode(draft.manifest);
  const manifest = () => JSON.parse(decodeText(manifestBytes)) as Manifest;
  for (const id of ['error', 'fork', 'drafts']) find(id).hidden = true;

  const { title } = manifest();
  setTitle(title);
  find('draft-id').textContent = draft.id;
  const parsed = parseLineage(draft.lineage);
  if ('lineage' in parsed) {
    const { piece, label } = parsed.lineage.forkedFrom;
    find('draft-parent').textContent = label === undefined ? piece : `${piece} ${label}`;
  }

  // Made only once the element is defined, so it never loads anything without this fetch.
  await import('@spite-store/player');
  const player = document.createElement('spite-player') as HTMLElement & {
    fetchImpl: typeof fetch;
  };
  player.fetchImpl = previewFetch({
    href: location.href,
    manifest: () => manifestBytes,
    stem: (hex) => store.stem(hex),
    fetch: (...args) => fetch(...args),
  });
  let revision = 0;
  /** (Re)loads the preview, keeping its seed and bars. */
  const reload = () => player.setAttribute('src', `${DRAFT_URL}?r=${++revision}`);
  player.setAttribute('stems', '/stems/');
  player.setAttribute('bars', '64');
  reload();
  find('preview').replaceChildren(player);

  const list = find('clip-list');
  list.replaceChildren();
  for (const [clip, { hash, lengthBars }] of Object.entries(manifest().clips)) {
    const meta = el('p', { className: 'ss-bill__meta' });
    const describe = (swapped: boolean) => {
      meta.textContent = `${lengthBars} bar${lengthBars === 1 ? '' : 's'} · ${swapped ? 'your audio' : 'from the parent'}`;
    };
    // Only stems cut here are kept here.
    describe((await store.stem(hash.slice('sha256:'.length))) !== undefined);

    const file = el('input', { type: 'file', accept: 'audio/*', required: true });
    const number = (value: string, max?: number) =>
      el('input', {
        className: 'ss-field__input',
        type: 'number',
        min: '0',
        step: '1',
        value,
        required: true,
        ...(max === undefined ? {} : { max: String(max) }),
      });
    const start = number('0');
    const tail = number('1', MAX_TAIL_BARS);
    const field = (label: string, input: HTMLInputElement) =>
      el(
        'label',
        { className: 'ss-field' },
        el('span', { className: 'ss-field__label' }, label),
        input,
      );
    const button = el('button', { className: 'ss-ticket', type: 'submit' }, 'Swap');
    button.setAttribute('aria-label', `Swap ${clip}`);
    const note = el('p', {
      className: 'ss-direction ss-direction--block ss-bill__summary',
      hidden: true,
    });
    note.setAttribute('role', 'status');
    const form = el(
      'form',
      { className: 'ss-form ss-form--row ss-bill__summary' },
      field('Audio file', file),
      field('Start bar', start),
      field('Tail bars', tail),
      button,
    );
    file.className = 'ss-field__file';

    const swap = async () => {
      const chosen = file.files?.[0];
      if (!chosen) return;
      if (chosen.size > MAX_FILE_BYTES) {
        return say(note, 'the file is larger than 1 GiB', true);
      }
      const result = await swapClip(
        {
          file: new Uint8Array(await chosen.arrayBuffer()),
          manifest: manifest(),
          clip,
          startBar: start.valueAsNumber,
          tailBars: tail.valueAsNumber,
        },
        { decode, digest: webDigest },
      );
      if (!result.ok) return say(note, result.message, true);
      manifestBytes = replaceClipHash(manifestBytes, clip, result.hash);
      await store.save(
        { id: draft.id, manifest: decodeText(manifestBytes), lineage: draft.lineage },
        { hex: result.hash.slice('sha256:'.length), bytes: result.stem },
      );
      checkStorage();
      describe(true);
      say(
        note,
        result.exact
          ? 'Swapped.'
          : 'Swapped. This file was converted, and the result may differ between browsers and start slightly late. A 48 kHz, 16- or 24-bit WAV is used exactly.',
      );
      reload();
    };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      run(async () => {
        button.disabled = true;
        say(note, 'Cutting…');
        try {
          await swap();
        } catch (error) {
          say(note, (error as Error).message, true);
        } finally {
          button.disabled = false;
        }
      });
    });
    list.append(
      el(
        'li',
        { className: 'ss-bill__item' },
        el('span', { className: 'ss-clip' }, clip),
        meta,
        form,
        note,
      ),
    );
  }

  const button = find<HTMLButtonElement>('export');
  const status = find('export-status');
  button.onclick = () =>
    run(async () => {
      button.disabled = true;
      try {
        const result = await exportDraft(manifestBytes, encode(draft.lineage), {
          stem: (hex) => store.stem(hex),
          fetch: (url) => fetch(url),
          digest: webDigest,
          onProgress: (done, total) => say(status, `Collecting stems ${done} / ${total}`),
        });
        if (!result.ok) {
          return say(status, ['Not exported:', ...result.problems].join('\n'), true);
        }
        const url = URL.createObjectURL(new Blob([result.bundle], { type: 'application/zip' }));
        el('a', { href: url, download: `${draft.id}.zip` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        say(
          status,
          `Exported ${draft.id}.zip. To bring it into the store:\nspite import ${draft.id}.zip`,
        );
      } catch (error) {
        say(status, `Not exported: ${(error as Error).message}`, true);
      } finally {
        button.disabled = false;
      }
    });

  find('editor').hidden = false;
}

/** The form that forks `piece` at a version. */
async function openFork(piece: string, ref: string | null): Promise<void> {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(piece)) {
    return showError(`"${piece}" is not a piece`);
  }
  const loaded = await loadVersion(piece, ref, { fetch: (url) => fetch(url), digest: webDigest });
  if (!loaded.ok) return showError(loaded.message);
  const parent = loaded.bytes;
  if (parent === null || loaded.title === undefined) {
    return showError(`${piece}: couldn't load its manifest`);
  }
  find('parent-title').textContent =
    loaded.label === null ? loaded.title : `${loaded.title} ${loaded.label}`;
  find('fork').hidden = false;

  const form = find<HTMLFormElement>('fork-form');
  const error = find('fork-error');
  const resume = find<HTMLButtonElement>('fork-continue');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(async () => {
      const data = new FormData(form);
      const names = {
        id: String(data.get('id')).trim(),
        title: String(data.get('title')).trim(),
      };
      resume.hidden = true;
      const problems = forkProblems(names, piece);
      if (problems.length > 0) return say(error, problems.join('\n'), true);
      const draft = {
        id: names.id,
        manifest: decodeText(forkManifest(parent, names, ENGINE_FORMATS)),
        lineage: decodeText(
          await forkLineage({ piece, bytes: parent, label: loaded.label }, webDigest),
        ),
      };
      const created = await store.create(draft);
      checkStorage();
      if (created) return edit(draft);
      say(error, `there is already a draft called "${names.id}"`, true);
      resume.hidden = false;
      resume.onclick = () =>
        run(async () => {
          const existing = await store.get(names.id);
          if (existing) await edit(existing);
        });
    });
  });
}

/** The list of drafts, to continue or delete. */
async function listDrafts(): Promise<void> {
  const drafts = await store.list();
  const list = find('draft-list');
  find('no-drafts').hidden = drafts.length > 0;
  list.hidden = drafts.length === 0;
  list.replaceChildren(
    ...drafts.map((draft) => {
      const { title } = JSON.parse(draft.manifest) as Manifest;
      const resume = el('button', { className: 'ss-ticket', type: 'button' }, 'Continue');
      resume.setAttribute('aria-label', `Continue ${title}`);
      resume.onclick = () => run(() => edit(draft));
      const remove = el('button', { className: 'ss-ticket', type: 'button' }, 'Delete');
      remove.setAttribute('aria-label', `Delete ${title}`);
      // Nothing brings a draft back, so the first press only asks.
      let asked = false;
      remove.onclick = () => {
        if (!asked) {
          asked = true;
          remove.textContent = 'Really delete?';
          remove.setAttribute('aria-label', `Really delete ${title}?`);
          return;
        }
        run(async () => {
          await store.delete(draft.id);
          checkStorage();
          await listDrafts();
        });
      };
      return el(
        'li',
        { className: 'ss-bill__item' },
        el('span', { className: 'ss-bill__title' }, title),
        el('div', { className: 'ss-download' }, resume, remove),
        el('p', { className: 'ss-bill__meta' }, draft.id),
      );
    }),
  );
  find('drafts').hidden = false;
}

run(async () => {
  const params = new URL(location.href).searchParams;
  const piece = params.get('fork');
  // Reading the drafts first finds out whether the browser keeps anything.
  if (piece === null) await listDrafts();
  else await Promise.all([store.list(), openFork(piece, params.get('version') || null)]);
  checkStorage();
});
