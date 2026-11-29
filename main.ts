// Tumbleyard's hand-in program (Node 22, standard library only).
//
// The game is the static files under game/ beside this file: a desktop
// browser opens game/index.html and plays it with no network at all.
// This program's whole job is to hand those files in: copy game/ and
// screenshots/ into the output directory, then write dossier.json there
// with the vendored make.fun library, so the judge can read the game.
//
// Run it locally the same way the grader does:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output.

import { closeSync, cpSync, existsSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DOSSIER_MAX_BYTES, DOSSIER_MAX_IMAGES, DossierError, GAME_PATH_MAX_BYTES, INDEX_HTML_MAX_BYTES } from './vendor/makefun-game.ts';

// The scorer's caps, as the kit's reference gate states them. The text
// cap shapes the dossier's bytes; the rest refuse an entry the scorer
// would refuse, so this program checks them up front and reports every
// violation instead of stopping at the first.
const TEXT_MAX_BYTES = 163840;
const MAX_SCREENSHOTS = 4;
const MAX_SCREENSHOT_BYTES = 262144;
const GAME_MAX_FILES = 993;
const GAME_MAX_BYTES = 50331648;

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, {
      text_max_bytes: TEXT_MAX_BYTES,
      screenshots: { max: MAX_SCREENSHOTS, max_bytes: MAX_SCREENSHOT_BYTES },
      game_max_files: GAME_MAX_FILES,
      game_max_bytes: GAME_MAX_BYTES,
      game_path_max_bytes: GAME_PATH_MAX_BYTES,
    }),
  );
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(reportRefusals(out, err));
  process.exitCode = 1;
}

// ---- refusal reporting: every reason buildDossier could refuse, listed ----

/** Format a count the way a person reads it. */
function count(n) {
  return n.toLocaleString('en-US');
}

/** True when `path` is a directory; false when it is missing or a file. */
function isDir(path) {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** The entries of a directory, or [] with a refusal recorded when unreadable. */
function listDir(path, shown, found) {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch {
    found.push(`dossier: ${shown} cannot be read`);
    return [];
  }
}

/** Walk game/ and screenshots/ and list every dossier refusal found. */
function findRefusals(dir) {
  const found = [];
  const gameDir = join(dir, 'game');
  if (!isDir(gameDir)) {
    found.push('dossier: game/ is missing or not a directory (it holds the static files, index.html at its root)');
  } else {
    let entries = 0;
    let totalBytes = 0;
    let indexBytes = -1;
    const stack = [''];
    const biggest = [];
    while (stack.length > 0) {
      const rel = stack.pop();
      for (const e of listDir(rel === '' ? gameDir : join(gameDir, rel), rel === '' ? 'game/' : `game/${rel}/`, found)) {
        const path = rel === '' ? e.name : `${rel}/${e.name}`;
        if (Buffer.byteLength(path) > GAME_PATH_MAX_BYTES) {
          found.push(`dossier cap: game/${path} is a path of ${count(Buffer.byteLength(path))} bytes (max ${count(GAME_PATH_MAX_BYTES)})`);
        }
        entries += 1;
        const st = lstatSync(join(gameDir, path));
        if (st.isDirectory()) stack.push(path);
        else if (st.isFile()) {
          totalBytes += st.size;
          biggest.push([path, st.size]);
          if (path === 'index.html') indexBytes = st.size;
        } else {
          found.push(`dossier: game/${path} is a symbolic link or special file (game/ holds plain files and directories only)`);
        }
      }
    }
    if (entries > GAME_MAX_FILES) {
      found.push(`dossier cap: game/ has ${count(entries)} files and directories (max ${count(GAME_MAX_FILES)})`);
    }
    if (totalBytes > GAME_MAX_BYTES) {
      const largest = biggest.sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p, b]) => `game/${p} (${count(b)} bytes)`);
      found.push(`dossier cap: game/'s files come to ${count(totalBytes)} bytes (max ${count(GAME_MAX_BYTES)}); the largest: ${largest.join(', ')}`);
    }
    if (indexBytes < 0) found.push('dossier: game/index.html is missing (the page a browser opens, at game/\'s root)');
    else if (indexBytes > INDEX_HTML_MAX_BYTES) found.push(`dossier cap: game/index.html is ${count(indexBytes)} bytes (max ${count(INDEX_HTML_MAX_BYTES)})`);
  }

  const shotsDir = join(dir, 'screenshots');
  if (!isDir(shotsDir)) {
    found.push('dossier: screenshots/ is missing or not a directory (it holds your PNG or JPEG screenshots, the first by name the cover)');
  } else {
    const shots = listDir(shotsDir, 'screenshots/', found)
      .filter((e) => e.isFile() && !e.name.startsWith('.'))
      .map((e) => e.name)
      .sort();
    if (shots.length === 0) found.push('dossier: screenshots/ holds no image (the first by name is the cover)');
    if (shots.length > Math.min(MAX_SCREENSHOTS, DOSSIER_MAX_IMAGES)) {
      found.push(`dossier cap: screenshots/ has ${count(shots.length)} files (max ${Math.min(MAX_SCREENSHOTS, DOSSIER_MAX_IMAGES)}): ${shots.join(', ')}`);
    }
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const name of shots) {
      const path = join(shotsDir, name);
      if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/.test(name)) {
        found.push(`dossier: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters, not starting with . or -`);
      }
      const bytes = lstatSync(path).size;
      if (bytes > Math.min(MAX_SCREENSHOT_BYTES, DOSSIER_MAX_BYTES)) {
        found.push(`dossier cap: screenshots/${name} is ${count(bytes)} bytes (max ${count(Math.min(MAX_SCREENSHOT_BYTES, DOSSIER_MAX_BYTES))})`);
      }
      const head = Buffer.alloc(8);
      const fd = openSync(path, 'r');
      try {
        readSync(fd, head, 0, 8, 0);
      } finally {
        closeSync(fd);
      }
      if (!head.equals(pngMagic) && !(head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff)) {
        found.push(`dossier: screenshots/${name} is neither a PNG nor a JPEG (screenshots/ holds only the images)`);
      }
    }
  }
  return found;
}

/** The stderr text when buildDossier refuses: all refusals, then its words. */
function reportRefusals(dir, err) {
  let found = [];
  try {
    found = findRefusals(dir);
  } catch {
    // A file that went away mid-walk: buildDossier's words still name it.
  }
  if (found.length === 0) return `main.ts: no dossier.json written: ${err.message}`;
  return [
    `main.ts: no dossier.json written: buildDossier refuses this entry (${found.length === 1 ? '1 reason' : `${found.length} reasons`}):`,
    ...found.map((line) => `  ${line}`),
    `(buildDossier stopped at the first it met: ${err.message})`,
  ].join('\n');
}
