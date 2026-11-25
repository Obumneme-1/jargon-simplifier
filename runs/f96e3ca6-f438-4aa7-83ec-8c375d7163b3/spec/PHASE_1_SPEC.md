# PHASE 1 SPEC

## Goal

Produce a loadable Chrome MV3 Jargon Simplifier at `extension/extension/` with an exact manifest boundary, NVIDIA traffic confined to the background service worker, predictable runtime-message envelopes, classic content scripts, browser-local persistence, the required three-color interface, and the complete retained scan/explain/save/know flow.

## Scope

Phase 1 covers the complete baby PRD rebuild. It includes:

- The exact manifest permissions and host permissions.
- The classic content-script highlighting and explanation flow.
- The background-only NVIDIA chat-completions boundary.
- The exact runtime-message response contract.
- Settings, API-key storage, known terms, and glossary records in `chrome.storage.local`.
- Popup, settings, glossary, and welcome views with external JavaScript.
- Static, mocked-unit, and real-Chrome mocked end-to-end verification.

The authoritative original request is reproduced verbatim and remains controlling:

> Rebuild Chrome MV3 extension at extension/extension/ with: manifest permissions [storage,activeTab,scripting], host_permissions [nvidia api, <all_urls>]; all fetch in background.js only; message listener returns true, always sendResponse; standardized {ok:true,data} / {ok:false,error}; NVIDIA API with nemotron-3-ultra, temp 0.3; minimalist design #F8FAFC/#1E293B/#0F766E; no inline scripts, no ES modules in content scripts

## Part A (first agent)

### Files

Create or replace:

- `extension/package.json`
- `extension/package-lock.json`
- `extension/build.js`
- `extension/manifest.json`
- `extension/src/background/background.js`
- `extension/src/content/content.js`
- `extension/src/content/content.css`
- `extension/src/popup/popup.html`
- `extension/src/popup/popup.js`
- `extension/src/popup/popup.css`
- `extension/src/settings/settings.html`
- `extension/src/settings/settings.js`
- `extension/src/settings/settings.css`
- `extension/src/glossary/glossary.html`
- `extension/src/glossary/glossary.js`
- `extension/src/glossary/glossary.css`
- `extension/src/welcome/welcome.html`
- `extension/src/welcome/welcome.js`
- `extension/src/welcome/welcome.css`
- `extension/tests/static.test.cjs`
- `extension/tests/background.test.cjs`
- `extension/tests/helpers/chrome-mock.cjs`
- `extension/tests/helpers/fetch-mock.cjs`
- `extension/tests/helpers/load-background.cjs`

Delete or remove from the production source tree:

- `extension/src/shared/ai-client.js`
- `extension/src/shared/storage.js`
- `extension/src/shared/jargon-detector.js`
- `extension/src/shared/explanation-box.js`
- `extension/src/content/content-bundled.js`
- `extension/src/tests/extension.test.js`
- `extension/src/tests/mocks.js`
- `extension/src/popup/welcome.html`
- `extension/src/popup/welcome.js`

Regenerate and commit the corresponding production files under `extension/extension/`.

### Interfaces and behaviour

#### Manifest

`extension/manifest.json` must contain:

- `manifest_version: 3`
- `permissions: ["storage", "activeTab", "scripting"]` in that exact order.
- `host_permissions: ["https://integrate.api.nvidia.com/*", "<all_urls>"]` in that exact order.
- No `optional_host_permissions` and no additional permission.
- A classic background service worker at `background/background.js`.
- An action popup at `popup/popup.html`.
- An options page at `settings/settings.html`.
- A classic content-script entry for `content/content.js`, matching `<all_urls>`, at `document_idle`, with `all_frames: false`.
- Content CSS at `content/content.css`.
- An extension-page CSP limited to self-hosted scripts and objects, with extension-page connections limited to self and the NVIDIA origin.

#### Background service worker

`extension/src/background/background.js` is a self-contained classic script defining these constants:

```text
NVIDIA_CHAT_COMPLETIONS_URL = https://integrate.api.nvidia.com/v1/chat/completions
NVIDIA_MODEL = nemotron-3-ultra
NVIDIA_TEMPERATURE = 0.3
REQUEST_TIMEOUT_MS = 30000
MAX_SCAN_TEXT_LENGTH = 12000
MAX_CONTEXT_LENGTH = 400
```

