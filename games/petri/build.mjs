// Сборка: esbuild бандлит src/main.js в один IIFE и инлайнит его, CSS и шрифты (base64) в web/index.html.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const r = (...p) => path.join(dir, ...p);

const fonts = [
  ['IBM Plex Sans', 300, 'ibm-plex-sans'], ['IBM Plex Sans', 400, 'ibm-plex-sans'], ['IBM Plex Sans', 500, 'ibm-plex-sans'],
  ['IBM Plex Mono', 400, 'ibm-plex-mono'], ['IBM Plex Mono', 500, 'ibm-plex-mono'],
];
const RANGES = {
  cyrillic: 'U+0301,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2116',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
};
let fontCss = '';
for (const [family, weight, pkg] of fonts) {
  for (const sub of ['latin', 'cyrillic']) {
    const file = r('node_modules', '@fontsource', pkg, 'files', `${pkg}-${sub}-${weight}-normal.woff2`);
    const b64 = fs.readFileSync(file).toString('base64');
    fontCss += `@font-face{font-family:"${family}";font-style:normal;font-weight:${weight};font-display:swap;src:url(data:font/woff2;base64,${b64}) format("woff2");unicode-range:${RANGES[sub]}}\n`;
  }
}

const res = await build({
  entryPoints: [r('src/main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  target: ['chrome69'],
  legalComments: 'none',
  logLevel: 'warning',
});
let js = res.outputFiles[0].text;
js = js.replace(/<\/script/gi, '<\\/script');
const css = fs.readFileSync(r('src/ui/style.css'), 'utf8').replace(/\s*\n\s*/g, '\n');

const html = `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">
<meta name="theme-color" content="#f1ebe0">
<meta name="color-scheme" content="light">
<title>Петри</title>
<style>
${fontCss}${css}
</style>
</head>
<body>
<div id="app"><canvas id="gl"></canvas><canvas id="ov"></canvas><div id="touch"></div></div>
<script>${js}</script>
</body>
</html>
`;
fs.mkdirSync(r('web'), { recursive: true });
fs.writeFileSync(r('web/index.html'), html);

// Копия для публикации как Artifact: площадка сама оборачивает страницу в <!doctype>/<head>/<body>
// (charset + viewport с viewport-fit=cover), поэтому здесь только <title>, <style>, разметка и скрипт.
// Пишем в dist/, а не в web/: всё из web/ попадает в assets APK.
const artifact = `<title>Петри</title>
<meta name="theme-color" content="#f1ebe0">
<style>
${fontCss}${css}
</style>
<div id="app"><canvas id="gl"></canvas><canvas id="ov"></canvas><div id="touch"></div></div>
<script>${js}</script>
`;
fs.mkdirSync(r('dist'), { recursive: true });
fs.writeFileSync(r('dist/artifact.html'), artifact);
console.log(`web/index.html: ${(html.length / 1024).toFixed(0)} КБ (js ${(js.length / 1024).toFixed(0)} КБ, шрифты ${(fontCss.length / 1024).toFixed(0)} КБ)`);
