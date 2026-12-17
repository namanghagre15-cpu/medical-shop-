import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, 'site');
const basePath = process.env.PAGES_BASE_PATH ?? '/';

if (!/^\/(?:[A-Za-z0-9._-]+\/)*$/.test(basePath) || basePath.includes('..')) {
  throw new Error('PAGES_BASE_PATH must be a slash-delimited URL path, such as /medical-shop/.');
}

await rm(output, { recursive: true, force: true });
await mkdir(join(output, 'vendor'), { recursive: true });

const html = await readFile(join(root, 'public/index.html'), 'utf8');
const pagesHtml = html
  .replace('<html lang="en">', '<html lang="en" data-mode="pages">')
  .replace('<base href="/">', `<base href="${basePath}">`);
if (!pagesHtml.includes('data-mode="pages"') || !pagesHtml.includes(`<base href="${basePath}">`)) {
  throw new Error('Unable to configure the static Pages document.');
}
await writeFile(join(output, 'index.html'), pagesHtml);

for (const filename of ['app.js', 'styles.css', 'products.json']) {
  await copyFile(join(root, 'public', filename), join(output, filename));
}
for (const filename of ['gsap.min.js', 'ScrollToPlugin.min.js']) {
  await copyFile(join(root, 'node_modules/gsap/dist', filename), join(output, 'vendor', filename));
}
await writeFile(join(output, '.nojekyll'), '');
console.log(`Built static GitHub Pages site at ${output} with base path ${basePath}`);