Storage keys are exactly:

```text
jargon_simplifier_settings
jargon_simplifier_api_key
jargon_simplifier_glossary
jargon_simplifier_known_words
```

Stored values are:

- Settings: `{level: "simple"}` where level is `very simple`, `simple`, or `normal`.
- API key: an empty string by default; otherwise the trimmed user-supplied string.
- Glossary: an array of `{word, explanation, comparison, level, timestamp}`.
- Known terms: an array of unique lowercase trimmed terms.

On install, initialize only missing keys. On update or service-worker restart, do not overwrite existing values.

The background listener must use this lifecycle:

1. Synchronously return `true`.
2. Validate that the message is an object with a string `type`.
3. Dispatch asynchronously without calling `sendResponse` from individual handlers.
4. On fulfillment, call `sendResponse({ok: true, data})` once.
5. On validation, unknown type, or any exception, call `sendResponse({ok: false, error})` once.
6. Never call `sendResponse` from both a handler and an outer catch.

Supported background messages:

| Type | Payload | Successful `data` |
|---|---|---|
| `GET_SETTINGS` | none | `{level, apiKey, hasApiKey}` |
| `SAVE_SETTINGS` | `{level, apiKey}` | `{level, hasApiKey}` |
| `SCAN_PAGE` | `{tabId}` | `{count, terms}` |
| `GET_EXPLANATION` | `{word, context}` | `{word, explanation, comparison, level}` |
| `SAVE_GLOSSARY` | `{word, explanation, comparison, level}` | The saved glossary record |
| `MARK_KNOWN` | `{word}` | `{word}` with the normalized term |
| `GET_GLOSSARY` | none | Glossary-record array |
| `GET_KNOWN_WORDS` | none | Normalized-term array |
| `TEST_AI_CONNECTION` | none | `{valid: true}` |

Validation rules:

- `SAVE_SETTINGS.level` must be one of the three supported levels.
- `SAVE_SETTINGS.apiKey` must be a string; an empty string deliberately clears the key.
- `SCAN_PAGE.tabId` must be a valid tab identifier.
- `GET_EXPLANATION.word` must be a non-empty trimmed string; context is optional but, when present, must be a string.
- `SAVE_GLOSSARY` requires non-empty `word`, `explanation`, and `comparison`, plus a valid level.
- `MARK_KNOWN.word` must be a non-empty trimmed string.
- An unknown type returns `{ok: false, error: "Unknown message type."}`.
- An invalid request returns `{ok: false, error: "Invalid request."}`.

#### NVIDIA request behavior

Every production `fetch` call is in `extension/src/background/background.js` and appears only in `extension/extension/background/background.js`.

Requests use:

- `POST`
- URL `https://integrate.api.nvidia.com/v1/chat/completions`
- `Content-Type: application/json`
- `Authorization: Bearer <API key>`
- JSON body containing exactly the required model and temperature plus messages:

```json
{
  "model": "nemotron-3-ultra",
  "messages": [
    {"role": "system", "content": "..."},
    {"role": "user", "content": "..."}
  ],
  "temperature": 0.3
}
```

The scan prompt asks for a JSON array of technical terms. The explanation prompt asks for a JSON object containing non-empty `explanation` and `comparison` strings. The implementation must tolerate one surrounding Markdown JSON fence but otherwise reject malformed output.

Response handling:

- Read `data.choices[0].message.content`.
- For scans, parse it as an array of strings, normalize and deduplicate terms, and reject non-string entries.
- For explanations, parse it as an object with non-empty string `explanation` and `comparison`.
- Use `AbortController` for the 30-second timeout and clear the timer in `finally`.
- HTTP non-2xx, network rejection, timeout, invalid JSON, missing choices/content, or invalid schema must produce a failed envelope.
- Stable errors include `NVIDIA request timed out.`, `NVIDIA request failed with HTTP <status>.`, and `NVIDIA returned an invalid response.`.
- Never include the API key, authorization header, or request body in an error or log.

#### Scan flow

`SCAN_PAGE` must:

