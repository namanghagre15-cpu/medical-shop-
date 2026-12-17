import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import QRCode from 'qrcode';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = join(root, 'public');
const dataDir = process.env.DATA_DIR ?? join(root, 'data');
const databasePath = join(dataDir, 'products.sqlite');
const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const publicWebsiteUrl = process.env.PUBLIC_SITE_URL ?? 'https://namanghagre15-cpu.github.io/medical-shop-/';
const parsedPublicWebsiteUrl = new URL(publicWebsiteUrl);
if (!['http:', 'https:'].includes(parsedPublicWebsiteUrl.protocol)) {
  throw new Error('PUBLIC_SITE_URL must use HTTP or HTTPS.');
}
const cookieName = 'wellnest_session';
const sessionLifetime = 8 * 60 * 60 * 1000;
const maxBodyBytes = 32 * 1024;
const initialProducts = JSON.parse(await readFile(join(publicDir, 'products.json'), 'utf8'));
const pharmacyProfile = JSON.parse(await readFile(join(publicDir, 'pharmacy.json'), 'utf8'));
const allowedCategories = new Set([
  'Medicines',
  'Medical devices',
  'Wellness products',
  'Prescription medicine',
  'Personal care',
  'First aid'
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
    generic_name TEXT NOT NULL DEFAULT '',
    brand TEXT NOT NULL DEFAULT '',
    manufacturer TEXT NOT NULL DEFAULT '',
    strength TEXT NOT NULL DEFAULT '',
    pack_size TEXT NOT NULL DEFAULT '',
    stock_quantity INTEGER NOT NULL DEFAULT 0,
    stock_unit TEXT NOT NULL DEFAULT 'units',
    prescription_required INTEGER NOT NULL DEFAULT 0,
    ptr REAL,
    ptc REAL,
    stock_updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`);
const productColumns = new Set(database.prepare('PRAGMA table_info(products)').all().map((column) => column.name));
const productMigrations = [
  ['non_prescription', 'INTEGER NOT NULL DEFAULT 1'],
  ['generic_name', "TEXT NOT NULL DEFAULT ''"],
  ['brand', "TEXT NOT NULL DEFAULT ''"],
  ['manufacturer', "TEXT NOT NULL DEFAULT ''"],
  ['strength', "TEXT NOT NULL DEFAULT ''"],
  ['pack_size', "TEXT NOT NULL DEFAULT ''"],
  ['stock_quantity', 'INTEGER NOT NULL DEFAULT 0'],
  ['stock_unit', "TEXT NOT NULL DEFAULT 'units'"],
  ['prescription_required', 'INTEGER NOT NULL DEFAULT 0'],
  ['ptr', 'REAL'],
  ['ptc', 'REAL'],
  ['stock_updated_at', "TEXT NOT NULL DEFAULT ''"]
];
for (const [column, definition] of productMigrations) {
  if (!productColumns.has(column)) database.exec(`ALTER TABLE products ADD COLUMN ${column} ${definition}`);
}
database.exec("UPDATE products SET stock_updated_at = CURRENT_TIMESTAMP WHERE stock_updated_at = ''");
database.prepare('INSERT OR IGNORE INTO site_settings (key, value) VALUES (?, ?)').run('stock_reviewed_at', pharmacyProfile.lastWeeklyStockUpdate);

const productCount = database.prepare('SELECT COUNT(*) AS count FROM products').get().count;
if (productCount === 0) {
  const insertProduct = database.prepare(
    `INSERT INTO products (
      id, name, category, description, image, generic_name, brand, manufacturer, strength,
      pack_size, stock_quantity, stock_unit, prescription_required, ptr, ptc, published
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
  );
  for (const product of initialProducts) {
    insertProduct.run(
      product.id, product.name, product.category, product.description, product.image ?? '',
      product.genericName ?? '', product.brand ?? '', product.manufacturer ?? '', product.strength ?? '',
      product.packSize ?? '', product.stockQuantity ?? 0, product.stockUnit ?? 'units',
      Number(Boolean(product.prescriptionRequired)), product.ptr ?? null, product.ptc ?? null
    );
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
    if (field === 'category' && !allowedCategories.has(cleaned)) return { error: 'Choose a supported medicine or health-product category.' };
    product[field] = cleaned;
  }
  const optionalTextFields = {
    genericName: 120,
    brand: 100,
    manufacturer: 120,
    strength: 60,
    packSize: 80,
    stockUnit: 30
  };
  for (const [field, limit] of Object.entries(optionalTextFields)) {
    if (value[field] !== undefined && typeof value[field] !== 'string') return { error: `${field} must be text.` };
    const text = typeof value[field] === 'string'
      ? value[field].trim()
      : field === 'stockUnit' ? 'units' : '';
    if (text.length > limit) return { error: `${field} must be at most ${limit} characters.` };
    product[field] = text;
  }
  const stockQuantity = Number(value.stockQuantity ?? 0);
  if (!Number.isInteger(stockQuantity) || stockQuantity < 0 || stockQuantity > 10000000) {
    return { error: 'Stock quantity must be a whole number from 0 to 10,000,000.' };
  }
  product.stockQuantity = stockQuantity;
  for (const field of ['ptr', 'ptc']) {
    const price = value[field];
    if (price === undefined || price === null || price === '') {
      product[field] = null;
      continue;
    }
    const amount = Number(price);
    if (!Number.isFinite(amount) || amount < 0 || amount > 10000000) {
      return { error: `${field.toUpperCase()} must be a positive price or left blank.` };
    }
    product[field] = Math.round(amount * 100) / 100;
  }
  if (value?.image !== undefined && typeof value.image !== 'string') return { error: 'image must be text.' };
  product.image = typeof value?.image === 'string' ? value.image.trim() : '';
  if (product.image.length > 500) return { error: 'image must be at most 500 characters.' };
  if (product.image && !/^https:\/\/[^\s]+$/i.test(product.image)) {
    return { error: 'Image URL must use HTTPS.' };
  }
  if (value.prescriptionRequired !== undefined && typeof value.prescriptionRequired !== 'boolean') {
    return { error: 'prescriptionRequired must be true or false.' };
  }
  if (value.published !== undefined && typeof value.published !== 'boolean') return { error: 'published must be true or false.' };
  product.published = value.published !== false;
  product.prescriptionRequired = value.prescriptionRequired === true;
  return { product };
}

function adminProducts() {
  return database.prepare(
    `SELECT id, name, category, description, image, published, generic_name AS genericName,
      brand, manufacturer, strength, pack_size AS packSize, stock_quantity AS stockQuantity,
      stock_unit AS stockUnit, prescription_required AS prescriptionRequired, ptr, ptc
     FROM products ORDER BY created_at DESC, name`
  ).all().map((product) => ({
    ...product,
    published: Boolean(product.published),
    prescriptionRequired: Boolean(product.prescriptionRequired)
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
  if (request.method === 'GET' && path === '/api/pharmacy') {
    return json(response, 200, { pharmacy: { ...pharmacyProfile, publicWebsiteUrl } });
  }

  if (request.method === 'GET' && path === '/api/products') {
    const products = database.prepare(
      `SELECT id, name, category, description, image, generic_name AS genericName, brand, manufacturer,
        strength, pack_size AS packSize, stock_quantity AS stockQuantity, stock_unit AS stockUnit,
        prescription_required AS prescriptionRequired, ptr, ptc
       FROM products WHERE published = 1 ORDER BY name`
    ).all().map((product) => ({ ...product, prescriptionRequired: Boolean(product.prescriptionRequired) }));
    return json(response, 200, { products });
  }

  if (request.method === 'GET' && path === '/api/stock') {
    const products = database.prepare(
      `SELECT id, name, category, description, generic_name AS genericName, brand, manufacturer,
        strength, pack_size AS packSize, stock_quantity AS stockQuantity, stock_unit AS stockUnit,
        prescription_required AS prescriptionRequired, ptr, ptc
       FROM products WHERE published = 1 ORDER BY name`
    ).all().map((product) => ({ ...product, prescriptionRequired: Boolean(product.prescriptionRequired) }));
    const lastWeeklyStockUpdate = database.prepare(
      'SELECT value FROM site_settings WHERE key = ?'
    ).get('stock_reviewed_at')?.value ?? pharmacyProfile.lastWeeklyStockUpdate;
    return json(response, 200, { products, lastWeeklyStockUpdate });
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

  if (request.method === 'GET' && path === '/api/admin/stock-review') {
    const lastWeeklyStockUpdate = database.prepare(
      'SELECT value FROM site_settings WHERE key = ?'
    ).get('stock_reviewed_at')?.value ?? pharmacyProfile.lastWeeklyStockUpdate;
    return json(response, 200, { lastWeeklyStockUpdate });
  }

  if (request.method === 'POST' && path === '/api/admin/stock-review') {
    const reviewedAt = new Date().toISOString();
    database.prepare('INSERT OR REPLACE INTO site_settings (key, value) VALUES (?, ?)').run('stock_reviewed_at', reviewedAt);
    return json(response, 200, { lastWeeklyStockUpdate: reviewedAt });
  }

  if (request.method === 'POST' && path === '/api/admin/products') {
    const body = await readJson(request);
    const result = validateProduct(body);
    if (result.error) return json(response, 400, { error: result.error });
    const product = { id: randomBytes(12).toString('hex'), ...result.product };
    database.prepare(
      `INSERT INTO products (
        id, name, category, description, image, published, generic_name, brand, manufacturer,
        strength, pack_size, stock_quantity, stock_unit, prescription_required, ptr, ptc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      product.id, product.name, product.category, product.description, product.image, Number(product.published),
      product.genericName, product.brand, product.manufacturer, product.strength, product.packSize,
      product.stockQuantity, product.stockUnit || 'units', Number(product.prescriptionRequired), product.ptr, product.ptc
    );
    return json(response, 201, { product });
  }

  const productRoute = path.match(/^\/api\/admin\/products\/([a-z0-9-]+)$/i);
  if (productRoute && request.method === 'PUT') {
    const body = await readJson(request);
    const result = validateProduct(body);
    if (result.error) return json(response, 400, { error: result.error });
    const changes = database.prepare(
      `UPDATE products SET name = ?, category = ?, description = ?, image = ?, published = ?,
        generic_name = ?, brand = ?, manufacturer = ?, strength = ?, pack_size = ?, stock_quantity = ?,
        stock_unit = ?, prescription_required = ?, ptr = ?, ptc = ?, stock_updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    ).run(
      result.product.name, result.product.category, result.product.description, result.product.image,
      Number(result.product.published), result.product.genericName, result.product.brand,
      result.product.manufacturer, result.product.strength, result.product.packSize,
      result.product.stockQuantity, result.product.stockUnit || 'units',
      Number(result.product.prescriptionRequired), result.product.ptr, result.product.ptc, productRoute[1]
    );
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
    if (request.method === 'GET' && url.pathname === '/qr.svg') {
      const svg = await QRCode.toString(parsedPublicWebsiteUrl.href, {
        type: 'svg',
        margin: 2,
        width: 280,
        color: { dark: '#25352d', light: '#ffffff' }
      });
      response.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'"
      });
      return response.end(svg);
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' });
      return response.end('Method not allowed.');
    }
    const assets = {
      '/': ['index.html', 'text/html; charset=utf-8'],
      '/admin': ['index.html', 'text/html; charset=utf-8'],
      '/admin/': ['index.html', 'text/html; charset=utf-8'],
      '/pharmacy.html': ['pharmacy.html', 'text/html; charset=utf-8'],
      '/stock.html': ['stock.html', 'text/html; charset=utf-8'],
      '/vendor/gsap.min.js': ['../node_modules/gsap/dist/gsap.min.js', 'text/javascript; charset=utf-8'],
      '/vendor/ScrollToPlugin.min.js': ['../node_modules/gsap/dist/ScrollToPlugin.min.js', 'text/javascript; charset=utf-8'],
      '/vendor/ScrollTrigger.min.js': ['../node_modules/gsap/dist/ScrollTrigger.min.js', 'text/javascript; charset=utf-8'],
      '/products.json': ['products.json', 'application/json; charset=utf-8'],
      '/pharmacy.json': ['pharmacy.json', 'application/json; charset=utf-8'],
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
