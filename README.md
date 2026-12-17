# Wellnest Medical Shop

A responsive catalog and store-information website for a neighborhood medical shop. The customer-facing site is catalog-only: it has no checkout, payments, prescription medicines, or medical advice. Staff can sign in to a private area to create, edit, publish, hide, and remove catalog listings.

## Run locally

Requires Node.js 22.5 or newer.

```sh
ADMIN_USERNAME=staff ADMIN_PASSWORD='choose-a-long-password' npm start
```

Open `http://127.0.0.1:3000`. Staff access is disabled unless both environment variables are set. The product catalog is stored in `data/products.sqlite`; remove that file only if you intend to reset the sample catalog.

Set `HOST=0.0.0.0` and `PORT` as needed behind a TLS-terminating reverse proxy for deployment. In production, the staff session cookie is marked `Secure`, so serve the site over HTTPS. Use a unique long admin password and keep environment secrets out of source control.

GSAP is installed from its pinned official npm release and served locally. It powers the landing-page entrance, section reveals, smooth anchor transitions, catalog-card motion, and product detail transitions. The experience honors `prefers-reduced-motion`; the site remains functional if animation scripts cannot load.

## GitHub Pages

The Actions workflow publishes only the static public storefront. GitHub Pages cannot run the Node/SQLite staff sign-in or catalog editor, so the public Pages build reads its catalog from `public/products.json`; edit that file and push to `main` to update the hosted listing. The server and private staff area remain available when running the full app on a Node.js host.

The workflow builds with the repository path as its base URL and deploys on pushes to `main`. Enable GitHub Actions as the repository's Pages source if GitHub does not enable it automatically.

## Verify

```sh
npm test
```

The integration test exercises the public catalog, staff authentication, product validation and management, publication visibility, and logout protection.
