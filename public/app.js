const productGrid = document.querySelector('#product-grid');
const dialog = document.querySelector('#product-dialog');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const pagesMode = document.documentElement.dataset.mode === 'pages';
const pageName = document.documentElement.dataset.page ?? 'home';
const pageColors = ['#dce5d2', '#e9d9c9', '#ddd6e6', '#e9e1c9', '#d4e1df', '#ead4cf'];
const categorySymbols = {
  'Medicines': '✳',
  'Prescription medicine': 'Rx',
  'Medical devices': '⌁',
  'Wellness products': '◒',
  'Personal care': '◌',
  'First aid': '+'
};
let products = [];
let selectedCategory = 'All';
let searchQuery = '';
let productRevealTriggers = [];

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function setupCardTilt(card, intensity = 8) {
  if (!window.gsap || reducedMotion || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const { gsap } = window;
  card.addEventListener('pointermove', (event) => {
    const bounds = card.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - .5;
    const y = (event.clientY - bounds.top) / bounds.height - .5;
    gsap.to(card, {
      rotateX: -y * intensity,
      rotateY: x * intensity,
      transformPerspective: 1100,
      duration: .35,
      ease: 'power2.out',
      overwrite: 'auto'
    });
  });
  card.addEventListener('pointerleave', () => {
    gsap.to(card, { rotateX: 0, rotateY: 0, duration: .55, ease: 'power3.out', overwrite: 'auto' });
  });
}

function animatePage() {
  if (!window.gsap || reducedMotion) return;
  const { gsap } = window;
  const plugins = [window.ScrollToPlugin, window.ScrollTrigger].filter(Boolean);
  if (plugins.length) gsap.registerPlugin(...plugins);
  if (document.querySelector('.hero-copy')) {
    gsap.from('.hero-copy > *', { y: 28, opacity: 0, duration: .9, stagger: .12, ease: 'power3.out', clearProps: 'all' });
  }
  if (document.querySelector('.hero-summary-card')) {
    gsap.from('.hero-summary-card > *', { y: 20, opacity: 0, duration: .75, stagger: .1, delay: .2, ease: 'power2.out', clearProps: 'all' });
    setupCardTilt(document.querySelector('.hero-summary-card'), 12);
    if (window.ScrollTrigger) {
      gsap.to('.hero-summary-card', {
        y: -42,
        ease: 'none',
        scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: .8 }
      });
    }
  }
  const revealTargets = document.querySelectorAll('.section-heading, .home-cta, .trust-strip > div, .page-intro, .profile-heading-card, .info-card, .qr-panel, .stock-summary, .stock-register');
  if (window.ScrollTrigger) {
    revealTargets.forEach((element) => {
      const hasDepth = element.matches('.home-cta, .profile-heading-card, .info-card, .qr-panel, .stock-summary, .stock-register');
      gsap.fromTo(element, {
        y: 34,
        opacity: 0,
        ...(hasDepth ? { rotateX: 6, transformPerspective: 1200, transformOrigin: 'center bottom' } : {})
      }, {
        y: 0,
        opacity: 1,
        rotateX: 0,
        rotateY: 0,
        duration: .85,
        ease: 'power2.out',
        clearProps: 'all',
        scrollTrigger: { trigger: element, start: 'top 88%', once: true }
      });
    });
  } else {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        gsap.fromTo(entry.target, { y: 24, opacity: 0 }, {
          y: 0, opacity: 1, duration: .8, ease: 'power2.out', clearProps: 'all'
        });
        observer.unobserve(entry.target);
      }
    }, { threshold: .12 });
    revealTargets.forEach((element) => observer.observe(element));
  }

  document.querySelectorAll('a[href^="#"]').forEach((link) => {
    link.addEventListener('click', (event) => {
      const target = document.querySelector(link.getAttribute('href'));
      if (!target) return;
      event.preventDefault();
      gsap.to(window, {
        duration: .9,
        scrollTo: { y: target, offsetY: 70 },
        ease: 'power2.inOut',
        onComplete: () => history.replaceState(null, '', link.getAttribute('href'))
      });
    });
  });
}

