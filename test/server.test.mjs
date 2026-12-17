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
  assert.match(await homePage.text(), /A little care/);
  const adminPage = await fetch(`${baseUrl}/admin`);
  assert.equal(adminPage.status, 200);
  assert.match(await adminPage.text(), /Staff sign in/);
  assert.equal((await fetch(`${baseUrl}/styles.css`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/app.js`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/vendor/gsap.min.js`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/vendor/ScrollToPlugin.min.js`)).status, 200);

  const publicResponse = await fetch(`${baseUrl}/api/products`);
  assert.equal(publicResponse.status, 200);
  const initialCatalog = await publicResponse.json();
  assert.equal(initialCatalog.products.length, 6);
  assert.ok(initialCatalog.products.every((product) => !('published' in product)));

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
  const updated = { ...existing, name: 'Updated catalog item', published: false };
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

  const unconfirmedProduct = await fetch(`${baseUrl}/api/admin/products`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Unconfirmed item',
      category: 'First aid',
      description: 'A sample catalog entry.',
      image: '',
      published: true,
      nonPrescription: false
    })
  });
  assert.equal(unconfirmedProduct.status, 400);

  const unsupportedCategory = await fetch(`${baseUrl}/api/admin/products`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Prescription medicines',
      category: 'Prescription medicines',
      description: 'Not part of this catalog.',
      image: '',
      published: true,
      nonPrescription: true
    })
  });
  assert.equal(unsupportedCategory.status, 400);

  const createResponse = await fetch(`${baseUrl}/api/admin/products`, {
    method: 'POST',
    headers: { Cookie: sessionCookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'New first-aid item',
      category: 'First aid',
      description: 'A sample catalog entry.',
      image: '',
      published: true,
      nonPrescription: true
    })
  });
  assert.equal(createResponse.status, 201);
  const created = (await createResponse.json()).product;
  assert.ok((await (await fetch(`${baseUrl}/api/products`)).json()).products.some((product) => product.id === created.id));

  const logout = await fetch(`${baseUrl}/api/admin/logout`, {
    method: 'POST',
    headers: { Cookie: sessionCookie }
  });
  assert.equal(logout.status, 200);
  const expiredAccess = await fetch(`${baseUrl}/api/admin/products`, { headers: { Cookie: sessionCookie } });
  assert.equal(expiredAccess.status, 401);
});
