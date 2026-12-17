# Wellnest Pharmacy Information Demo

A responsive multi-page demo for pitching pharmacy websites in Uttar Pradesh. It shows pharmacy licence and premises details, registered pharmacist information and photo, a weekly medicine stock register, a counter QR code, and a hospital-pharmacy PTR/PTC preview. Sample values are fictional placeholders and must be replaced with verified client data before launch. The site does not accept orders or payments and does not provide medical advice.

## Run locally

Requires Node.js 22.5 or newer.

```sh
ADMIN_USERNAME=staff ADMIN_PASSWORD='choose-a-long-password' npm start
```

Open `http://127.0.0.1:3000`. Staff access is disabled unless both environment variables are set. The pharmacy profile and seeded inventory are in `public/pharmacy.json` and `public/products.json`; the Node app persists staff edits and weekly-review dates in `data/products.sqlite`.

Set `HOST=0.0.0.0` and `PORT` as needed behind a TLS-terminating reverse proxy for deployment. In production, the staff session cookie is marked `Secure`, so serve the site over HTTPS. Use a unique long admin password and keep environment secrets out of source control.

GSAP is installed from its pinned official npm release and served locally. It powers page entrances, section reveals, anchor transitions and stock interactions. The experience honors `prefers-reduced-motion`.

## GitHub Pages

The Actions workflow publishes only the static public pages. GitHub Pages cannot run the Node/SQLite staff sign-in or inventory editor, so update `public/pharmacy.json` and `public/products.json`, then push to `main`. The build generates the QR code for the published site URL. The Node app and private staff area require a Node.js host.

The workflow builds with the repository path as its base URL and deploys on pushes to `main`. Enable GitHub Actions as the repository's Pages source in repository Settings → Pages.

## Information model

The demo is based on the details in the user's brief and the UP Government Information Department's FSDA press notes. The reported directions include licence and premises details, appointed pharmacist name/registration/photo, and weekly stock updates. PTR/PTC is presented as a conditional hospital/in-patient pharmacy disclosure; confirm applicability for the client's premises and review the current FSDA orders before launch. This demo is not an official FSDA service or a legal compliance certification.

- [UP Government press note, 6 October 2026](https://information.up.gov.in/admin/UploadDocument/OtherPress/compressed_f3d52fa4-da44-44ed-a1ad-1d9c3cb8b0a9.pdf)
- [UP Government press note, 24 November 2026](https://information.up.gov.in/admin/UploadDocument/OtherPress/compressed_3c9436ef-2fba-4503-9d72-81340ec9eba5.pdf)

## Verify

```sh
npm test
```

The integration test exercises the public pages, staff authentication, inventory management, prescription-required labels, price fields and weekly review workflow.