function productMarkup(product, index) {
  const color = index % pageColors.length;
  const symbol = categorySymbols[product.category] ?? '✳';
  const artwork = product.image
    ? `<img class="product-photo" src="${escapeHTML(product.image)}" alt="" loading="lazy">`
    : `<span class="product-shape"><span class="product-symbol">${symbol}</span></span>`;
  return `<article class="product-card" data-product-id="${escapeHTML(product.id)}">
    <div class="product-image tone-${color}" tabindex="0" aria-label="View ${escapeHTML(product.name)} details">
      <span class="product-index">${String(index + 1).padStart(2, '0')}</span>
      ${artwork}
      <button class="product-open" type="button" aria-label="More about ${escapeHTML(product.name)}">↗</button>
    </div>
    <div class="product-info">
      <p class="product-category">${escapeHTML(product.category)}</p>
      <h3>${escapeHTML(product.name)}</h3>
      <p>${escapeHTML(product.description)}</p>
    </div>
  </article>`;
}

function visibleProducts() {
  const query = searchQuery.toLocaleLowerCase();
  return products.filter((product) => {
    const matchesCategory = selectedCategory === 'All' || product.category === selectedCategory;
    const matchesSearch = !query || `${product.name} ${product.category} ${product.description}`.toLocaleLowerCase().includes(query);
    return matchesCategory && matchesSearch;
  });
}

function renderCategories() {
  const categories = ['All', ...new Set(products.map((product) => product.category))];
  const tabs = document.querySelector('#category-tabs');
  tabs.innerHTML = categories.map((category) => `<button class="category-tab" type="button" aria-pressed="${category === selectedCategory}" data-category="${escapeHTML(category)}">${escapeHTML(category)}</button>`).join('');
  tabs.addEventListener('click', (event) => {
    const button = event.target.closest('[data-category]');
    if (!button) return;
    selectedCategory = button.dataset.category;
    tabs.querySelectorAll('[data-category]').forEach((tab) => tab.setAttribute('aria-pressed', String(tab === button)));
    renderProducts();
  });
}

function renderProducts() {
  productRevealTriggers.forEach((trigger) => trigger.kill());
  productRevealTriggers = [];
  const shown = visibleProducts();
  productGrid.innerHTML = shown.length
    ? shown.map(productMarkup).join('')
    : '<p class="empty-message">No items match that search. Try another word or category.</p>';
  productGrid.querySelectorAll('.product-card').forEach((card, index) => {
    const product = shown[index];
    const open = () => showProduct(product);
    card.querySelector('.product-open').addEventListener('click', open);
    const image = card.querySelector('.product-image');
    image.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      open();
    });
    image.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        open();
      }
    });
    if (window.gsap && !reducedMotion) {
      const animation = window.gsap.fromTo(card, {
        y: 35,
        rotateX: 11,
        opacity: 0,
        transformPerspective: 1000,
        transformOrigin: 'center bottom'
      }, {
        y: 0,
        rotateX: 0,
        opacity: 1,
        duration: .7,
        delay: index * .055,
        ease: 'power3.out',
        clearProps: 'all',
        ...(window.ScrollTrigger ? {
          scrollTrigger: { trigger: card, start: 'top 94%', once: true }
        } : {})
      });
      if (animation.scrollTrigger) productRevealTriggers.push(animation.scrollTrigger);
      setupCardTilt(card, 10);
    }
  });
  if (window.ScrollTrigger && productRevealTriggers.length) window.ScrollTrigger.refresh();
}

function showProduct(product) {
  const colorIndex = products.findIndex((entry) => entry.id === product.id);
  const artwork = dialog.querySelector('.dialog-art');
  artwork.className = `dialog-art tone-${Math.max(0, colorIndex) % pageColors.length}`;
  artwork.innerHTML = product.image
    ? `<img class="product-photo" src="${escapeHTML(product.image)}" alt="">`
    : `<span class="product-shape"><span class="product-symbol">${categorySymbols[product.category] ?? '✳'}</span></span>`;
  dialog.querySelector('.dialog-category').textContent = product.category;
  dialog.querySelector('#dialog-title').textContent = product.name;
  dialog.querySelector('.dialog-description').textContent = product.description;
  dialog.showModal();
  if (window.gsap && !reducedMotion) {
    window.gsap.fromTo(artwork, { scale: .92, opacity: 0 }, { scale: 1, opacity: 1, duration: .45, ease: 'power2.out' });
    window.gsap.fromTo('.dialog-copy > *', { y: 12, opacity: 0 }, { y: 0, opacity: 1, duration: .4, stagger: .06, delay: .08, ease: 'power2.out' });
  }
}

