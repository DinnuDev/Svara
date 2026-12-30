// Builds two things from one source:
//   ui/out/index.html   the single-file browser prototype
//   desktop/dist/       the desktop interface, with bundled fonts and team features
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// Windows checkouts may use CRLF line endings; everything below expects LF.
const R = path.dirname(fileURLToPath(import.meta.url)), rd = f => fs.readFileSync(path.join(R, f), 'utf8').replace(/\r\n/g, '\n');
const js = fs.readdirSync(path.join(R, 'src')).filter(f => /^\d+_.*\.js$/.test(f)).sort().map(f => rd('src/' + f)).join('\n');
const head = rd('src/head.html'), body = rd('src/body.html');
fs.mkdirSync(path.join(R, 'out'), { recursive: true });
fs.writeFileSync(path.join(R, 'out/index.html'), `${head}${body}<script>\n'use strict';\n${js}</script>\n</body>\n</html>\n`);

const D = path.join(R, '../desktop/dist'); fs.rmSync(D, { recursive: true, force: true }); fs.mkdirSync(path.join(D, 'fonts'), { recursive: true });
// Desktop: fonts ship with the app, and all script is in files so the security policy can forbid inline code.
const FONTS = [['ibm-plex-sans', 'IBM Plex Sans', ['latin', 'latin-ext'], [400, 500, 600]], ['ibm-plex-sans-condensed', 'IBM Plex Sans Condensed', ['latin'], [500, 600]], ...['telugu', 'tamil', 'kannada', 'malayalam', 'bengali', 'gujarati', 'gurmukhi', 'devanagari'].map(s => ['noto-sans-' + s, 'Noto Sans ' + s[0].toUpperCase() + s.slice(1), [s], [400, 600]])];
const RANGE = { latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD', 'latin-ext': 'U+0100-02BA,U+1E00-1E9F,U+1EF2-1EFF', telugu: 'U+0C00-0C7F', tamil: 'U+0B80-0BFF', kannada: 'U+0C80-0CFF', malayalam: 'U+0D00-0D7F', bengali: 'U+0980-09FF', gujarati: 'U+0A80-0AFF', gurmukhi: 'U+0A00-0A7F', devanagari: 'U+0900-097F,U+1CD0-1CF9,U+20B9,U+A8E0-A8FF' };
let css = '';
for (const [pkg, fam, subs, ws] of FONTS) for (const s of subs) for (const w of ws) { const n = `${pkg}-${s}-${w}-normal.woff2`; fs.copyFileSync(path.join(R, 'node_modules/@fontsource', pkg, 'files', n), path.join(D, 'fonts', n)); css += `@font-face{font-family:"${fam}";font-weight:${w};font-display:swap;src:url(fonts/${n}) format("woff2");unicode-range:${RANGE[s]}${/latin/.test(s) ? '' : ',U+200C-200D,U+25CC'}}\n`; }
fs.writeFileSync(path.join(D, 'fonts.css'), css);
fs.copyFileSync(path.join(R, 'node_modules/@fontsource/ibm-plex-sans/LICENSE'), path.join(D, 'fonts/LICENSE-IBM-Plex.txt'));
fs.copyFileSync(path.join(R, 'node_modules/@fontsource/noto-sans-telugu/LICENSE'), path.join(D, 'fonts/LICENSE-Noto.txt'));
fs.writeFileSync(path.join(D, 'app.js'), `'use strict';\n${js}`);
fs.writeFileSync(path.join(D, 'cloud.js'), rd('src/cloud.js'));
const dh = head.replace(/<link rel="preconnect"[^>]*>\n/, '').replace(/<link rel="stylesheet" href="https:[^>]*>/, '<link rel="stylesheet" href="fonts.css">').replace(/<meta name="claude:search"[^>]*>\n/, '');
if (/https?:\/\/fonts/.test(dh)) throw new Error('A web font link is left in the desktop build');
fs.writeFileSync(path.join(D, 'index.html'), `${dh}${body}<script src="app.js"></script>\n<script src="cloud.js"></script>\n</body>\n</html>\n`);
console.log('Built ui/out/index.html and desktop/dist');
