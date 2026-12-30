// Shared by the three scripts in this folder. Bundles the interface, builds the app and
// leaves one installer in installer/output. Run a build-<system> script rather than this file.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url)), DESKTOP = path.join(HERE, '..', 'desktop'), OUT = path.join(HERE, 'output');
const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const stop = m => { console.error('\nStopped: ' + m); process.exit(1); };
const say = m => console.log('\n== ' + m);
const text = (c, a) => { try { return execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
const has = c => spawnSync(WIN ? 'where' : 'which', [c], { stdio: 'ignore' }).status === 0;
// npm is a .cmd file on Windows and needs a shell there. Every argument below is fixed text.
const run = (c, a, cwd) => { const r = spawnSync([c, ...a].join(' '), { cwd, stdio: 'inherit', shell: true }); if (r.status !== 0) stop(`"${c} ${a.join(' ')}" failed. The reason is in the lines above.`); };

if (+process.versions.node.split('.')[0] < 20) stop(`Node.js ${process.versions.node} is too old. Install version 20 or newer from https://nodejs.org.`);
const rust = text('rustc', ['--version']).match(/(\d+)\.(\d+)/);
if (!rust) stop('Rust was not found. Install it from https://rustup.rs, open a new terminal and try again.');
if (+rust[1] === 1 && +rust[2] < 97) stop(`Rust ${rust[0]} is too old. Run "rustup update stable" and try again.`);

// One installer per system: what people there expect to double-click.
let kind, folder, ext, extra = [];
if (WIN) [kind, folder, ext] = ['nsis', 'nsis', '.exe'];
else if (MAC) {
  [kind, folder, ext] = ['app,dmg', 'dmg', '.dmg'];
  if (has('rustup')) { // Apple silicon and Intel in one file
    run('rustup', ['target', 'add', 'aarch64-apple-darwin', 'x86_64-apple-darwin']);
    extra = ['--target', 'universal-apple-darwin'];
  } else console.log('rustup was not found, so this installer will only run on the same kind of Mac as this one.');
  process.env.APPLE_SIGNING_IDENTITY ||= '-'; // Apple silicon won't start an app with no signature at all
} else if (has('dpkg')) [kind, folder, ext] = ['deb', 'deb', '.deb'];
else if (has('rpm')) [kind, folder, ext] = ['rpm', 'rpm', '.rpm'];
else [kind, folder, ext] = ['appimage', 'appimage', '.AppImage'];

say('1 of 3  Getting build packages');
run('npm', ['ci', '--no-audit', '--no-fund'], DESKTOP);
say('2 of 3  Bundling the interface');
run('npm', ['run', 'ui'], DESKTOP);
say('3 of 3  Building the app and installer. The first time can take 5 to 20 minutes.');
const started = Date.now();
run('npm', ['run', 'build', '--', '--bundles', kind, ...extra], DESKTOP);

const bundle = path.join(DESKTOP, 'src-tauri', 'target', extra.length ? 'universal-apple-darwin' : '', 'release', 'bundle', folder);
// Only take what this run made, never an older build left in the folder.
const files = fs.existsSync(bundle) ? fs.readdirSync(bundle).filter(f => f.endsWith(ext) && fs.statSync(path.join(bundle, f)).mtimeMs >= started - 2000) : [];
if (files.length !== 1) stop(`Expected one new ${ext} file in ${bundle} but found ${files.length}.`);
fs.mkdirSync(OUT, { recursive: true });
const file = path.join(OUT, files[0]);
fs.copyFileSync(path.join(bundle, files[0]), file);
if (ext === '.AppImage') fs.chmodSync(file, 0o755);
const sum = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
fs.writeFileSync(file + '.sha256', `${sum}  ${files[0]}\n`);

console.log(`\nDone. Your installer:\n  ${file}\n  ${(fs.statSync(file).size / 1048576).toFixed(1)} MB, SHA-256 ${sum}`);
const signed = WIN ? text('powershell', ['-NoProfile', '-Command', `(Get-AuthenticodeSignature -LiteralPath '${file.replace(/'/g, "''")}').Status`]) === 'Valid' : MAC ? process.env.APPLE_SIGNING_IDENTITY !== '-' : true;
if (!signed) console.log('\nIt is not signed, so other computers will show a security warning. See docs/certificates.md.');
console.log({ '.exe': '\nTo install: double-click it.', '.dmg': '\nTo install: open it and drag Svara to Applications.', '.deb': `\nTo install: sudo apt install "${file}"`, '.rpm': `\nTo install: sudo dnf install "${file}"`, '.AppImage': '\nNothing to install: run the file.' }[ext]);