async function loadCatalog() {
  try {
    const catalogUrl = pagesMode ? new URL('products.json', document.baseURI) : '/api/products';
    const response = await fetch(catalogUrl);
    if (!response.ok) throw new Error('The catalog is unavailable right now.');
    const catalog = await response.json();
    products = pagesMode ? catalog : catalog.products;
    renderCategories();
    renderProducts();
  } catch (error) {
    productGrid.innerHTML = `<p class="empty-message">${escapeHTML(error.message)}</p>`;
  }
}

function setupNavigation() {
  const year = document.querySelector('#current-year');
  if (year) year.textContent = new Date().getFullYear();
  document.querySelectorAll('[data-pharmacy-name]').forEach((element) => {
    element.textContent = 'Wellnest Demo Pharmacy';
  });
  if (pagesMode) document.querySelector('.footer-bottom a[href="/admin"]')?.remove();
  const menuToggle = document.querySelector('.menu-toggle');
  const nav = document.querySelector('#primary-nav');
  if (!menuToggle || !nav) return;
  menuToggle.addEventListener('click', () => {
    const isOpen = menuToggle.getAttribute('aria-expanded') === 'true';
    menuToggle.setAttribute('aria-expanded', String(!isOpen));
    menuToggle.setAttribute('aria-label', isOpen ? 'Open menu' : 'Close menu');
    nav.classList.toggle('is-open', !isOpen);
  });
  nav.addEventListener('click', (event) => {
    if (event.target.closest('a')) {
      nav.classList.remove('is-open');
      menuToggle.setAttribute('aria-expanded', 'false');
      menuToggle.setAttribute('aria-label', 'Open menu');
    }
  });
}

function formatDate(value) {
  const timestamp = Date.parse(value ?? '');
  if (!Number.isFinite(timestamp)) return 'Date not provided';
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  }).format(new Date(timestamp));
}

async function loadPharmacyPage() {
  try {
    const url = pagesMode ? new URL('pharmacy.json', document.baseURI) : '/api/pharmacy';
    const response = await fetch(url);
    if (!response.ok) throw new Error('Pharmacy information is not available.');
    const result = await response.json();
    const pharmacy = pagesMode ? result : result.pharmacy;
    document.title = `${pharmacy.pharmacyName} — Pharmacy details`;
    document.querySelectorAll('[data-pharmacy-name]').forEach((element) => {
      element.textContent = pharmacy.pharmacyName;
    });
    document.querySelector('#pharmacy-name').textContent = pharmacy.pharmacyName;
    document.querySelector('#pharmacy-type').textContent = pharmacy.hospitalPriceDisclosure
      ? 'Hospital / in-patient pharmacy'
      : 'Retail pharmacy';
    document.querySelector('#license-number').textContent = pharmacy.licenseNumber;
    document.querySelector('#license-holder').textContent = pharmacy.licenseHolder;
    document.querySelector('#pharmacy-address').textContent = pharmacy.address;
    document.querySelector('#pharmacy-phone').textContent = pharmacy.phone;
    document.querySelector('#pharmacy-email').textContent = pharmacy.email;
    document.querySelector('#pharmacist-name').textContent = pharmacy.pharmacistName;
    document.querySelector('#pharmacist-registration').textContent = pharmacy.pharmacistRegistrationNumber;
    if (pharmacy.demoMode) document.querySelector('#demo-notice').hidden = false;
    const photo = document.querySelector('#pharmacist-photo');
    if (pharmacy.pharmacistPhoto) {
      const photoUrl = new URL(pharmacy.pharmacistPhoto, document.baseURI);
      if (photoUrl.protocol === 'https:' || photoUrl.origin === location.origin) {
        photo.replaceChildren(Object.assign(document.createElement('img'), {
          src: photoUrl.href,
          alt: `Registered pharmacist ${pharmacy.pharmacistName}`
        }));
      }
    }
    const publicUrl = new URL(
      pharmacy.publicWebsiteUrl || new URL('./', document.baseURI).href,
      document.baseURI
    );
    const link = document.querySelector('#public-site-url');
    link.href = publicUrl.href;
    link.textContent = publicUrl.href;
    document.querySelector('#download-qr').href = new URL('qr.svg', document.baseURI).href;
  } catch (error) {
    const name = document.querySelector('#pharmacy-name');
    if (name) name.textContent = error.message;
  }
}