1. Reject a missing API key with a failed envelope.
2. Inject or ensure the classic content script exists in the target tab using `chrome.scripting.executeScript`; the content script must be idempotent if executed twice.
3. Collect visible text with a `TreeWalker`, excluding empty nodes and text under hidden elements or `script`, `style`, `noscript`, `textarea`, `input`, `select`, and `option` elements.
4. Truncate collected text to 12,000 characters.
5. Request jargon terms from NVIDIA.
6. Read known terms from `chrome.storage.local` and filter matching terms case-insensitively.
7. Send `UNDERLINE_JARGON` to the tab and await its response.
8. Return the actual number of terms underlined, not merely the number returned by the model.

If content-script messaging fails, return a failed envelope rather than reporting a successful scan.

#### Content script

`extension/src/content/content.js` is a self-contained classic script with no module syntax.

- It underlines case-insensitive whole-word matches in visible text using a dedicated class and data attribute.
- It preserves original text when removing an underline.
- It listens for `chrome.storage.onChanged` and removes newly known terms.
- It never calls `fetch` and never calls `chrome.storage` directly.
- It requests all state changes and AI work from the background.

Supported content messages:

| Type | Payload | Successful `data` |
|---|---|---|
| `UNDERLINE_JARGON` | `{terms: string[]}` | `{count}` |
| `CLEAR_UNDERLINES` | none | `{cleared: true}` |
| `GET_HIGHLIGHT_STATE` | none | `{hasHighlights, count}` |

The content listener follows the same central dispatcher rules as the background: it always returns `true`, always responds exactly once, uses the exact success/failure envelopes, and treats invalid payloads and unknown types as failures.

Clicking an underlined term must:

1. Open an explanation panel adjacent to the term.
2. Show a loading state.
3. Send `GET_EXPLANATION` with the term and surrounding context.
4. Render plain-language text under “Explanation” and analogy text under “Real-life comparison”.
5. Provide “Save to glossary” and “I know this” buttons.
6. Use `textContent` for model-derived text.
7. Display a failed envelope’s error in the panel without leaving the request pending.
8. Save through `SAVE_GLOSSARY` only after a successful explanation.
9. Mark known through `MARK_KNOWN`; on success, remove every underline for that term immediately.

#### Extension views

- **Popup:** displays setup/readiness state, glossary/known counts, a Scan action, and a Clear Highlights action. It sends `SCAN_PAGE` with the active tab ID and handles the returned envelope.
- **Settings:** accepts the API key and explanation level, shows the fixed NVIDIA provider/model, saves through `SAVE_SETTINGS`, and optionally invokes `TEST_AI_CONNECTION`. It must not offer an alternative provider, endpoint, or model.
- **Glossary:** displays saved terms, plain-language explanations, comparisons, levels, and known terms, loading them through background messages.
- **Welcome:** introduces setup and links to Settings without network access.
- Every HTML file uses external JavaScript and has no inline script or event-handler attribute.
- Every page stylesheet contains `#F8FAFC`, `#1E293B`, and `#0F766E` and applies them visibly.

#### Build

`extension/build.js` must:

- Remove the old `extension/extension/` directory before copying.
- Copy only the explicit production allowlist.
- Keep canonical sources under `extension/src/` and the loadable output under `extension/extension/`.
- Refuse to finish if manifest permissions/host permissions differ from the exact arrays, a non-background production file contains `fetch(`, an extension HTML file has inline JavaScript, or a shipped content script contains module syntax.
- Never copy tests, fixtures, old shared modules, or a test runner into the artifact.

`extension/package.json` must expose:

```text
npm run build
npm test
```

`npm test` builds first and then runs the static and mocked background tests.

### Tests

`extension/tests/static.test.cjs` must assert:

1. The artifact manifest has `manifest_version` 3 and the exact permission arrays.
2. The service-worker and declared content-script files exist.
3. The artifact contains the expected allowlisted files and no stale shared/test files.
4. Every production `fetch(` occurrence is in `background/background.js`.
5. No production JavaScript outside the background uses `XMLHttpRequest`, `sendBeacon`, or a WebSocket for network work.
6. No extension HTML has a script without `src`, a non-empty inline script body, or an `on*` handler attribute.
7. Every manifest-declared content script has no `import`, `export`, or dynamic `import` syntax and is not registered as a module.
8. Each required stylesheet contains all three exact color values.
9. Production defaults contain no embedded API credential.

`extension/tests/background.test.cjs` must use the mocked Chrome and fetch helpers and assert:

