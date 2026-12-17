const productGrid = document.querySelector('#product-grid');
const dialog = document.querySelector('#product-dialog');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const pagesMode = document.documentElement.dataset.mode === 'pages';
const pageColors = ['#dce5d2', '#e9d9c9', '#ddd6e6', '#e9e1c9', '#d4e1df', '#ead4cf'];
const categorySymbols = {
  'Vitamins & supplements': '✳',
  'Health devices': '⌁',
  'Personal care': '◌',
  'First aid': '+',
  'Family care': '⌂'
};
let products = [];
let selectedCategory = 'All';
let searchQuery = '';

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function animatePage() {
  if (!window.gsap || reducedMotion) return;
  const { gsap } = window;
  if (window.ScrollToPlugin) gsap.registerPlugin(window.ScrollToPlugin);
  gsap.from('.hero-copy > *', { y: 22, opacity: 0, duration: .8, stagger: .09, ease: 'power3.out', clearProps: 'all' });
  gsap.from('.hero-art > *', { scale: .92, opacity: 0, duration: 1, stagger: .035, ease: 'power2.out', clearProps: 'all' });
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      gsap.fromTo(entry.target, { y: 24, opacity: 0 }, {
        y: 0, opacity: 1, duration: .8, ease: 'power2.out', clearProps: 'all'
      });
      observer.unobserve(entry.target);
    }
  }, { threshold: .12 });
  document.querySelectorAll('.section-heading, .approach-copy, .visit-copy, .visit-art, .trust-strip > div').forEach((element) => observer.observe(element));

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
  return () => observer.disconnect();
}

function productMarkup(product, index) {
  const color = index % pageColors.length;
  const symbol = categorySymbols[product.category] ?? '✳';
  const artwork = product.image
    ? `<img class="product-photo" src="${escapeHTML(product.image)}" alt="" loading="lazy">`
    : `<span class="product-shape"><span class="product-symbol">${symbol}</span></span>`;
  return `<article class="product-card" data-product-id="${escapeHTML(product.id)}">
    <div class="product-image tone-${color}" tabindex="0" aria-label="View ${escapeHTML(product.name)} details">
      <span class="product-index">W — ${String(index + 1).padStart(2, '0')}</span>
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
      window.gsap.fromTo(card, { y: 16, opacity: 0 }, {
        y: 0, opacity: 1, duration: .45, delay: index * .045, ease: 'power2.out', clearProps: 'all'
      });
      card.addEventListener('pointerenter', () => window.gsap.to(card, { y: -4, duration: .2, ease: 'power2.out' }));
      card.addEventListener('pointerleave', () => window.gsap.to(card, { y: 0, duration: .25, ease: 'power2.out' }));
    }
  });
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
    ({ products } = await response.json());
    renderCategories();
    renderProducts();
  } catch (error) {
    productGrid.innerHTML = `<p class="empty-message">${escapeHTML(error.message)}</p>`;
  }
}

function setupPublicPage() {
  document.querySelector('#current-year').textContent = new Date().getFullYear();
  if (pagesMode) document.querySelector('.footer-bottom a[href="/admin"]')?.remove();
  const menuToggle = document.querySelector('.menu-toggle');
  const nav = document.querySelector('#primary-nav');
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

const adminCategories = ['Vitamins & supplements', 'Health devices', 'Personal care', 'First aid', 'Family care'];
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
  const current = product ?? { id: '', name: '', category: adminCategories[0], description: '', image: '', published: true, nonPrescription: false };
  return `<section class="admin-form-card">
    <p class="admin-kicker">${product ? 'Update listing' : 'A new everyday essential'}</p>
    <form class="admin-form" id="product-form" data-id="${escapeHTML(current.id)}">
      <div class="form-field"><label for="product-name">Product name</label><input id="product-name" name="name" required maxlength="100" value="${escapeHTML(current.name)}"></div>
      <div class="form-field"><label for="product-category">Category</label><select id="product-category" name="category">${adminCategories.map((category) => `<option${category === current.category ? ' selected' : ''}>${escapeHTML(category)}</option>`).join('')}</select></div>
      <div class="form-field full"><label for="product-description">Description</label><textarea id="product-description" name="description" required maxlength="500">${escapeHTML(current.description)}</textarea></div>
      <div class="form-field full"><label for="product-image">Product image URL (optional, HTTPS)</label><input id="product-image" name="image" type="url" maxlength="500" value="${escapeHTML(current.image)}" placeholder="https://..."></div>
      <div class="form-actions">
        <label class="publish-check"><input name="nonPrescription" type="checkbox" required${current.nonPrescription ? ' checked' : ''}> I confirm this is non-prescription</label>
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
    <div><h3>${escapeHTML(product.name)}</h3><p>${escapeHTML(product.category)}</p></div>
    <span class="admin-product-status${product.published ? '' : ' draft'}">${product.published ? 'Published' : 'Hidden'}</span>
    <div class="admin-row-actions"><button type="button" data-edit="${escapeHTML(product.id)}">Edit</button><button type="button" data-delete="${escapeHTML(product.id)}" aria-label="Delete ${escapeHTML(product.name)}">Delete</button></div>
  </article>`).join('')}</div>`;
}

async function dashboardView(editingProduct = null, notice = '') {
  try {
    ({ products: adminProducts } = await api('/api/admin/products'));
  } catch (error) {
    return loginView(error.message);
  }
  adminShell(`<div class="admin-toolbar"><button class="admin-logout" id="logout" type="button">Sign out ↗</button></div>
    <p class="admin-kicker">Wellnest · Staff area</p>
    <h1 class="admin-title">The everyday edit.</h1>
    <p class="admin-intro">Manage the items visitors see in the public collection. There are no orders or payments in this catalog.</p>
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
      nonPrescription: values.has('nonPrescription')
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

if (!pagesMode && location.pathname.startsWith('/admin')) setupAdminPage();
else setupPublicPage();