let stockProducts = [];
let stockQuery = '';
let hospitalPriceView = false;

function renderStockRows() {
  const body = document.querySelector('#stock-table-body');
  const showPrices = hospitalPriceView;
  const visible = stockProducts.filter((product) => {
    const query = stockQuery.toLocaleLowerCase();
    return !query || `${product.name} ${product.genericName} ${product.brand} ${product.manufacturer}`.toLocaleLowerCase().includes(query);
  });
  document.querySelector('#stock-table-head').innerHTML = `<tr>
    <th scope="col">Medicine / product</th>
    <th scope="col">Generic name · brand</th>
    <th scope="col">Pack</th>
    <th scope="col">Stock</th>
    ${showPrices ? '<th scope="col">PTR</th><th scope="col">PTC</th>' : ''}
  </tr>`;
  body.innerHTML = visible.length ? visible.map((product) => `<tr>
    <td><strong>${escapeHTML(product.name)}</strong>${product.strength ? `<span class="stock-strength">${escapeHTML(product.strength)}</span>` : ''}${product.prescriptionRequired ? '<span class="rx-badge">Prescription required</span>' : ''}</td>
    <td><span>${escapeHTML(product.genericName || '—')}</span><small>${escapeHTML(product.brand || product.manufacturer || '')}</small></td>
    <td>${escapeHTML(product.packSize || '—')}</td>
    <td><span class="stock-count">${Number(product.stockQuantity) > 0 ? escapeHTML(product.stockQuantity) : 'Out of stock'}</span><small>${Number(product.stockQuantity) > 0 ? escapeHTML(product.stockUnit || 'units') : 'Check with pharmacy'}</small></td>
    ${showPrices ? `<td>${product.ptr == null ? '—' : formatCurrency(product.ptr)}</td><td>${product.ptc == null ? '—' : formatCurrency(product.ptc)}</td>` : ''}
  </tr>`).join('') : `<tr><td class="stock-empty" colspan="${showPrices ? 6 : 4}">No stock items match your search.</td></tr>`;
}

function formatCurrency(value) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(Number(value));
}

async function loadStockPage() {
  try {
    const [stockResponse, pharmacyResponse] = await Promise.all([
      fetch(pagesMode ? new URL('products.json', document.baseURI) : '/api/stock'),
      fetch(pagesMode ? new URL('pharmacy.json', document.baseURI) : '/api/pharmacy')
    ]);
    if (!stockResponse.ok || !pharmacyResponse.ok) throw new Error('Medicine stock information is not available.');
    const stockData = await stockResponse.json();
    const pharmacyResult = await pharmacyResponse.json();
    const pharmacy = pagesMode ? pharmacyResult : pharmacyResult.pharmacy;
    stockProducts = pagesMode ? stockData : stockData.products;
    const lastUpdated = pagesMode ? pharmacy.lastWeeklyStockUpdate : stockData.lastWeeklyStockUpdate;
    const updatedAt = Date.parse(lastUpdated ?? '');
    const daysSinceUpdate = Number.isFinite(updatedAt) ? Math.max(0, Math.floor((Date.now() - updatedAt) / 86400000)) : null;
    document.title = `${pharmacy.pharmacyName} — Medicine stock`;
    document.querySelectorAll('[data-pharmacy-name]').forEach((element) => {
      element.textContent = pharmacy.pharmacyName;
    });
    document.querySelector('#stock-pharmacy-name').textContent = pharmacy.pharmacyName;
    document.querySelector('#weekly-update-label').textContent = formatDate(lastUpdated);
    document.querySelector('#weekly-update-status').textContent = daysSinceUpdate === null
      ? 'Weekly review date to be added'
      : daysSinceUpdate <= 7
        ? `Last review recorded ${daysSinceUpdate} day${daysSinceUpdate === 1 ? '' : 's'} ago`
        : 'Weekly review is due — please confirm the latest inventory';
    if (pharmacy.demoMode) document.querySelector('#demo-notice').hidden = false;
    const previewToggle = document.querySelector('#price-preview-toggle');
    if (pharmacy.demoMode) previewToggle.hidden = false;
    hospitalPriceView = Boolean(pharmacy.hospitalPriceDisclosure);
    if (hospitalPriceView) previewToggle.hidden = true;
    document.querySelector('#hospital-note').hidden = !hospitalPriceView;
    if (pharmacy.demoMode) {
      previewToggle.addEventListener('click', (event) => {
        const button = event.target.closest('[data-price-mode]');
        if (!button) return;
        hospitalPriceView = button.dataset.priceMode === 'hospital';
        previewToggle.querySelectorAll('[data-price-mode]').forEach((tab) => {
          tab.setAttribute('aria-pressed', String(tab === button));
        });
        document.querySelector('#hospital-note').hidden = !hospitalPriceView;
        renderStockRows();
      });
    }
    renderStockRows();
  } catch (error) {
    document.querySelector('#stock-table-body').innerHTML = `<tr><td class="stock-empty" colspan="6">${escapeHTML(error.message)}</td></tr>`;
  }
}