1. Every supported background message returns `true` from the listener.
2. Every supported message responds exactly once.
3. Every success response deep-equals `{ok: true, data}` and has exactly those two top-level keys.
4. Every failure response deep-equals `{ok: false, error}` and has exactly those two top-level keys.
5. `null`, missing type, invalid payloads, unknown type, and a forced handler exception each respond once with a failure.
6. The mocked NVIDIA body has `model === "nemotron-3-ultra"` and `temperature === 0.3`, the exact endpoint, and bearer authorization.
7. HTTP failure, rejected fetch, timeout, malformed JSON, missing choices, and invalid scan/explanation schemas each resolve one failed response.
8. The response helper’s “channel unresolved” sentinel never fires.
9. Only `chrome.storage.local` is accessed; any attempt to access `chrome.storage.sync` fails the test.
10. A scan filters known terms before sending `UNDERLINE_JARGON` and returns the content script’s count.
11. Glossary saves upsert case-insensitively and known terms normalize to unique lowercase values.
12. A missing API key fails before any fetch call.

### Commit gate

The first agent must finish with at least one real commit containing the manifest, core implementation, generated artifact, and Part A tests. A scaffold-only or empty commit does not satisfy this part.

## Part B (second agent)

### Files

Create or replace:

- `extension/tests/e2e/extension.e2e.cjs`
- `extension/tests/e2e/mock-nvidia.cjs`
- `extension/tests/e2e/fixtures/technical-page.html`
- `extension/README.md`

Update as required to finish edge handling:

- `extension/package.json`
- `extension/package-lock.json`
- `extension/src/background/background.js`
- `extension/src/content/content.js`
- `extension/src/popup/popup.js`
- `extension/src/settings/settings.js`
- `extension/src/glossary/glossary.js`
- Corresponding generated files under `extension/extension/`

### Interfaces and behaviour

This part must not add a new provider, network path, storage area, or response shape. It hardens the Part A interfaces against the end-to-end and edge cases below:

- Malformed or non-string model terms are rejected or normalized without partial highlighting.
- Duplicate glossary terms upsert rather than create duplicate records.
- Known-term matching remains case-insensitive and removes current underlines immediately.
- A failed save, failed known-term update, failed scan, failed explanation, HTTP failure, and malformed model response resolve the requesting message with `{ok: false, error}` and display a useful error in the relevant view.
- A background response is never mistaken for a raw payload; every page checks `response.ok` and reads `response.data` or `response.error`.
- The popup does not report success when the content script failed to underline terms.
- Model output and terms are rendered as text, not HTML.
- The settings page never renders a production API key into source or logs; the stored fake key used by tests is not a real credential.

The Playwright fixture must use an installed Chrome channel, a temporary persistent user-data directory, and the artifact at `extension/extension/`. It must intercept the exact NVIDIA chat-completions URL and fail if any unmatched NVIDIA request attempts to leave the browser.

The fixture technical page must contain visible instances of at least `API`, `cache`, and `polymorphism`, plus enough surrounding prose to verify whole-word matching.

The README must document:

- Loading `extension/extension/` as an unpacked extension.
- Entering a user-supplied NVIDIA API key in Settings.
- The fixed NVIDIA endpoint and model.
- Scan, explain, save-to-glossary, and mark-known usage.
- Local-only storage behavior.
- The exact message-envelope and background-fetch boundaries.
- `npm run build`, `npm test`, and `npm run test:e2e`.
- A mocked-verification workflow requiring no live API key.
- A manual Chrome service-worker network-trace procedure.
- The absence of bundled credentials, alternative providers, inline scripts, and module-based content scripts.

### Tests

`extension/tests/e2e/extension.e2e.cjs` must:

1. Launch installed Chrome with the unpacked artifact and wait for its extension service worker.
2. Start a local HTTP server for `technical-page.html`.
3. Route `https://integrate.api.nvidia.com/v1/chat/completions` to a deterministic mock:
   - scan response content is `["api", "cache", "polymorphism"]`;
   - explanation response content is an object with non-empty `explanation` and `comparison` strings.
