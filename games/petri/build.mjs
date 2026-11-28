// Сборка: esbuild бандлит src/main.js в один IIFE (минификация), CSS и шрифты (base64) — в web/index.html.
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = path.join(here, 'src');
const out = path.join(here, 'web', 'index.html');

const result = await esbuild.build({
  entryPoints: [path.join(src, 'main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  target: ['es2019'],
  legalComments: 'none',
  charset: 'utf8',
  logLevel: 'warning',
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const fontFile = (fam, weight, sub) => {
  const pkg = fam === 'sans' ? '@fontsource/ibm-plex-sans' : '@fontsource/ibm-plex-mono';
  return path.join(here, 'node_modules', pkg, 'files', `ibm-plex-${fam}-${sub}-${weight}-normal.woff2`);
};
let css = fs.readFileSync(path.join(src, 'style.css'), 'utf8');
css = css.replace(/__F_(SANS|MONO)_(\d+)_(CYR|LAT)__/g, (_, fam, weight, sub) => {
  const buf = fs.readFileSync(fontFile(fam.toLowerCase(), weight, sub === 'CYR' ? 'cyrillic' : 'latin'));
  return `url(data:font/woff2;base64,${buf.toString('base64')})`;
});
if (/__F_/.test(css)) throw new Error('не все шрифты подставлены');

let html = fs.readFileSync(path.join(src, 'template.html'), 'utf8');
html = html.replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
const kb = (fs.statSync(out).size / 1024).toFixed(0);
console.log(`web/index.html: ${kb} KB, JS ${(js.length / 1024).toFixed(0)} KB`);
