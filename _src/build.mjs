// 将诗库、样式、脚本合并为单个可离线运行的 index.html
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(src, '..');
const data = JSON.parse(fs.readFileSync(path.join(root, '_data', 'curated_poems.json'), 'utf8'));
const poems = Array.isArray(data) ? data : data.poems;
if (!Array.isArray(poems) || !poems.length) throw new Error('curated_poems.json 中没有找到诗篇数组');
const annotations = JSON.parse(fs.readFileSync(path.join(root, '_data', 'annotations.json'), 'utf8'));
const missing = poems.filter((poem) => !annotations[poem.id] || !annotations[poem.id].translation);
if (missing.length) throw new Error(`以下内置诗篇缺少释义：${missing.map((poem) => poem.id).join(', ')}`);
for (const poem of poems) {
  poem.translation = annotations[poem.id].translation;
  poem.notes = annotations[poem.id].notes || '';
}
const json = JSON.stringify(poems)
  .replace(/</g, '\\u003c')
  .replace(/\u2028/g, '\\u2028')
  .replace(/\u2029/g, '\\u2029');
let script = fs.readFileSync(path.join(src, 'app.js'), 'utf8');
if (!script.includes('__POEMS_JSON__')) throw new Error('app.js 缺少 __POEMS_JSON__ 占位符');
script = script.replace('__POEMS_JSON__', () => json);
const style = fs.readFileSync(path.join(src, 'style.css'), 'utf8');
let html = fs.readFileSync(path.join(src, 'shell.html'), 'utf8');
if (!html.includes('/*__STYLES__*/') || !html.includes('/*__SCRIPT__*/')) throw new Error('shell.html 缺少占位符');
html = html.replace('/*__STYLES__*/', () => style).replace('/*__SCRIPT__*/', () => script);
fs.writeFileSync(path.join(root, 'index.html'), html, 'utf8');
console.log(`Built ${path.join(root, 'index.html')} · ${poems.length} poems · ${(Buffer.byteLength(html, 'utf8') / 1024).toFixed(0)} KB`);