4. Save a clearly fake key through the real Settings UI and select an explanation level.
5. Invoke the popup’s Scan action against the fixture tab.
6. Assert that the fixture contains underlined `API`, `cache`, and `polymorphism` spans.
7. Assert the captured request body has `model` exactly `nemotron-3-ultra` and `temperature` exactly `0.3`.
8. Assert the captured request’s browser worker attribution is the extension service worker whose URL ends in `/background/background.js`, not the content script or an extension page.
9. Click the underlined `API`, then assert the explanation panel contains both plain-language text and real-life comparison text.
10. Click “Save to glossary”, then assert one glossary record exists with the selected term, explanation, comparison, level, and timestamp.
11. Click “I know this”, assert the current `API` underline is removed, rescan, and assert `API` remains un-underlined while another term is still underlined.
12. Reload the extension with `chrome.runtime.reload()`, wait for the new worker, and assert settings, the fake API key, glossary records, and known terms remain in `chrome.storage.local`.
13. Switch the mock to HTTP 500 and malformed content in separate cases; assert each scan/explanation request resolves a failed envelope and the UI displays an error rather than hanging.
14. Assert computed styles in the popup, settings, glossary, and content UI visibly use the RGB equivalents of `#F8FAFC`, `#1E293B`, and `#0F766E`.
15. Assert no live NVIDIA request occurred: every request to the NVIDIA URL was intercepted and the fake key was sufficient.

`extension/package.json` must also expose:

```text
npm run test:e2e
```

The command must build first and then run the end-to-end test.

### Commit gate

The second agent must continue from Part A’s commits and finish with at least one real, non-empty commit containing the edge-case fixes, end-to-end tests, README, and regenerated artifact. A test-only or documentation-only commit is not sufficient by itself; the required hardening changes must also be committed.

## Acceptance-criteria mapping

| PRD criterion | Satisfying phase/part | Concrete check |
|---|---|---|
| 1. Chrome loads `extension/extension/` without manifest errors and reports MV3. | Phase 1 / A and B | Part A static manifest test; Part B Chrome persistent-context test obtains the extension service worker and loads extension pages without startup failure. |
| 2. Permissions equal `["storage", "activeTab", "scripting"]`. | Phase 1 / A | `static.test.cjs` deep-equals the artifact permission array, including order. |
| 3. Host permissions contain one NVIDIA pattern and `<all_urls>`, with no extras. | Phase 1 / A | `static.test.cjs` deep-equals `["https://integrate.api.nvidia.com/*", "<all_urls>"]` and rejects optional/additional entries. |
| 4. Every production `fetch` is in `background/background.js`. | Phase 1 / A | Static recursive JavaScript scan finds `fetch(` only in that artifact file; build refuses to complete otherwise. |
| 5. Action-triggered network traffic originates in the background service worker. | Phase 1 / B | Playwright captures the mocked request and asserts `request.serviceWorker()` resolves to the extension worker ending `/background/background.js`; the README also documents manual DevTools verification. |
| 6. Every supported runtime message listener returns `true`. | Phase 1 / A | Mocked tests invoke every background and content message type and assert the listener’s synchronous return is `true`. |
| 7. Every tested message path calls `sendResponse` exactly once. | Phase 1 / A | A send-response spy asserts one call for success, invalid input, unknown type, and forced exceptions in both listeners. |
| 8. Responses are exactly `{ok: true, data}` or `{ok: false, error}`. | Phase 1 / A | Deep equality and exact top-level key assertions for every supported and failed message path. |
| 9. Unknown message types produce a failed response. | Phase 1 / A | Unit test sends an unknown type to background and content listeners and asserts one `{ok: false, error}` response. |
| 10. NVIDIA body uses `nemotron-3-ultra` and `0.3`. | Phase 1 / A and B | Part A inspects the mocked body; Part B inspects the real service-worker request body intercepted in Chrome. |
| 11. Network failure, timeout, or malformed model output fails without a pending request. | Phase 1 / A and B | Unit tests cover HTTP, rejection, timeout, invalid JSON, and invalid schema; the response helper detects unresolved channels. Part B repeats HTTP 500 and malformed-content cases through Chrome. |
| 12. No inline extension scripts or event-handler attributes; page JS is external. | Phase 1 / A | Static test scans every artifact HTML file for script tags without `src`, non-empty script bodies, and `on*` attributes. |
| 13. Every shipped content script is classic and has no module syntax. | Phase 1 / A | Static test reads the manifest’s content-script file list and checks each file for `import`, `export`, and dynamic `import`, plus module registration. |
| 14. Required colors exist and main views visibly use them. | Phase 1 / A and B | Static stylesheet assertions verify exact values; Part B computed-style assertions verify visible use in popup, settings, glossary, and content UI. |
| 15. Fixture users can scan, see underlines, open an explanation/comparison, save it, and suppress a known term. | Phase 1 / B | The Playwright fixture performs and asserts the complete user flow, including rescan after marking known. |
| 16. Settings, known terms, glossary records, and API key survive reload and use local storage. | Phase 1 / A and B | Unit tests assert only `chrome.storage.local` is used; Part B reloads the extension and verifies all four values remain. |
| 17. Verification needs no live API key. | Phase 1 / A and B | Unit tests use a fake key and mocked fetch; Part B intercepts the NVIDIA URL and fails on any unmatched live request. |

