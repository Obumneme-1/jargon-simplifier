# Resume summary - Jargon Simplifier repair

## Goal
Keep the Chrome extension in `C:\Users\user\Documents\simplify` working reliably: responsive single-request explanation proxy calls, background-owned storage, no API key required from end users, broad jargon underlining without repeated-word spam, reliable Clear Highlights, and all tests passing.

## Current state (verified)
- **Git**: clean working tree on `master`; latest commit pushes proxy-based architecture to GitHub.
- **Tests**: `npm test` -> **47/47 pass** (extension unit tests) and proxy tests -> **11/11 pass**.
- **Live NVIDIA verification** (previous config, before proxy): exact built background + content script on 3 full 16k pages with thorough prompt: **5.9-11.2s**, 99-136 terms, **138-176 actual underlines** each.
- **Proxy**: Deployed at `https://jargon-simplifier-proxy.clintonmadu800.workers.dev` (Cloudflare Workers). Endpoints:
  - `POST /scan` - scan page text for jargon terms
  - `POST /explain` - get plain-language explanation for a term
  - `POST /test` - test connection to the AI service
  - `GET /health` - health check
  - Rate limited: 30 requests/minute per IP
  - NVIDIA API key stored as Cloudflare secret, never in extension code
- **E2E**: updated for proxy URL, but Playwright could not load the unpacked extension in this sandbox; run locally with `npm run test:e2e`.
- **Model**: `nvidia/nemotron-3.5-super-vl-120b-a12b` (via proxy), `temperature: 0.3`, `stream: false`, `response_format: { type: 'json_object' }`.
- **Timeout**: 25000ms per proxy request, no retry/chunking/cancel machinery.
- **Scan window**: 16,000 characters; page-text collection prefers main/article content and skips nav/header/footer/aside/buttons/hidden chrome.
- **Prompt**: thorough 120-term prompt, ignores docs/documentation/guide/tutorial.
- **Content script**: underlines each unique term at most twice (max 150 terms).
- **No API key required from end users**: Settings page no longer asks for an API key. The proxy handles all NVIDIA communication server-side.
- **Settings**: explanation level only; test connection button verifies proxy connectivity.
- **Clear highlights**: tries `CLEAR_UNDERLINES`, injects `content/content.js` and retries if the tab has no live receiver.

## Key files
- `extension/src/background/background.js` - single fetch to proxy per scan/explanation, 25s timeout, token-capped scan + partial term recovery
- `extension/src/content/content.js` - highlighting (up to 150 terms, max 2 occurrences each) + explanation panel
- `extension/src/settings/settings.js` / `settings.html` - explanation level only, no API key field
- `extension/src/popup/popup.js`
- `extension/extension/` - committed generated loadable artifact (unpacked extension root)
- `proxy/src/worker.js` - Cloudflare Worker proxy, rate limited, forwards to NVIDIA
- `proxy/tests/worker.test.mjs` - 11 proxy unit tests
- `extension/tests/content.test.cjs` - 17 content tests
- `extension/tests/background.test.cjs` - background proxy/request/timeout/schema/storage tests
- `extension/tests/static.test.cjs` - artifact validation tests
- `extension/tests/e2e/` - Playwright e2e tests (mock proxy)
- `extension/package.json` - `test` and `test:e2e` scripts

## How to run
```powershell
cd C:\Users\user\Documents\simplify\extension
npm test          # build + 47 tests
cd C:\Users\user\Documents\simplify\proxy
npm test          # 11 proxy tests
```

Manual check: reload unpacked `C:\Users\user\Documents\simplify\extension\extension` at `chrome://extensions`, refresh the article tab, open Settings to confirm no API key field, then scan and click an underlined term.

## Decisions
- Provider: NVIDIA via Cloudflare Workers proxy (`https://jargon-simplifier-proxy.clintonmadu800.workers.dev`)
- Model: `nvidia/nemotron-3.5-super-vl-120b-a12b` via proxy
- Scan output: `max_tokens: 768`, 16k-char scan window, thorough prompt capped at 120 terms, plus partial JSON string recovery on `finish_reason: "length"`; content script underlines up to 150 terms with at most 2 occurrences per term.
- Timeout: 25 seconds, single attempt, no retry.
- Storage: background owns all `chrome.storage.local`; content script uses messages only.
- API key: never stored in extension, never exposed to users. Stored as Cloudflare Workers secret.
- End users: zero setup — install extension, scan page, get explanations.
