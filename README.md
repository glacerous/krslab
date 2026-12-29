# KRSlab

[![CI](https://github.com/glacerous/krslab/actions/workflows/ci.yml/badge.svg)](https://github.com/glacerous/krslab/actions/workflows/ci.yml)
[![Live App](https://img.shields.io/badge/app-krslab.web.id-141413)](https://krslab.web.id)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](./LICENSE)

Open-source university course (KRS) schedule planner built and tested for **BIMA (UPNVY)**, with experimental support for other Indonesian campus portals. Paste a course table from your portal, inspect clashes on a weekly grid, generate conflict-free schedules with custom rules, and share plans via a short link.

![KRSlab preview](./apps/web/public/share-og.png)

## How it works

1. **Local-first workspace:** Course sources, plans, locked sections, and solver rules live in browser `localStorage` via Zustand (`apps/web/src/lib/store.ts`). No account is required.
2. **Client-side parser & solver (`@krs/engine`):** Table parsing, clash detection, and schedule generation run directly in the browser (`packages/engine/src`).
3. **Encrypted link sharing (`/v/[id]` & `/view`):** Clicking **Bagikan -> Salin Link Jadwal** (*Share -> Copy Schedule Link*) compresses the plan with `deflate-raw`, encrypts it in the browser with `AES-256-GCM`, and uploads only the ciphertext (`v: 2`) to Upstash Redis (`POST /api/share`). The decryption key stays solely in the `#k=...` URL fragment (never sent to the server), and shared records auto-expire after **180 days**. Existing legacy unencrypted `/v/[id]` links remain readable for backward compatibility. If Redis or Web Crypto is not available, sharing falls back to a self-contained `/view#s=...` URL.

## Design choices & current limits

- **No account required:** Course data stays in browser `localStorage` so students can plan immediately without signing up. Moving between devices uses share links.
- **Hardened encrypted share API:** `POST /api/share` accepts only canonical `v: 2` `AES-256-GCM` ciphertext envelopes (rejects plaintext payloads and extra keys), caps UTF-8 body size at 256 KB, rate-limits by hashed IP (20 req/min via Redis), expires links after 180 days, and caps decompression at 2 MB on decode.
- **Paste-only (no live portal sync):** Always make sure the schedule on your campus portal (BIMA / SIMASTER / SIAKAD) is the latest version before copying — KRSlab only reads what you paste.
- **Known parser limits:** Campus portals change HTML table layouts often. Heavily merged cells or unusual multi-row schedules may need manual edits or a parser fix (report samples via GitHub Issues).

## Supported inputs

- **Tested:** **BIMA (UPNVY)**, spreadsheets / delimited text (**Excel**, **CSV**, **TSV**), and the manual course & class builder
- **Experimental:** **SIAKAD**, **SiakadCloud**, **SIMASTER**, **SIAK-NG**, **SIX**, and **SIAM** (if your table fails to parse, report a sanitized sample via GitHub Issues)

## Local development

Requirements: Node.js 20+ and `pnpm`.

```bash
pnpm install
pnpm --filter @krs/engine build
pnpm --filter web dev
```

Open `http://localhost:3000`.

### Optional: short share links (`/v/[id]`)

Copy `apps/web/.env.example` to `apps/web/.env.local` and add your Upstash Redis REST credentials if you want to test `/api/share` and `/v/[id]` locally:

```env
UPSTASH_REDIS_REST_URL=
UPSTASH_REDIS_REST_TOKEN=
```

Without these variables, sharing automatically falls back to `/view#s=...`.

## Scripts

```bash
pnpm -r exec tsc --noEmit     # Typecheck all workspaces
pnpm test                      # Run engine unit tests and share security checks
pnpm --filter web lint         # Lint Next.js app
pnpm --filter web build        # Production build + changelog media check
```

## Project structure

```text
apps/
  web/
    src/app/          # Studio (/), share viewer (/view, /v/[id]), /api/share, /changelog
    src/components/   # ScheduleGrid, CoursePanel, DataModal, RulesModal, CustomCourseModal
    src/lib/          # Zustand store, share encoding, Upstash Redis client, PNG/ICS export, i18n
packages/
  engine/
    src/              # Portal table parser, time/day conflict checker, constraint solver
tools/                # Asset and media utilities
```

## Contributing & contact

Contributions, parser fixes for campus portals, and bug reports are welcome. See [`CONTRIBUTING.md`](./CONTRIBUTING.md) before opening a PR.

- **Bug reports & questions:** [@thefuturehold on X (Twitter)](https://x.com/thefuturehold) or [GitHub Issues](https://github.com/glacerous/krslab/issues)
- **License:** [MIT](./LICENSE)