## Documentation sources

- None. The supplied research report contains no documentation sources or URLs.

## Out of scope for this phase

- Any NVIDIA request to the live service as part of automated verification.
- A bundled or committed API credential.
- Alternative AI providers, endpoints, or models.
- A hosted backend, account system, cloud persistence, or cross-device synchronization.
- Production networking from content scripts, popup, settings, glossary, or welcome pages.
- Inline JavaScript, inline JavaScript event handlers, or ES-module content scripts.
- New product capabilities beyond scan, explain, compare, save glossary, mark known, settings, and glossary viewing.
- Backup, import, remote synchronization, analytics, telemetry, or tracking.
- Firefox, Safari, or other non-Chrome extension targets.
- Additional build phases; only the mandated third-pass review remains after Phase 1 Part B.

## Spec assumptions

Gaps found while writing this spec were resolved as follows (nobody was asked):

- One build phase is sufficient for this bounded rebuild; the mandated third-agent review is not counted as a build phase.
- `extension/extension/` will be a committed, generated Chrome-loadable artifact built from `extension/manifest.json` and `extension/src/`.
- “NVIDIA API” resolves to `https://integrate.api.nvidia.com/v1/chat/completions`, with the sole NVIDIA host pattern `https://integrate.api.nvidia.com/*`.
- The NVIDIA boundary will use the OpenAI-compatible chat-completions schema with `model`, `messages`, and `temperature`, bearer authentication, and the user-supplied API key.
- The model identifier will be exactly `nemotron-3-ultra`; no vendor-prefixed alias or configurable model will be accepted.
- The provider, endpoint, and model will be fixed in production code; only the API key and explanation level will be user-configurable.
- The retained explanation levels are `very simple`, `simple`, and `normal`, with `simple` as the default.
- “Extension action” means the user invoking the toolbar popup’s Scan action, which sends the scan request to the background service worker.
- Saving a glossary lookup will be explicit through a “Save to glossary” button after a successful explanation is displayed.
- All persisted-state reads and mutations will be owned by the background service worker; content scripts and extension pages will access that state through runtime messages.
- The service worker will use a 30-second request timeout; scan input will be limited to 12,000 visible-text characters and explanation context to 400 characters.
- A glossary record will contain `word`, `explanation`, `comparison`, `level`, and a millisecond `timestamp`, with case-insensitive upsert by term.
- The existing backup/import/clear-data utilities are not part of the retained core flow and will not be rebuilt.
- The implementation will use dependency-free vanilla JavaScript in production, Node’s built-in test runner for unit/static checks, and Playwright as a Phase 1 Part B development-only dependency for real-Chrome verification.
- The Part B browser test requires an installed Google Chrome installation; it must not download a browser or contact the live NVIDIA service.
- No live API credential will be present in source, generated artifacts, fixtures, logs, or documentation; production defaults will contain an empty API key.

## Implications

Second-order consequences found by an independent review of this spec. This section only adds to the spec; the locked PRD is unchanged.

### Additional acceptance criteria

