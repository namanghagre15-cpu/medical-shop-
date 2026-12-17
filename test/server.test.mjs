import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const username = 'staff-test';
const password = randomBytes(24).toString('hex');
const dataDirectory = mkdtempSync(join(tmpdir(), 'wellnest-test-'));
let serverProcess;
let baseUrl;
let output = '';

before(async () => {
  serverProcess = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: '0',
      DATA_DIR: dataDirectory,
      ADMIN_USERNAME: username,
      ADMIN_PASSWORD: password,
      PUBLIC_SITE_URL: 'https://wellnest.example/pharmacy/',
      NODE_ENV: 'test'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  serverProcess.stdout.setEncoding('utf8');
  serverProcess.stderr.setEncoding('utf8');
  serverProcess.stdout.on('data', (chunk) => { output += chunk; });
  serverProcess.stderr.on('data', (chunk) => { output += chunk; });

  const deadline = Date.now() + 5000;
  while (!baseUrl && Date.now() < deadline) {
    const match = output.match(/running at http:\/\/127\.0\.0\.1:(\d+)/);
    if (match) baseUrl = `http://127.0.0.1:${match[1]}`;
    else if (serverProcess.exitCode !== null) throw new Error(`Server exited early:\n${output}`);
    else await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.ok(baseUrl, `Server did not start:\n${output}`);
});

after(async () => {
  if (serverProcess && serverProcess.exitCode === null) {
    serverProcess.kill('SIGTERM');
    await new Promise((resolve) => serverProcess.once('exit', resolve));
  }
  rmSync(dataDirectory, { recursive: true, force: true });
});

test('public catalog and protected staff product management', async () => {
  const homePage = await fetch(baseUrl);
  assert.equal(homePage.status, 200);
  assert.match(homePage.headers.get('content-security-policy'), /frame-ancestors 'none'/);
  assert.match(await homePage.text(), /data-page="home"/);
  const adminPage = await fetch(`${baseUrl}/admin`);
  assert.equal(adminPage.status, 200);
  assert.equal((await adminPage.text()).includes('data-page="home"'), true);
  assert.equal((await fetch(`${baseUrl}/pharmacy.html`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/stock.html`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/pharmacy.json`)).status, 200);
  const qrResponse = await fetch(`${baseUrl}/qr.svg`);
  assert.equal(qrResponse.status, 200);
  assert.match(qrResponse.headers.get('content-type'), /image\/svg\+xml/);
  assert.match(await qrResponse.text(), /<svg/);
  assert.equal((await fetch(`${baseUrl}/styles.css`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/app.js`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/vendor/gsap.min.js`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/vendor/ScrollToPlugin.min.js`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/vendor/ScrollTrigger.min.js`)).status, 200);

  const publicResponse = await fetch(`${baseUrl}/api/products`);
  assert.equal(publicResponse.status, 200);
  const initialCatalog = await publicResponse.json();
  assert.equal(initialCatalog.products.length, 6);
  assert.ok(initialCatalog.products.every((product) => !('published' in product)));
  assert.ok(initialCatalog.products.some((product) => product.prescriptionRequired));
  const stockResponse = await fetch(`${baseUrl}/api/stock`);
  assert.equal(stockResponse.status, 200);
  const stock = await stockResponse.json();
  assert.equal(stock.products.length, 6);
  assert.ok(stock.lastWeeklyStockUpdate);
  const pharmacyResponse = await fetch(`${baseUrl}/api/pharmacy`);
  assert.equal(pharmacyResponse.status, 200);
  const pharmacy = (await pharmacyResponse.json()).pharmacy;
  assert.equal(pharmacy.demoMode, true);
  assert.equal(pharmacy.publicWebsiteUrl, 'https://wellnest.example/pharmacy/');

  const unauthorized = await fetch(`${baseUrl}/api/admin/products`);
  assert.equal(unauthorized.status, 401);

  const deniedLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'wrong-password' })
  });
  assert.equal(deniedLogin.status, 401);

  const login = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  const sessionCookie = cookie.split(';')[0];

  const adminCatalog = await fetch(`${baseUrl}/api/admin/products`, { headers: { Cookie: sessionCookie } });
  assert.equal(adminCatalog.status, 200);
  const existing = (await adminCatalog.json()).products[0];
  const updated = {
    ...existing,
    name: 'Updated catalog item',
    published: false,
    stockQuantity: 99,
    prescriptionRequired: true,
    ptr: 14.5,
    ptc: 16
  };
  const editResponse = await fetch(`${baseUrl}/api/admin/products/${existing.id}`, {
    method: 'PUT',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify(updated)
  });
  assert.equal(editResponse.status, 200, JSON.stringify(await editResponse.json()));
  const publicAfterEdit = await (await fetch(`${baseUrl}/api/products`)).json();
  assert.ok(!publicAfterEdit.products.some((product) => product.id === existing.id));

  const invalidProduct = await fetch(`${baseUrl}/api/admin/products`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: '<script>', category: 'First aid', description: 'Unsafe image', image: 'http://example.test/image.png' })
  });
  assert.equal(invalidProduct.status, 400);

  const invalidQuantity = await fetch(`${baseUrl}/api/admin/products`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Invalid stock count',
      category: 'Medicines',
      description: 'A sample catalog entry.',
      image: '',
      published: true,
      stockQuantity: -1
    })
  });
  assert.equal(invalidQuantity.status, 400);

  const unsupportedCategory = await fetch(`${baseUrl}/api/admin/products`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Prescription medicines',
      category: 'Prescription medicines',
      description: 'Not part of this catalog.',
      image: '',
      published: true
    })
  });
  assert.equal(unsupportedCategory.status, 400);

  const createResponse = await fetch(`${baseUrl}/api/admin/products`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'New prescription inventory item',
      category: 'Prescription medicine',
      description: 'A public stock listing marked prescription-required.',
      image: '',
      published: true,
      genericName: 'Sample generic name',
      brand: 'Sample brand',
      manufacturer: 'Sample manufacturer',
      strength: '10 mg',
      packSize: '10 tablets',
      stockQuantity: 5,
      stockUnit: 'strips',
      prescriptionRequired: true,
      ptr: 12.5,
      ptc: 15
    })
  });
  assert.equal(createResponse.status, 201);
  const created = (await createResponse.json()).product;
  const publicStock = await (await fetch(`${baseUrl}/api/stock`)).json();
  const listedProduct = publicStock.products.find((product) => product.id === created.id);
  assert.equal(listedProduct.stockQuantity, 5);
  assert.equal(listedProduct.prescriptionRequired, true);
  assert.equal(listedProduct.ptr, 12.5);

  const reviewResponse = await fetch(`${baseUrl}/api/admin/stock-review`, {
    method: 'POST',
    headers: { Cookie: sessionCookie }
  });
  assert.equal(reviewResponse.status, 200);
  assert.ok((await reviewResponse.json()).lastWeeklyStockUpdate);

  const deleteResponse = await fetch(`${baseUrl}/api/admin/products/${created.id}`, {
    method: 'DELETE',
    headers: { Cookie: sessionCookie }
  });
  assert.equal(deleteResponse.status, 200);

  const logout = await fetch(`${baseUrl}/api/admin/logout`, {
    method: 'POST',
    headers: { Cookie: sessionCookie }
  });
  assert.equal(logout.status, 200);
  const expiredAccess = await fetch(`${baseUrl}/api/admin/products`, { headers: { Cookie: sessionCookie } });
  assert.equal(expiredAccess.status, 401);
});