function setupHomePage() {
  document.querySelector('#product-search').addEventListener('input', (event) => {
    searchQuery = event.target.value.trim();
    renderProducts();
  });
  document.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  animatePage();
  loadCatalog();
}

function setupPharmacyPage() {
  animatePage();
  loadPharmacyPage();
}

function setupStockPage() {
  document.querySelector('#stock-search').addEventListener('input', (event) => {
    stockQuery = event.target.value.trim();
    renderStockRows();
  });
  animatePage();
  loadStockPage();
}

const adminCategories = ['Medicines', 'Prescription medicine', 'Medical devices', 'First aid', 'Personal care', 'Wellness products'];
let adminProducts = [];

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: 'same-origin',
    headers: { ...(options.body ? { 'Content-Type': 'application/json' } : {}), ...options.headers }
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'Something went wrong.');
  return data;
}

function adminShell(content) {
  document.body.innerHTML = `<div class="admin-page">
    <header class="admin-header">
      <a class="brand" href="/" aria-label="Wellnest home"><span class="brand-mark" aria-hidden="true">w</span><span>wellnest<span class="brand-period">.</span></span></a>
      <a class="admin-back" href="/">← Back to the shop</a>
    </header>
    <main class="admin-main">${content}</main>
  </div>`;
}

function loginView(message = '') {
  adminShell(`<p class="admin-kicker">Wellnest · Staff area</p>
    <h1 class="admin-title">Good to have<br>you here.</h1>
    <p class="admin-intro">Sign in to keep the everyday collection up to date.</p>
    <section class="admin-login-card">
      <form class="admin-form" id="login-form">
        <div class="form-field full"><label for="username">Username</label><input id="username" name="username" autocomplete="username" required maxlength="100"></div>
        <div class="form-field full"><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required maxlength="200"></div>
        <div class="form-actions"><button class="button button-dark" type="submit">Sign in <span aria-hidden="true">↗</span></button><span class="admin-message" role="status">${escapeHTML(message)}</span></div>
      </form>
    </section>`);
  document.querySelector('#login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const message = form.querySelector('.admin-message');
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    message.textContent = '';
    try {
      const formData = new FormData(form);
      await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ username: formData.get('username'), password: formData.get('password') })
      });
      await dashboardView();
    } catch (error) {
      message.textContent = error.message;
      submit.disabled = false;
    }
  });
}

