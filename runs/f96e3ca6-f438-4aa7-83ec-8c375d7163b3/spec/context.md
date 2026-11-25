# OSA project context

## Product goal

Rebuild the existing Jargon Simplifier as a Chrome Manifest V3 extension in `extension/extension/`. A beginner can scan visible technical text, see jargon underlined, click a term for a plain-language explanation and real-life comparison, save the lookup to a local glossary, and mark the term known so later scans do not underline it. All AI traffic crosses a single background service-worker boundary to NVIDIA.

## Stack and why

- **Chrome Manifest V3:** required by the locked PRD.
- **Vanilla JavaScript and CSS:** matches the existing repository and avoids runtime dependencies.
- **Classic scripts:** production background, content, and extension-page scripts will be self-contained classic scripts. This makes the no-module content-script requirement mechanically verifiable and avoids a bundler-generated artifact that differs from source.
- **Node.js build script:** `extension/build.js` will clean and copy an explicit production-file allowlist from `extension/src/` to `extension/extension/`.
- **Node built-in test runner:** static and mocked background tests use `node:test` and `node:assert/strict` without a test framework dependency.
- **Playwright, development only:** the Part B end-to-end test loads the unpacked extension in installed Chrome, mocks NVIDIA through browser-context request interception, and verifies that the request is attributed to the extension service worker.

## Repository layout

```text
extension/
├── manifest.json                 # Canonical source manifest
├── build.js                      # Deterministic production build
├── package.json                  # Build/test scripts
├── package-lock.json             # Locked dependency graph
├── README.md                     # Install, use, and verification guide (Part B)
├── src/
│   ├── background/background.js
│   ├── content/content.js
│   ├── content/content.css
│   ├── popup/popup.html
│   ├── popup/popup.js
│   ├── popup/popup.css
│   ├── settings/settings.html
│   ├── settings/settings.js
│   ├── settings/settings.css
│   ├── glossary/glossary.html
│   ├── glossary/glossary.js
│   ├── glossary/glossary.css
│   ├── welcome/welcome.html
│   ├── welcome/welcome.js
│   └── welcome/welcome.css
├── tests/
│   ├── static.test.cjs
│   ├── background.test.cjs
│   ├── helpers/
│   │   ├── chrome-mock.cjs
│   │   ├── fetch-mock.cjs
│   │   └── load-background.cjs
│   └── e2e/
│       ├── extension.e2e.cjs
│       ├── mock-nvidia.cjs
│       └── fixtures/technical-page.html
└── extension/                    # Generated, committed Chrome-loadable artifact
    ├── manifest.json
    ├── background/background.js
    ├── content/content.js
    ├── content/content.css
    ├── popup/popup.html
    ├── popup/popup.js
    ├── popup/popup.css
    ├── settings/settings.html
    ├── settings/settings.js
    ├── settings/settings.css
    ├── glossary/glossary.html
    ├── glossary/glossary.js
    ├── glossary/glossary.css
    ├── welcome/welcome.html
    ├── welcome/welcome.js
    └── welcome/welcome.css
```

`extension/src/shared/`, `extension/src/content/content-bundled.js`, and `extension/src/tests/` are obsolete and must not remain as production inputs. The build’s allowlist prevents stale files from entering the artifact.

## Conventions

- Production JavaScript uses strict mode, classic scripts, and small named functions; no production bundler or runtime package is required.
- Runtime response objects have no extra top-level fields:
  - success: exactly `{ok: true, data}`
  - failure: exactly `{ok: false, error}`
- Every `chrome.runtime.onMessage` listener synchronously returns `true`; a single dispatcher owns the response so `sendResponse` is invoked exactly once.
- Production errors are stable, human-readable strings. API keys and authorization headers are never logged or included in errors.
- Model output is inserted with `textContent`/`createElement`, never interpreted as HTML.
- Each stylesheet defines the three required colors as custom properties and visibly applies them to backgrounds, text, and actions.
- Extension HTML references JavaScript with external `<script src="...">` elements and contains no inline script body or `on*` event-handler attribute.
- `chrome.storage.local` is the only persistence mechanism. There is no `chrome.storage.sync` use.

