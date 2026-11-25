# OSA project context

## Product goal

OSA is a browser-local Chrome extension for complete beginners reading technical documentation. Clicking the toolbar action scans the active page’s visible text through the configured OpenAI-compatible service, underlines returned jargon as whole words, and opens a small explanation panel beside a clicked occurrence. The panel contains a plain-language explanation, a real-life comparison, and the exact control **I know this**. Successful lookups are automatically retained in a local glossary, while known words are suppressed on later scans across pages in the same Chrome profile.

## Stack and why

- **Chrome Manifest V3:** required by the locked PRD.
- **Vanilla JavaScript and CSS:** keeps the extension small, auditable, and free of production runtime dependencies.
- **ES modules for the background service worker and extension pages:** allows shared constants and storage/AI modules without a runtime framework.
- **Self-contained classic content script:** Chrome-injected content scripts cannot depend directly on the background module graph; keeping this file self-contained avoids a bundler and makes injection behavior deterministic.
- **`chrome.storage.local`:** provides browser-local persistence for settings, the API key, known words, and glossary entries.
- **Node build script:** copies an explicit production allowlist from `extension/src/` to the loadable `extension/extension/` artifact.
- **Vitest and jsdom:** provide deterministic unit and integration tests with mocked Chrome APIs and fake AI responses.
- **Playwright, development only:** provides a real-Chrome smoke test that loads the unpacked artifact without making a live AI request.

## Repository layout

```text
extension/
├── manifest.json
├── package.json
├── package-lock.json
├── build.js
├── vitest.config.js
├── README.md
├── src/
│   ├── background/
│   │   └── background.js
│   ├── shared/
│   │   ├── constants.js
│   │   ├── storage.js
│   │   └── ai-client.js
│   ├── content/
│   │   ├── content.js
│   │   └── content.css
│   ├── settings/
│   │   ├── settings.html
│   │   ├── settings.js
│   │   └── settings.css
│   └── glossary/
│       ├── glossary.html
│       ├── glossary.js
│       └── glossary.css
├── tests/
│   ├── helpers/
│   │   ├── chrome-mock.js
│   │   ├── fake-ai.js
│   │   └── extension-harness.js
│   ├── unit/
│   │   ├── manifest.test.js
│   │   ├── storage.test.js
│   │   ├── ai-client.test.js
│   │   ├── background.test.js
│   │   └── content.test.js
│   └── e2e/
│       ├── acceptance.test.js
│       ├── chrome-smoke.test.js
│       └── fixtures/
│           ├── technical-page.html
│           └── second-page.html
└── extension/                    # Generated, committed Chrome-loadable artifact
    ├── manifest.json
    ├── background/background.js
    ├── shared/
    ├── content/
    ├── settings/
    └── glossary/
```

The current popup, bundled content script, shared DOM helpers, source-tree test runner, backup/import tools, and manual glossary deletion UI are not part of the target architecture and must not remain in the production build.

## Conventions

- `extension/src/` is canonical source; `extension/extension/` is generated only by `extension/build.js`.
- The background listener and content listener each use one dispatcher, return `true` synchronously, and respond exactly once.
- Successful runtime responses are exactly `{ok: true, data}`. Failed runtime responses are exactly `{ok: false, error: {code, message}}`.
- `chrome.storage.local` is the only persistence area. There is no `chrome.storage.sync`, backend, analytics, or synchronization destination.
- The API client runs only in the background service worker. Content scripts and extension pages request work through runtime messages.
- Model-derived text is inserted with `textContent`; it is never interpreted as page HTML.
- Extension pages contain no inline JavaScript. All behavior is in external scripts.
- The content script is idempotent: injecting it more than once must not register duplicate listeners or duplicate underlines.
- Storage and glossary mutations are serialized through a small promise queue so simultaneous lookups cannot lose an update.
- Tests reset all mocked state before each case and replace global `fetch`; an unexpected destination is a test failure rather than a live request.

## Constraints

