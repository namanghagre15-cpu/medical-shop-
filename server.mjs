import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, 'public');
const dataDir = process.env.DATA_DIR ?? join(root, 'data');
const databasePath = join(dataDir, 'products.sqlite');
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const cookieName = 'wellnest_session';
const sessionLifetime = 8 * 60 * 60 * 1000;
const maxBodyBytes = 32 * 1024;
const allowedCategories = new Set([
  'Vitamins & supplements',
  'Health devices',
  'Personal care',
  'First aid',
  'Family care'
]);
const sessions = new Map();
const loginAttempts = new Map();
const adminUsername = process.env.ADMIN_USERNAME ?? '';
const adminPassword = process.env.ADMIN_PASSWORD ?? '';
if (adminUsername.length > 100 || adminPassword.length > 200) {
  throw new Error('ADMIN_USERNAME must be at most 100 characters and ADMIN_PASSWORD at most 200 characters.');
}
const adminSalt = randomBytes(16);
const adminPasswordHash = adminPassword ? scryptSync(adminPassword, adminSalt, 64) : null;

if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('PORT must be an integer between 0 and 65535.');
}

mkdirSync(dataDir, { recursive: true });
const database = new DatabaseSync(databasePath);
database.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    image TEXT NOT NULL DEFAULT '',
    published INTEGER NOT NULL DEFAULT 1,
    non_prescription INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);
const productColumns = database.prepare('PRAGMA table_info(products)').all();
if (!productColumns.some((column) => column.name === 'non_prescription')) {
  database.exec('ALTER TABLE products ADD COLUMN non_prescription INTEGER NOT NULL DEFAULT 1');
}

const initialProducts = JSON.parse(await readFile(join(publicDir, 'products.json'), 'utf8'));

const productCount = database.prepare('SELECT COUNT(*) AS count FROM products').get().count;
if (productCount === 0) {
  const insertProduct = database.prepare(
    'INSERT INTO products (id, name, category, description, image, published) VALUES (?, ?, ?, ?, ?, 1)'
  );
  for (const product of initialProducts) {
    insertProduct.run(product.id, product.name, product.category, product.description, product.image ?? '');
  }
}

function json(response, status, value, headers = {}) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
    ...headers
  });
  response.end(JSON.stringify(value));
}

function safeEqual(left, right) {
  const leftHash = createHash('sha256').update(left).digest();
  const rightHash = createHash('sha256').update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((part) => {
    const separator = part.indexOf('=');
    if (separator < 0) return ['', ''];
    const rawValue = part.slice(separator + 1).trim();
    try {
      return [part.slice(0, separator).trim(), decodeURIComponent(rawValue)];
    } catch {
      return [part.slice(0, separator).trim(), ''];
    }
  }).filter(([key]) => key));
}

function getSession(request) {
  const token = parseCookies(request.headers.cookie)[cookieName];
  const expiresAt = sessions.get(token);
  if (!token || !expiresAt) return null;
  if (expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return token;
}

function requireAdmin(request, response) {
  if (!getSession(request)) {
    json(response, 401, { error: 'Staff sign-in required.' });
    return false;
  }
  return true;
}

async function readJson(request) {
  if (!request.headers['content-type']?.includes('application/json')) {
    const error = new Error('Request must use application/json.');
    error.status = 415;
    throw error;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      const error = new Error('Request body is too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Request body must be valid JSON.');
    error.status = 400;
    throw error;
  }
}

function validateProduct(value) {
  const fields = ['name', 'category', 'description'];
  const product = {};
  for (const field of fields) {
    if (typeof value?.[field] !== 'string') return { error: `${field} is required.` };
    const cleaned = value[field].trim();
    const limit = field === 'description' ? 500 : 100;
    if (!cleaned || cleaned.length > limit) return { error: `${field} must be 1-${limit} characters.` };
    if (field === 'category' && !allowedCategories.has(cleaned)) return { error: 'Choose an allowed non-prescription product category.' };
    product[field] = cleaned;
  }
  if (value?.image !== undefined && typeof value.image !== 'string') return { error: 'image must be text.' };
  product.image = typeof value?.image === 'string' ? value.image.trim() : '';
  if (product.image.length > 500) return { error: 'image must be at most 500 characters.' };
  if (product.image && !/^https:\/\/[^\s]+$/i.test(product.image)) {
    return { error: 'Image URL must use HTTPS.' };
  }
  if (value.nonPrescription !== true) return { error: 'Confirm that this is a non-prescription product.' };
  if (value.published !== undefined && typeof value.published !== 'boolean') return { error: 'published must be true or false.' };
  product.published = value.published !== false;
  product.nonPrescription = true;
  return { product };
}

function adminProducts() {
  return database.prepare(
    'SELECT id, name, category, description, image, published, non_prescription FROM products ORDER BY created_at DESC, name'
  ).all().map((product) => ({
    ...product,
    published: Boolean(product.published),
    nonPrescription: Boolean(product.non_prescription)
  }));
}

function sendStatic(response, filename, contentType, method) {
  readFile(join(publicDir, filename)).then((content) => {
    response.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https:; connect-src 'self'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'"
    });
    response.end(method === 'HEAD' ? undefined : content);
  }).catch((error) => {
    console.error(`Unable to serve ${filename}:`, error);
    response.writeHead(500);
    response.end('Unable to load website.');
  });
}