function productForm(product = null) {
  const current = product ?? {
    id: '', name: '', category: adminCategories[0], description: '', image: '', published: true,
    genericName: '', brand: '', manufacturer: '', strength: '', packSize: '',
    stockQuantity: 0, stockUnit: 'units', prescriptionRequired: false, ptr: '', ptc: ''
  };
  return `<section class="admin-form-card">
    <p class="admin-kicker">${product ? 'Update inventory item' : 'Add an inventory item'}</p>
    <form class="admin-form" id="product-form" data-id="${escapeHTML(current.id)}">
      <div class="form-field"><label for="product-name">Medicine / product name</label><input id="product-name" name="name" required maxlength="100" value="${escapeHTML(current.name)}"></div>
      <div class="form-field"><label for="product-category">Category</label><select id="product-category" name="category">${adminCategories.map((category) => `<option${category === current.category ? ' selected' : ''}>${escapeHTML(category)}</option>`).join('')}</select></div>
      <div class="form-field"><label for="generic-name">Generic name</label><input id="generic-name" name="genericName" maxlength="120" value="${escapeHTML(current.genericName)}"></div>
      <div class="form-field"><label for="product-strength">Strength</label><input id="product-strength" name="strength" maxlength="60" value="${escapeHTML(current.strength)}"></div>
      <div class="form-field"><label for="product-brand">Brand</label><input id="product-brand" name="brand" maxlength="100" value="${escapeHTML(current.brand)}"></div>
      <div class="form-field"><label for="product-manufacturer">Manufacturer</label><input id="product-manufacturer" name="manufacturer" maxlength="120" value="${escapeHTML(current.manufacturer)}"></div>
      <div class="form-field"><label for="product-pack-size">Pack size</label><input id="product-pack-size" name="packSize" maxlength="80" value="${escapeHTML(current.packSize)}" placeholder="e.g. 10 tablets"></div>
      <div class="form-field"><label for="stock-quantity">Available stock</label><input id="stock-quantity" name="stockQuantity" type="number" min="0" max="10000000" step="1" required value="${escapeHTML(current.stockQuantity)}"></div>
      <div class="form-field"><label for="stock-unit">Stock unit</label><input id="stock-unit" name="stockUnit" maxlength="30" value="${escapeHTML(current.stockUnit)}" placeholder="strips, bottles, units"></div>
      <div class="form-field"><label for="ptr-price">PTR (₹, if applicable)</label><input id="ptr-price" name="ptr" type="number" min="0" step="0.01" value="${current.ptr ?? ''}"></div>
      <div class="form-field"><label for="ptc-price">PTC (₹, if applicable)</label><input id="ptc-price" name="ptc" type="number" min="0" step="0.01" value="${current.ptc ?? ''}"></div>
      <div class="form-field full"><label for="product-description">Stock / product note</label><textarea id="product-description" name="description" required maxlength="500">${escapeHTML(current.description)}</textarea></div>
      <div class="form-field full"><label for="product-image">Product image URL (optional, HTTPS)</label><input id="product-image" name="image" type="url" maxlength="500" value="${escapeHTML(current.image)}" placeholder="https://..."></div>
      <div class="form-actions">
        <label class="publish-check"><input name="prescriptionRequired" type="checkbox"${current.prescriptionRequired ? ' checked' : ''}> Prescription required</label>
        <label class="publish-check"><input name="published" type="checkbox"${current.published ? ' checked' : ''}> Show in public catalog</label>
        <button class="button button-dark" type="submit">${product ? 'Save changes' : 'Add to catalog'} <span aria-hidden="true">↗</span></button>
        ${product ? '<button class="admin-cancel" type="button" id="cancel-edit">Cancel</button>' : ''}
        <span class="admin-message" role="status"></span>
      </div>
    </form>
  </section>`;
}

function adminProductRows() {
  if (!adminProducts.length) return '<p class="admin-empty">No listings yet. Add the first item above.</p>';
  return `<div class="admin-product-list">${adminProducts.map((product) => `<article class="admin-product-row">
    <div><h3>${escapeHTML(product.name)}</h3><p>${escapeHTML(product.category)} · ${escapeHTML(product.stockQuantity)} ${escapeHTML(product.stockUnit || 'units')}${product.prescriptionRequired ? ' · Prescription required' : ''}</p></div>
    <span class="admin-product-status${product.published ? '' : ' draft'}">${product.published ? 'Published' : 'Hidden'}</span>
    <div class="admin-row-actions"><button type="button" data-edit="${escapeHTML(product.id)}">Edit</button><button type="button" data-delete="${escapeHTML(product.id)}" aria-label="Delete ${escapeHTML(product.name)}">Delete</button></div>
  </article>`).join('')}</div>`;
}