## Constraints

- Final loadable artifact: `extension/extension/`.
- Manifest version: 3.
- Exact permissions: `["storage", "activeTab", "scripting"]`.
- Exact host permissions: `["https://integrate.api.nvidia.com/*", "<all_urls>"]`.
- Every production `fetch` invocation is in `extension/extension/background/background.js`; no other production file may contain one.
- Production networking from content scripts, popup, settings, glossary, and welcome pages is prohibited.
- NVIDIA request: model `nemotron-3-ultra`, temperature `0.3`.
- Required colors: `#F8FAFC`, `#1E293B`, `#0F766E`.
- No inline JavaScript in extension HTML.
- No `import`, `export`, or dynamic `import` syntax in shipped content scripts.
- No alternative provider, endpoint, or model.
- No backend, account system, cloud persistence, or synchronization.
- No live API key is needed for static or mocked verification.

## Glossary

| Term | Meaning |
|---|---|
| Artifact | The generated loadable extension rooted at `extension/extension/` |
| Service worker | The extension’s background JavaScript context and sole production network boundary |
| Jargon | A technical term returned by the NVIDIA scan |
| Scan | The action that sends visible page text to the background and requests detected terms |
| Underline | A page DOM wrapper around a matched jargon term |
| Explanation | Plain-language description of a selected term |
| Comparison | A real-life analogy accompanying the explanation |
| Known term | A normalized term excluded from later underlining |
| Glossary record | Persisted explanation, comparison, term, level, and timestamp |
| Envelope | `{ok: true, data}` or `{ok: false, error}` runtime response |
| Classic script | JavaScript without module syntax; valid as a content script |

## Research digest

The supplied research report states that research was disabled and contains no findings, technical claims, documentation sources, or URLs. Consequently, no research claim, endpoint version, or unconfirmed behavior is being adopted. The architecture below derives from the locked PRD, the current repository’s vanilla-JavaScript/MV3 structure, and the explicit assumptions listed above.

## Phase plan

- **Phase 1, Part A:** rebuild the manifest, background boundary, classic content script, extension views, deterministic build, and mocked/static unit tests.
- **Phase 1, Part B:** harden edge/error behavior, add the real-Chrome mocked end-to-end fixture flow, verify persistence and worker-attributed network traffic, and replace the README with accurate usage and verification documentation.
- After Part B, a third agent reviews both commits against the complete acceptance-criteria table. The review is not another build phase.

## Planned architecture

The extension uses a single-policy, background-owned architecture. The MV3 service worker owns storage, validates runtime messages, extracts visible tab text through `chrome.scripting`, performs every NVIDIA request, normalizes model output, and persists glossary/known-term changes. The content script owns only page-DOM behavior: highlighting, explanation presentation, and user actions that become runtime messages. Extension pages never fetch; they use the same envelope protocol through the background. This makes the network and persistence boundaries independently testable and prevents the content-script context from becoming an accidental API client.

Each production script is intentionally self-contained rather than sharing an ES-module graph. The protocol surface is small, centralized tests assert the same message names and envelopes in both listeners, and an allowlist build copies only known files. This is preferable to retaining the current hand-maintained bundle: the shipped content script is exactly the reviewed source, module syntax cannot leak through a bundler, and a clean static scan can prove that only `background/background.js` invokes `fetch`.

## Architecture decision

An independent reviewer proposed: Storage-first client orchestration.

**Chosen:** the planned architecture

**Why:** The planned architecture keeps the locked PRD’s required NVIDIA boundary intact while also giving persistent domain state one authoritative owner, reducing races and making storage mutations, validation, and synchronization easier to test and audit. The storage-first alternative offers modest latency and messaging savings, but distributes glossary, settings, and known-term rules across clients and introduces concurrent-update risks that this small product does not need. Although the PRD requires background-only networking rather than background-only persistence, the planned centralization remains compatible with it and provides the stronger verifiable boundary for this rebuild.
