// Puts everything into one file, index.html. Not squeezed together, so it can be read.
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
const read = f => readFileSync(f, 'utf8');
const js = (await build({entryPoints: ['src/app.js'], bundle: true, write: false, format: 'iife', charset: 'utf8', legalComments: 'none'})).outputFiles[0].text.replaceAll('</script', '<\\/script');
const parts = {
  HASH: 'sha256-' + createHash('sha256').update(js).digest('base64'), CSS: read('src/page.css').trim(), JS: js,
  MAP: read('data/map.json').replaceAll('<', '\\u003c'), CITIES: read('data/cities.json').replaceAll('<', '\\u003c'),
};
writeFileSync('index.html', read('src/page.html').replace(/%(HASH|CSS|JS|MAP|CITIES)%/g, (_, k) => parts[k]));
console.log('index.html', Math.round(read('index.html').length / 1024) + ' KB');