S1. On upgrade from the current schema, a non-empty legacy `jargon_simplifier_settings.apiKey` is moved to `jargon_simplifier_api_key` only after a successful local write; the legacy copy is removed only after that write, existing level, glossary, and known-term data are preserved, legacy glossary records lacking `comparison` remain listed rather than being dropped, and migration is idempotent and makes no NVIDIA request. _(data: The current extension stores the API key inside `jargon_simplifier_settings` and its glossary records have no `comparison`; the rebuild changes both schemas, so initializing only missing keys makes existing users appear unconfigured and their saved lookups incomplete.)_
S2. Overlapping `SAVE_GLOSSARY` operations for different terms and overlapping `MARK_KNOWN` operations for different terms all succeed; after they settle, every submitted glossary record and known term is present, with no record or term lost. _(data: The background's read-modify-write operations on the glossary and known-term arrays can interleave, causing last-writer-wins loss of user records.)_
S3. Visible-text collection stops once 12,000 characters have been accepted instead of traversing the remainder; scan output is limited to 500 terms of at most 200 characters each, and explanation and comparison fields to 5,000 characters each; violations return one failed envelope before any highlighting or persistence occurs. _(performance: The 12,000-character limit bounds the request payload but not DOM traversal, and the model schema has no output-size limit; large pages or oversized valid JSON can monopolize the page and worker or create excessive DOM and storage data.)_
S4. `jargon_simplifier_api_key` is readable only by trusted extension contexts: content scripts have no `chrome.storage.local` read or write access, `GET_SETTINGS` is rejected for content-script senders, the manifest has no `externally_connectable` entry, and known-term highlight removal still works across tabs through background messaging. _(security: Because `GET_SETTINGS` returns the raw API key, content-script storage access or an `externally_connectable` entry would expose a billable credential to page contexts; relying on `storage.onChanged` can also encourage unnecessarily broad storage access.)_
S5. Only a trusted user click on an extension-created underline or control can trigger `GET_EXPLANATION`, `SAVE_GLOSSARY`, or `MARK_KNOWN`; synthetic DOM events dispatched by the host page cause no NVIDIA request and no storage mutation. _(security: A host page can dispatch synthetic DOM click events at highlighted terms or extension buttons; without a trusted-event check, this can cause paid NVIDIA calls or glossary and known-term mutations without user intent.)_
S6. An extension-originated production network trace contains HTTP(S) requests only to `https://integrate.api.nvidia.com/v1/chat/completions`; the API key and page-derived text are never sent to another origin. _(security: The `<all_urls>` host permission gives the background broad network reach, so an additional or mistaken fetch in the permitted background file could exfiltrate the API key or page text without violating the fetch-location rule.)_
S7. Overlapping actions preserve the user's latest intent: after `CLEAR_UNDERLINES` or `MARK_KNOWN` succeeds, an already-running scan cannot later restore cleared or newly known highlights, and a late explanation response for an earlier-clicked term is ignored and cannot be rendered or saved over the current term. _(user-impact: Independent asynchronous operations have no ordering rule, so a stale scan can undo Clear Highlights or Mark Known, and a late explanation can replace or be saved over a newer term selection.)_
S8. Every content CSS rule is scoped to extension-created elements; loading the extension on an untouched fixture changes no pre-existing host element's computed background, color, font, margin, or layout. _(user-impact: The content stylesheet is injected on every `<all_urls>` page, so an unscoped `body`, universal-selector, or reset rule can alter every site the user visits.)_
S9. While a Scan, term explanation, or Test connection is pending, activating the same control again issues no second NVIDIA request; failed requests are not retried automatically, and each activation that proceeds issues exactly one request. _(cost: Every scan, explanation, and connection test is billable, so double clicks or concurrent activations can silently multiply NVIDIA charges.)_
S10. `npm run build` reproduces the committed `extension/extension/` tree byte-for-byte from `extension/src/` and `extension/manifest.json`; a clean checkout followed by the build leaves `git diff --exit-code -- extension/extension` successful. _(maintenance: The committed generated artifact can diverge from `extension/src/` if edited directly, causing tests and future fixes to target code users do not actually load.)_

### Explicitly out of scope

- Sensitive-content detection, redaction, and per-site privacy controls are out of scope; users must assume that an explicitly triggered scan transmits the collected visible page text to NVIDIA under the 12,000-character limit. _(data)_
- Scanning inside iframes, shadow DOM, embedded PDF viewers, and Chrome-restricted URLs is out of scope; only the top-level page document is supported, and an unsupported target must fail rather than report a successful zero-term scan. _(user-impact)_
- Cost estimates, usage metering, spend caps, and cost warnings are out of scope; users are responsible for NVIDIA usage charged to their own account. _(cost)_