async function dashboardView(editingProduct = null, notice = '') {
  let stockReview;
  try {
    const [productResponse, reviewResponse] = await Promise.all([
      api('/api/admin/products'),
      api('/api/admin/stock-review')
    ]);
    adminProducts = productResponse.products;
    stockReview = reviewResponse.lastWeeklyStockUpdate;
  } catch (error) {
    return loginView(error.message);
  }
  adminShell(`<div class="admin-toolbar"><button class="admin-logout" id="logout" type="button">Sign out ↗</button></div>
    <p class="admin-kicker">Wellnest · Staff area</p>
    <h1 class="admin-title">Medicine stock.</h1>
    <p class="admin-intro">Manage public stock quantities and record the weekly inventory review. This site does not accept orders or payments.</p>
    <section class="admin-stock-review"><div><p class="admin-kicker">Last weekly stock review</p><strong>${escapeHTML(formatDate(stockReview))}</strong></div><button class="button button-dark" id="mark-stock-reviewed" type="button">Mark weekly review complete <span aria-hidden="true">↻</span></button></section>
    ${productForm(editingProduct)}
    <div class="admin-products-head"><h2>Catalog listings</h2><span class="admin-kicker">${adminProducts.length} items</span></div>
    ${adminProductRows()}
    <p class="admin-message" role="status">${escapeHTML(notice)}</p>`);

  document.querySelector('#logout').addEventListener('click', async () => {
    try {
      await api('/api/admin/logout', { method: 'POST' });
      loginView();
    } catch (error) {
      document.querySelector('.admin-products-head').insertAdjacentHTML('afterend', `<p class="admin-message">${escapeHTML(error.message)}</p>`);
    }
  });
  document.querySelector('#mark-stock-reviewed').addEventListener('click', async (event) => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await api('/api/admin/stock-review', { method: 'POST' });
      await dashboardView(null, 'Weekly stock review recorded.');
    } catch (error) {
      button.disabled = false;
      document.querySelector('.admin-stock-review').insertAdjacentHTML('beforeend', `<p class="admin-message">${escapeHTML(error.message)}</p>`);
    }
  });
  document.querySelector('#product-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const message = form.querySelector('.admin-message');
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    message.textContent = '';
    const values = new FormData(form);
    const payload = {
      name: values.get('name'),
      category: values.get('category'),
      description: values.get('description'),
      image: values.get('image'),
      published: values.has('published'),
      genericName: values.get('genericName'),
      brand: values.get('brand'),
      manufacturer: values.get('manufacturer'),
      strength: values.get('strength'),
      packSize: values.get('packSize'),
      stockQuantity: Number(values.get('stockQuantity')),
      stockUnit: values.get('stockUnit'),
      prescriptionRequired: values.has('prescriptionRequired'),
      ptr: values.get('ptr') || null,
      ptc: values.get('ptc') || null
    };
    try {
      await api(form.dataset.id ? `/api/admin/products/${form.dataset.id}` : '/api/admin/products', {
        method: form.dataset.id ? 'PUT' : 'POST',
        body: JSON.stringify(payload)
      });
      await dashboardView(null, form.dataset.id ? 'Listing updated.' : 'Listing added.');
    } catch (error) {
      message.textContent = error.message;
      submit.disabled = false;
    }
  });
  document.querySelector('#cancel-edit')?.addEventListener('click', () => dashboardView());
  document.querySelectorAll('[data-edit]').forEach((button) => button.addEventListener('click', () => {
    const product = adminProducts.find((entry) => entry.id === button.dataset.edit);
    if (product) dashboardView(product);
  }));
  document.querySelectorAll('[data-delete]').forEach((button) => button.addEventListener('click', async () => {
    const product = adminProducts.find((entry) => entry.id === button.dataset.delete);
    if (!product || !window.confirm(`Remove "${product.name}" from the catalog?`)) return;
    try {
      await api(`/api/admin/products/${product.id}`, { method: 'DELETE' });
      await dashboardView(null, 'Listing removed.');
    } catch (error) {
      const status = document.querySelector('.admin-products-head');
      status.insertAdjacentHTML('afterend', `<p class="admin-message">${escapeHTML(error.message)}</p>`);
    }
  }));
}

async function setupAdminPage() {
  delete document.documentElement.dataset.page;
  document.title = 'Staff sign in — Wellnest';
  adminShell('<p class="admin-intro">Loading staff area…</p>');
  try {
    const session = await api('/api/admin/session');
    if (session.authenticated) await dashboardView();
    else loginView();
  } catch (error) {
    loginView(error.message);
  }
}

if (!pagesMode && location.pathname.startsWith('/admin')) {
  setupAdminPage();
} else {
  setupNavigation();
  if (pageName === 'pharmacy') setupPharmacyPage();
  else if (pageName === 'stock') setupStockPage();
  else setupHomePage();
}
