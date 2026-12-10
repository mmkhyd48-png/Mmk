<p align="center">
  <img src="docs/assets/readme-hero.svg" alt="MMK Enterprises — Architectural Electricals & Lighting" width="100%" />
</p>

<p align="center">
  <a href="https://mmkenterprises.in"><img src="https://img.shields.io/badge/Live-mmkenterprises.in-0071e3?style=for-the-badge" alt="Live Site" /></a>
  <img src="https://img.shields.io/badge/Tests-36%20%2F%2036%20Passing-28c840?style=for-the-badge" alt="Tests Passing" />
  <img src="https://img.shields.io/badge/Stack-Vinext%20%C2%B7%20Netlify%20%C2%B7%20Turso-1d1d1f?style=for-the-badge" alt="Stack" />
  <img src="https://img.shields.io/badge/Security-Hardened%20RBAC-2997ff?style=for-the-badge" alt="Security" />
</p>

<p align="center">
  Flagship architectural electrical storefront, interactive 3D showroom &amp; switch-plate configurator, role-based store manager, and custom A4 Quotation Studio built for <strong>MMK Enterprises</strong>.
</p>

---

## Brand Identity & Design System

The visual identity pairs **Stage Black (`#000000`)**, **Studio Grey (`#f5f5f7`)**, and **Paper White (`#ffffff`)** surfaces with a single disciplined accent — **Precision Blue (`#0071e3` / `#2997ff`)**.

<table>
  <tr>
    <td width="110" align="center">
      <img src="public/favicon.svg" alt="MMK Vector Monogram" width="72" />
    </td>
    <td>
      <strong>Bespoke MK + Upward Bolt Monogram</strong><br />
      Translated from the founder's geometric <code>MK</code> sketch into a vector mark used across the browser favicon, storefront header &amp; footer (<code>app/store.html</code>), admin workspace (<code>app/admin/admin.html</code>), login screen (<code>app/admin/auth.html</code>), and A4 quotation headers.
    </td>
  </tr>
</table>

---

## Key Capabilities

### 1. Living Showroom & 3D Product Experience
<table>
  <tr>
    <td align="center" width="50%">
      <img src="public/fan-poster.svg" alt="3D Ceiling Fan Illustration" width="240" /><br />
      <sub><strong>Interactive 3D Showroom</strong> (<code>public/scene.js</code>)<br />Three.js WebGL with Canvas 2D software fallback &amp; reduced-motion support.</sub>
    </td>
    <td align="center" width="50%">
      <img src="public/table-poster.svg" alt="3D Table Fan Illustration" width="240" /><br />
      <sub><strong>G-Magic Switch &amp; Plate Studio</strong> (<code>public/switch-builder.js</code>)<br />5 switch models × 2 finishes × 16 G1/G3 plate finishes with live pairing.</sub>
    </td>
  </tr>
</table>

- **560 Source SKUs → 392 Searchable Model Groups** (`catalogue.json`), paginated in groups of 24 with category, collection, and exact SKU filtering.
- **Quick Quote Builder (`public/store.js`):** Customers can assemble a product enquiry list directly from the storefront, including `pricePending` models, without enabling live online checkout (`STORE_LIVE_ENABLED=false`).
- **7 Supplier PDF Catalogues** (118 pages) served cleanly via `/catalogues/:key`.

---

### 2. Industry-Grade Custom Quote Maker (`/admin#quotes`)

<p align="center">
  <img src="docs/assets/quote-maker-preview.svg" alt="Custom Quote Maker to Branded A4 Proposal Workflow" width="100%" />
</p>

Built for rapid showroom estimating without being locked to public storefront prices:
- **Hybrid Line Items:** Search all 392 catalogue models or add custom non-catalogue items (`Nos`, `Box`, `Coil`, `Set`, `Meter`) grouped by **Room / Section**.
- **Flexible Pricing Controls:** Reference MRP column with 1-click **`-10%`**, **`-15%`**, and **`-20%`** quick-discount buttons, custom net rates, optional *Show MRP savings* toggle, GST-inclusive or added GST (`%`), and delivery/freight charges.
- **Server-Side Integrity & Revisions:** Integer-paise totals verified in `lib/store-api.ts`, optimistic `revision` concurrency checks (`409` on stale edits), and 1-click **`-v2` / `-v3`** revision cloning persisted in Turso (`quotations` table).
- **Instant Client Sharing:** 1-click **Copy WhatsApp** summary + dedicated `@media print` **A4 Proposal Sheet** (`ESTIMATED QUOTATION — NOT A TAX INVOICE`).

---

