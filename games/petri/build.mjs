// Сборка: esbuild бандлит src/main.js в IIFE и инлайнит JS, CSS и шрифты (base64) в web/index.html
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const r = (...p) => path.join(root, ...p);

const res = await build({
  entryPoints: [r('src/main.js')], bundle: true, minify: true, format: 'iife', target: ['es2020'],
  write: false, legalComments: 'none', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'warning',
});
let js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

// Шрифты IBM Plex: только нужные начертания и подмножества cyrillic + latin
const RANGE = {
  cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2074,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
};
const FONTS = [
  ['ibm-plex-sans', 'IBM Plex Sans', [300, 400, 500]],
  ['ibm-plex-mono', 'IBM Plex Mono', [400, 500]],
];
let fontCss = '';
for (const [pkg, family, weights] of FONTS) {
  for (const w of weights) for (const sub of ['cyrillic', 'latin']) {
    const f = r('node_modules/@fontsource', pkg, 'files', `${pkg}-${sub}-${w}-normal.woff2`);
    const b64 = fs.readFileSync(f).toString('base64');
    fontCss += `@font-face{font-family:'${family}';font-style:normal;font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${RANGE[sub]}}\n`;
  }
}
const css = fs.readFileSync(r('src/ui/style.css'), 'utf8');

const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<meta name="theme-color" content="#f1ebe0">
<title>Петри</title>
<style>${fontCss}${css}</style>
</head>
<body class="menu">
<canvas id="stage"></canvas>
<div id="ui"></div>
<script>${js}</script>
</body>
</html>
`;
// Копия для публикации как Artifact: платформа сама оборачивает страницу в <html>/<head>/<body>
const artArg = process.argv.find((a) => a.startsWith('--artifact='));
if (artArg) {
  const out = artArg.slice('--artifact='.length);
  const art = `<title>Петри (Sonnet)</title>
<style>${fontCss}${css}</style>
<canvas id="stage"></canvas>
<div id="ui"></div>
<script>document.body.classList.add('menu');</script>
<script>${js}</script>
`;
  fs.writeFileSync(out, art);
  console.log(`artifact: ${out} (${(art.length / 1024).toFixed(0)} КБ)`);
}
fs.mkdirSync(r('web'), { recursive: true });
fs.writeFileSync(r('web/index.html'), html);
console.log(`web/index.html: ${(html.length / 1024).toFixed(0)} КБ (js ${(js.length / 1024).toFixed(0)} КБ)`);
