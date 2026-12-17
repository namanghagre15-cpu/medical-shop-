import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = join(root, 'site');
const basePath = process.env.PAGES_BASE_PATH ?? '/';
const publicSiteUrl = process.env.PAGES_SITE_URL ?? `https://namanghagre15-cpu.github.io${basePath}`;

if (!/^\/(?:[A-Za-z0-9._-]+\/)*$/.test(basePath) || basePath.includes('..')) {
  throw new Error('PAGES_BASE_PATH must be a slash-delimited URL path, such as /medical-shop/.');
}

await rm(output, { recursive: true, force: true });
await mkdir(join(output, 'vendor'), { recursive: true });

const siteUrl = new URL(publicSiteUrl);
if (!['http:', 'https:'].includes(siteUrl.protocol)) throw new Error('PAGES_SITE_URL must use HTTP or HTTPS.');

for (const filename of ['index.html', 'pharmacy.html', 'stock.html']) {
  const html = await readFile(join(root, 'public', filename), 'utf8');
  const pagesHtml = html
    .replace(/<html lang="en"([^>]*)>/, '<html lang="en"$1 data-mode="pages">')
    .replace('<base href="/">', `<base href="${basePath}">`);
  if (!pagesHtml.includes('data-mode="pages"') || !pagesHtml.includes(`<base href="${basePath}">`)) {
    throw new Error(`Unable to configure ${filename} for static Pages.`);
  }
  await writeFile(join(output, filename), pagesHtml);
}

for (const filename of ['app.js', 'styles.css', 'products.json', 'pharmacy.json']) {
  await copyFile(join(root, 'public', filename), join(output, filename));
}
for (const filename of ['gsap.min.js', 'ScrollToPlugin.min.js', 'ScrollTrigger.min.js']) {
  await copyFile(join(root, 'node_modules/gsap/dist', filename), join(output, 'vendor', filename));
}
const qrSvg = await QRCode.toString(siteUrl.href, {
  type: 'svg',
  margin: 2,
  width: 280,
  color: { dark: '#25352d', light: '#ffffff' }
});
await writeFile(join(output, 'qr.svg'), qrSvg);
await writeFile(join(output, '.nojekyll'), '');
console.log(`Built static GitHub Pages site at ${output} for ${siteUrl.href}`);