## System Architecture & Database Schema

```mermaid
flowchart LR
  Browser["Storefront & Admin UI\n(store.js / manager.js)"] -->|HTTPS + CSRF| Netlify["Netlify Edge & Functions\n(lib/store-api.ts)"]
  Netlify -->|Drizzle ORM| Turso[("Turso LibSQL\n(ap-south-1)")]
  Netlify -->|Media & PDFs| Blobs[("Netlify Blobs")]
  Netlify -.->|"Optional when live"| Razorpay["Razorpay Checkout\n& Signed Webhooks"]
```

```mermaid
erDiagram
  admin_users ||--o{ admin_sessions : "authenticates"
  admin_users ||--o{ admin_audit : "logs actions"
  orders ||--|{ order_items : "contains"
  quotations {
    text id PK
    text quote_number UK
    int version
    text revision
    text status
    text customer_name
    text project_name
    int total_paise
  }
  products {
    int id PK
    text slug UK
    text name
    int price_paise
    int stock
    int approved_for_sale
  }
```

---

## Security Architecture

<p align="center">
  <img src="docs/assets/security-shield.svg" alt="Defense-in-Depth Security Pipeline" width="100%" />
</p>

See [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md) for the full pre-release audit:
- **Trusted Edge Rate-Limiting:** Uses Netlify's `x-nf-client-connection-ip` header to prevent `X-Forwarded-For` spoofing.
- **Prototype-Pollution Guard:** Strips `__proto__`, `constructor`, and `prototype` keys from incoming JSON payloads (`lib/security.ts`).
- **Session & Framing Hardening:** `__Host-mmk_admin` cookies (`HttpOnly`, `Secure`, `SameSite`), `X-MMK-CSRF` + same-origin checks, `frame-ancestors 'none'` CSP, and 600,000-iteration PBKDF2-SHA256 password hashing.
- **Encrypted PII & Server Totals:** Customer delivery details encrypted at rest via AES-GCM; cart/order/quote totals are always recalculated server-side in integer paise.

---

## Project Structure

```text
mmk-web/
├── app/
│   ├── store.html              # Storefront HTML shell
│   └── admin/
│       ├── admin.html          # Store Manager & Custom Quote Maker UI
│       └── auth.html           # Admin login & activation shell
├── db/
│   └── schema.ts               # Drizzle SQLite/LibSQL schema
├── drizzle/
│   └── 0000..0006_*.sql        # Ordered database migrations (incl. 0006_quotations.sql)
├── lib/
│   ├── store-api.ts            # Main API router, RBAC, quotes, checkout & webhooks
│   ├── admin-auth.mjs          # PBKDF2-SHA256 auth, sessions & role capabilities
│   └── security.ts             # Prototype-pollution sanitizer, AES-GCM & headers
├── public/
│   ├── favicon.svg             # Bespoke MK + bolt vector logo
│   ├── atelier.css             # Apple/Samsung-inspired storefront theme
│   ├── manager.js / .css       # Admin workspace, Quote Maker & A4 @media print
│   └── store.js / scene.js     # Storefront, Quick Quote Builder & 3D showroom
├── scripts/
│   ├── build-netlify.mjs       # Bundles Netlify Function (server.mjs)
│   └── apply-turso-migrations.mjs
└── tests/
    └── *.test.mjs              # 36 automated unit & integration tests
```

---

## Local Development, Testing & Deployment

```powershell
# 1. Install dependencies
corepack pnpm install

# 2. Typecheck & build Netlify function + Vinext app
npx tsc --noEmit
node scripts/build-netlify.mjs
corepack pnpm build

# 3. Run full test suite (36 / 36 tests)
node --test tests/*.test.mjs

# 4. Apply Drizzle migrations to Turso (requires TURSO_DATABASE_URL & TURSO_AUTH_TOKEN)
node scripts/apply-turso-migrations.mjs
```

## Android and iOS app

The Capacitor app lives in [mobile](mobile/README.md). It packages the showroom, switch studio, bag and Store Manager from this repository. It connects to the existing Netlify backend. The website and app share the live catalogue, but device guest bags and order histories follow their individual sessions.

From the repository root, build Android first:

```sh
pnpm install --frozen-lockfile
cd mobile
ONNXRUNTIME_NODE_INSTALL_CUDA=skip npm ci
npm run android:debug
```

The debug APK is written to `mobile/android/app/build/outputs/apk/debug/app-debug.apk`. Android requires JDK 21 and Android SDK 36. The [mobile build guide](mobile/README.md) covers testing, the signed Android App Bundle and the macOS Xcode archive and IPA export.