- Target Chrome with `manifest_version: 3`.
- The toolbar action starts a scan; scanning is never automatic or continuous.
- The settings page offers exactly `very simple`, `simple`, and `normal`.
- Fresh settings are level `simple`, endpoint `https://integrate.api.nvidia.com/v1`, blank API key, and blank model name.
- The API key, endpoint, and model remain user-configurable for any compatible service.
- The API key is stored in browser-local extension storage and is used to authenticate requests to the configured AI endpoint. No extension-owned service or synchronization destination receives the stored key, glossary, settings, or known words.
- Visible page text needed for detection and minimal context around a selected word are sent to the configured AI endpoint as request content.
- Successful lookups are saved locally without requiring **I know this** to be activated.
- Known words are normalized and omitted on every later scan in the same profile.
- AI failure, timeout, malformed output, missing configuration, and storage failure produce readable errors and no incomplete glossary record or accidental known-word state.
- No credential is hard-coded in production source, and automated tests require no real credential.
- Chrome-restricted pages, other browsers, mobile apps, native apps, accounts, hosted backends, cloud databases, cross-device synchronization, glossary sharing, whole-page rewriting or translation, manual glossary editing/deletion, and a maintained offline jargon dictionary are excluded.

## Glossary

| Term | Meaning |
|---|---|
| Action | The toolbar button whose click starts a scan |
| Detection request | The AI request that asks which visible terms are jargon |
| Explanation request | The AI request that asks for an explanation and real-life comparison |
| Jargon term | A word returned by the configured AI detection response |
| Underline | The reversible DOM treatment applied to a matched jargon occurrence |
| Known word | A normalized word excluded from all later underlining |
| Glossary entry | The locally stored word, explanation, comparison, level, and update timestamp |
| Explanation panel | The small box positioned next to a clicked underlined occurrence |
| Normalized word | A trimmed, lowercase word used for matching, known-word checks, and glossary upserts |
| Extension page | The settings or glossary page served by the extension |
| Fake AI | A deterministic test response that replaces the live network boundary |

## Research digest

The supplied research report contains no research results, documentation URLs, versions, or API details because research was disabled. It therefore contributes no product requirement or technical claim to this spec; the implementation choices are limited to the locked PRD, its stated assumptions, and the repository’s existing vanilla-JavaScript/MV3 structure, and no unconfirmed external behavior is relied upon.

## Phase plan

- **Phase 1, Part A:** implement the manifest, background coordinator, local storage, OpenAI-compatible client, injected content script, explanation panel, known-word handling, automatic glossary persistence, settings page, glossary page, navigation, deterministic build, and core unit tests.
- **Phase 1, Part B:** harden malformed, timeout, missing-configuration, duplicate, hidden-text, persistence, and cross-page cases; add the deterministic acceptance harness and real-Chrome smoke test; complete the documented usage and verification guide.
- After Part B, the third agent reviews both commits against the acceptance-criteria mapping. That review is not another build phase.

## Planned architecture

The extension uses a background-owned coordinator architecture. The MV3 service worker owns settings, known words, glossary persistence, AI requests, response validation, scan orchestration, and extension-page navigation. The content script is injected only after the toolbar action is clicked and owns only page-DOM behavior: collecting visible text, wrapping whole-word matches, positioning the explanation panel, and removing current underlines when a word becomes known. Settings and glossary pages communicate with the same background coordinator through runtime messages. This separation keeps persisted-state rules and the AI boundary in one trusted context while making each layer independently testable.

The toolbar action deliberately has no popup because clicking the extension button itself must start a scan. A context menu on the toolbar action supplies extension-provided **Open glossary** and **Open settings** commands, while links between the two extension pages provide a second navigation path. The background is an ES module and the content script is a classic script; this small asymmetry avoids bundling while preserving a single shared source of truth for constants, storage, and AI behavior. Optional host access is requested only for the configured endpoint origin rather than granting blanket site access.

## Architecture decision

An independent reviewer proposed: Content-orchestrated, storage-first extension.

**Chosen:** the planned architecture

**Why:** The deciding trade-off is consistent trusted-state orchestration versus fewer page-local message steps. Keeping the service worker as coordinator centralizes current settings, response validation, glossary upserts, and known-word state across tabs while leaving the content script focused on DOM behavior. The alternative is viable, but it moves stale-read and tab-lifecycle races into content scripts and extension pages, making cross-page suppression and failure atomicity harder for this bounded release.