async function handleApi(request, response, url) {
  const path = url.pathname;
  if (request.method === 'GET' && path === '/api/products') {
    const products = database.prepare(
      'SELECT id, name, category, description, image FROM products WHERE published = 1 AND non_prescription = 1 ORDER BY name'
    ).all();
    return json(response, 200, { products });
  }

  if (request.method === 'GET' && path === '/api/admin/session') {
    return json(response, 200, { authenticated: Boolean(getSession(request)) });
  }

  if (request.method === 'POST' && path === '/api/admin/login') {
    if (!adminPasswordHash || !adminUsername) {
      return json(response, 503, { error: 'Staff access is not configured. Set ADMIN_USERNAME and ADMIN_PASSWORD.' });
    }
    const ip = request.socket.remoteAddress ?? 'unknown';
    const attempt = loginAttempts.get(ip);
    if (attempt && attempt.count >= 5 && Date.now() - attempt.startedAt < 15 * 60 * 1000) {
      return json(response, 429, { error: 'Too many sign-in attempts. Try again later.' });
    }
    const body = await readJson(request);
    const password = typeof body.password === 'string' ? body.password : '';
    const username = typeof body.username === 'string' ? body.username : '';
    if (username.length > 100 || password.length > 200) {
      return json(response, 400, { error: 'Username or password is too long.' });
    }
    const submittedHash = scryptSync(password, adminSalt, 64);
    if (!safeEqual(username, adminUsername) || !timingSafeEqual(submittedHash, adminPasswordHash)) {
      const current = loginAttempts.get(ip);
      if (!current || Date.now() - current.startedAt >= 15 * 60 * 1000) {
        loginAttempts.set(ip, { count: 1, startedAt: Date.now() });
      } else {
        current.count += 1;
      }
      return json(response, 401, { error: 'Invalid username or password.' });
    }
    loginAttempts.delete(ip);
    const token = randomBytes(32).toString('hex');
    sessions.set(token, Date.now() + sessionLifetime);
    const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
    return json(response, 200, { authenticated: true }, {
      'Set-Cookie': `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${sessionLifetime / 1000}${secure}`
    });
  }

  if (request.method === 'POST' && path === '/api/admin/logout') {
    const token = getSession(request);
    if (token) sessions.delete(token);
    return json(response, 200, { authenticated: false }, {
      'Set-Cookie': `${cookieName}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`
    });
  }

  if (!path.startsWith('/api/admin/')) return json(response, 404, { error: 'Not found.' });
  if (!requireAdmin(request, response)) return;

  if (request.method === 'GET' && path === '/api/admin/products') {
    return json(response, 200, { products: adminProducts() });
  }

  if (request.method === 'POST' && path === '/api/admin/products') {
    const body = await readJson(request);
    const result = validateProduct(body);
    if (result.error) return json(response, 400, { error: result.error });
    const product = { id: randomBytes(12).toString('hex'), ...result.product };
    database.prepare(
      'INSERT INTO products (id, name, category, description, image, published, non_prescription) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(product.id, product.name, product.category, product.description, product.image, Number(product.published), 1);
    return json(response, 201, { product });
  }

  const productRoute = path.match(/^\/api\/admin\/products\/([a-z0-9-]+)$/i);
  if (productRoute && request.method === 'PUT') {
    const body = await readJson(request);
    const result = validateProduct(body);
    if (result.error) return json(response, 400, { error: result.error });
    const changes = database.prepare(
      'UPDATE products SET name = ?, category = ?, description = ?, image = ?, published = ?, non_prescription = ? WHERE id = ?'
    ).run(result.product.name, result.product.category, result.product.description, result.product.image, Number(result.product.published), 1, productRoute[1]);
    if (changes.changes === 0) return json(response, 404, { error: 'Product not found.' });
    return json(response, 200, { product: { id: productRoute[1], ...result.product } });
  }

  if (productRoute && request.method === 'DELETE') {
    const changes = database.prepare('DELETE FROM products WHERE id = ?').run(productRoute[1]);
    if (changes.changes === 0) return json(response, 404, { error: 'Product not found.' });
    return json(response, 200, { deleted: true });
  }

  return json(response, 404, { error: 'Not found.' });
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${request.headers.host ?? 'localhost'}`);
    if (url.pathname.startsWith('/api/')) return await handleApi(request, response, url);
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      return response.end('Method not allowed.');
    }
    const assets = {
      '/': ['index.html', 'text/html; charset=utf-8'],
      '/admin': ['index.html', 'text/html; charset=utf-8'],
      '/admin/': ['index.html', 'text/html; charset=utf-8'],
      '/vendor/gsap.min.js': ['../node_modules/gsap/dist/gsap.min.js', 'text/javascript; charset=utf-8'],
      '/vendor/ScrollToPlugin.min.js': ['../node_modules/gsap/dist/ScrollToPlugin.min.js', 'text/javascript; charset=utf-8'],
      '/products.json': ['products.json', 'application/json; charset=utf-8'],
      '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
      '/app.js': ['app.js', 'text/javascript; charset=utf-8']
    };
    const asset = assets[url.pathname];
    if (!asset) {
      response.writeHead(404);
      return response.end('Not found.');
    }
    return sendStatic(response, ...asset, request.method);
  } catch (error) {
    if (response.headersSent) return response.destroy(error);
    console.error('Request failed:', error);
    json(response, error.status ?? 500, { error: error.status ? error.message : 'Unexpected server error.' });
  }
});

server.listen(port, host, () => {
  console.log(`Wellnest Medical Shop is running at http://${host}:${server.address().port}`);
  console.log(adminUsername && adminPassword ? 'Staff administration is configured.' : 'Staff administration is disabled until ADMIN_USERNAME and ADMIN_PASSWORD are set.');
});

function close() {
  server.close(() => {
    database.close();
    process.exit(0);
  });
}

process.on('SIGINT', close);
process.on('SIGTERM', close);
