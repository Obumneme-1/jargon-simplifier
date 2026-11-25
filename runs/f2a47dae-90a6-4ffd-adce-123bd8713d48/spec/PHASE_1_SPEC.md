# PHASE 1 SPEC

## Goal

Deliver the complete browser-local OSA extension described by the locked PRD: a loadable Manifest V3 Chrome extension whose toolbar action scans visible page text, underlines every whole-word occurrence of AI-detected jargon, opens a nearby explanation and real-life comparison, supports the exact **I know this** control, automatically retains successful lookups in a local glossary, and provides configurable settings and navigation without an extension-owned backend.

## Scope

Phase 1 covers the complete baby PRD and all 16 acceptance criteria.

Included:

- Manifest V3 shell and direct toolbar-action scan.
- Visible-text extraction and reversible whole-word underlining.
- Configurable OpenAI-compatible detection and explanation requests.
- Explanation panel with plain-language explanation, real-life comparison, and exact **I know this** button.
- Automatic glossary persistence and case-insensitive upsert.
- Cross-page known-word suppression.
- Settings and glossary pages with extension-provided navigation.
- Browser-local settings, key, known-word, and glossary storage.
- Deterministic fake-AI unit, integration, end-to-end, and Chrome smoke tests.

Not included in Part A’s core slice: the full edge-case matrix, cross-page integration harness, real-Chrome smoke test, and final README. Those are Part B deliverables.

## Part A (first agent)

### Files

Create or replace:

- `extension/manifest.json`
- `extension/package.json`
- `extension/package-lock.json`
- `extension/build.js`
- `extension/vitest.config.js`
- `extension/src/background/background.js`
- `extension/src/shared/constants.js`
- `extension/src/shared/storage.js`
- `extension/src/shared/ai-client.js`
- `extension/src/content/content.js`
- `extension/src/content/content.css`
- `extension/src/settings/settings.html`
- `extension/src/settings/settings.js`
- `extension/src/settings/settings.css`
- `extension/src/glossary/glossary.html`
- `extension/src/glossary/glossary.js`
- `extension/src/glossary/glossary.css`
- `extension/tests/helpers/chrome-mock.js`
- `extension/tests/helpers/fake-ai.js`
- `extension/tests/unit/manifest.test.js`
- `extension/tests/unit/storage.test.js`
- `extension/tests/unit/ai-client.test.js`
- `extension/tests/unit/background.test.js`
- `extension/tests/unit/content.test.js`

Remove from the canonical source and production allowlist:

- `extension/src/content/content-bundled.js`
- `extension/src/shared/jargon-detector.js`
- `extension/src/shared/explanation-box.js`
- `extension/src/tests/extension.test.js`
- `extension/src/tests/mocks.js`
- `extension/src/popup/`

Regenerate `extension/extension/` from the final source allowlist. The generated artifact must not contain tests, obsolete modules, the popup, backup/import tools, or placeholder test-runner pages.

### Interfaces and behaviour

#### Manifest

`extension/manifest.json` must declare:

```json
{
  "manifest_version": 3,
  "name": "Jargon Simplifier",
  "version": "1.0.0",
  "action": {
    "default_title": "Scan this page for jargon"
  },
  "background": {
    "service_worker": "background/background.js",
    "type": "module"
  },
  "options_page": "settings/settings.html",
  "permissions": ["storage", "scripting", "activeTab", "contextMenus"],
  "optional_host_permissions": ["http://*/*", "https://*/*"]
}
```

Additional descriptive fields are allowed. The action must not have `default_popup`, because `chrome.action.onClicked` must fire directly. There must be no blanket granted `host_permissions`, declarative automatic content script, inline extension script, or additional permission.

#### Shared constants

`extension/src/shared/constants.js` must export:

```text
LEVELS = ["very simple", "simple", "normal"]
DEFAULT_ENDPOINT = "https://integrate.api.nvidia.com/v1"
DEFAULT_SETTINGS = {
  level: "simple",
  apiKey: "",
  endpoint: "https://integrate.api.nvidia.com/v1",
  model: ""
}
STORAGE_KEYS = {
  settings: "osa.settings",
  knownWords: "osa.knownWords",
  glossary: "osa.glossary"
}
```

It must also export the exact runtime and tab-message names used below.

#### Storage module

`extension/src/shared/storage.js` must expose:

```text
getSettings(): Promise<Settings>
saveSettings(patch): Promise<Settings>
getKnownWords(): Promise<string[]>
addKnownWord(word): Promise<string>
getGlossary(): Promise<GlossaryEntry[]>
upsertGlossaryEntry(entry): Promise<GlossaryEntry>
normalizeWord(word): string
```

Required behaviour:

- Use `chrome.storage.local` only.
- Merge missing settings with `DEFAULT_SETTINGS`; never overwrite an existing value with a default during a read.
- Persist the level, endpoint, model, and API key in the settings object.
- Permit an empty API key or model name when saving.
- Reject a level outside the three exact labels.
- Require a non-empty `http:` or `https:` endpoint without embedded credentials, query string, or fragment.
- Trim saved scalar values; preserve the configured endpoint, model, and level values needed by subsequent requests.
- Normalize words with trimming and lowercase conversion.
- Store known words as a unique array of normalized words.
- Store glossary entries in this shape:

```text
{
  word: "API",
  normalizedWord: "api",
  explanation: "...",
  comparison: "...",
  level: "simple",
  updatedAt: 1234567890
}
```

- Upsert a glossary entry by `normalizedWord`; update its explanation, comparison, level, display word, and `updatedAt` rather than adding a duplicate.
- Serialize mutations so concurrent lookups cannot overwrite one another.
- Never call `chrome.storage.sync` or any remote persistence API.

#### AI client

`extension/src/shared/ai-client.js` must expose:

```text
requestCompletion({endpoint, model, apiKey, prompt, timeoutMs}): Promise<string>
buildDetectionPrompt(text): string
buildExplanationPrompt(word, context, level): string
parseDetectionContent(content): string[]
parseExplanationContent(content): {explanation, comparison}
```

Required behaviour:

- Send an OpenAI-compatible chat-completions request to the configured base endpoint with `/chat/completions` appended.
- Put the exact configured model in the request body.
- Use the configured API key as the authentication credential for that configured endpoint request. The key must not be used for a request to any other destination.
- Read response content from `choices[0].message.content`.
- The detection prompt must request a JSON array of single-word technical terms. It must not use the explanation level to decide which words qualify as jargon.
- The explanation prompt must request a JSON object with non-empty `explanation` and `comparison` strings.
- Every explanation prompt must contain a line of the form `Explanation level: very simple`, `Explanation level: simple`, or `Explanation level: normal`, using the exact stored label.
- Parse only complete JSON values. A non-string term, empty term, missing `choices`, missing content, invalid JSON, missing explanation, missing comparison, or non-string explanation/comparison is malformed data.
- On malformed data, reject the whole response. Do not return a partial term list or partial explanation.
- Normalize valid terms with the same function used for known words.
- Use `AbortController` for a 15-second timeout and clear the timer in `finally`.
- Distinguish timeout, HTTP failure, network failure, and malformed-response failures so the background can provide a readable message.
- Do not create glossary or known-word side effects in this module.

#### Background coordinator

`extension/src/background/background.js` must register:

- `chrome.action.onClicked`
- `chrome.runtime.onMessage`
- `chrome.contextMenus` setup
- `chrome.storage.onChanged` handling where needed

The runtime-message contract is:

| Message | Sender | Payload | Successful data |
|---|---|---|---|
| `GET_SETTINGS` | Extension page only | none | Complete settings object |
| `SAVE_SETTINGS` | Extension page only | `{level, endpoint, model, apiKey}` | Saved settings object |
| `GET_EXPLANATION` | Content script | `{word, context}` | `{word, normalizedWord, explanation, comparison, level}` |
| `MARK_KNOWN` | Content script | `{word}` | `{normalizedWord}` |
| `GET_GLOSSARY` | Extension page only | none | Glossary-entry array |
| `GET_KNOWN_WORDS` | Extension page only | none | Normalized-word array |
| `OPEN_GLOSSARY` | Any extension context | none | `{opened: true}` |
| `OPEN_SETTINGS` | Any extension context | none | `{opened: true}` |

All responses must use:

```text
success: {ok: true, data}
failure: {ok: false, error: {code, message}}
```

Required error codes include `INVALID_REQUEST`, `UNKNOWN_MESSAGE`, `AI_SETUP_REQUIRED`, `AI_TIMEOUT`, `AI_HTTP_ERROR`, `AI_NETWORK_ERROR`, `AI_INVALID_RESPONSE`, `STORAGE_ERROR`, `PERMISSION_DENIED`, and `PAGE_NOT_SUPPORTED`.

Required action-click scan sequence:

1. Read the current settings.
2. If the API key or model name is missing, make no AI request. Show setup guidance naming Settings and the missing fields.
3. Inject `content/content.js` with `chrome.scripting.executeScript` and `content/content.css` with `chrome.scripting.insertCSS` into the active tab.
4. Ask the content script for visible text.
5. Request jargon detection from the configured service.
6. Validate and normalize the complete detection response.
7. Read known words and remove every known normalized term before underlining.
8. Send the remaining terms to the content script and return the number of underlined occurrences.
9. On scan failure, show a readable in-page status where injection is possible. On a page where injection is prohibited, set an action badge/title indicating that the page is not supported.

Required explanation sequence:

1. Read the current settings at request time.
2. If the API key or model name is missing, return `AI_SETUP_REQUIRED` without making an AI request.
3. Build an explanation prompt containing the exact stored level label.
4. Request and validate the complete explanation and comparison.
5. Upsert the complete glossary entry.
6. Return the explanation data to the content script.

A failed AI request or failed glossary write must not return a successful explanation and must not mark the word known.

Required known-word sequence:

1. Normalize the requested word.
2. Persist it in the known-word list.
3. Return success only after persistence succeeds.
4. The content script removes current underlines after that success.

Required navigation:

- Create toolbar-action context-menu entries **Open glossary** and **Open settings**, without duplicates after service-worker restarts.
- **Open glossary** opens `chrome.runtime.getURL("glossary/glossary.html")` in an extension tab.
- **Open settings** calls `chrome.runtime.openOptionsPage()`.
- Settings and glossary pages also link to one another.
- Neither navigation path may require a page scan.

#### Content script

`extension/src/content/content.js` must be a self-contained classic script with no import or export syntax. It must be idempotent when injected more than once.

It must handle these tab messages:

| Message | Payload | Successful data |
|---|---|---|
| `COLLECT_VISIBLE_TEXT` | none | `{text}` |
| `UNDERLINE_JARGON` | `{terms}` | `{count}` |
| `CLEAR_UNDERLINES` | none | `{cleared: true}` |
| `REMOVE_TERM` | `{word}` | `{removed}` |
| `SHOW_STATUS` | `{message, kind}` | `{shown: true}` |

Visible-text rules:

- Walk text nodes under `document.body`.
- Exclude empty text.
- Exclude text hidden by an ancestor or the text node’s element through `display: none`, `visibility: hidden` or `collapse`, `opacity: 0`, or the `hidden` attribute.
- Exclude `script`, `style`, `noscript`, `template`, `textarea`, `input`, `select`, `option`, contenteditable regions, and the extension’s own panel/status elements.
- Do not exclude visible `pre` or `code` elements.
- Return text from the top document only.

Underlining rules:

- Match each returned term case-insensitively and only at whole-word boundaries. A match inside a longer alphanumeric/underscore token must not count.
- Mark every eligible occurrence, not only the first.
- Replace only matched text with a wrapper span carrying the extension class and normalized-word data attribute.
- Preserve all unmatched text and original whitespace.
- Do not process text already inside an extension wrapper.
- Remove all previous extension wrappers before applying a newly validated term list.
- Removing a wrapper must restore its exact text.
- Return the number of wrapped occurrences.

Explanation-panel rules:

- Clicking a wrapper opens one small panel next to that occurrence.
- Position the panel from the occurrence’s `getBoundingClientRect()`, preferring below it and falling back above when needed; clamp it within the viewport.
- While the request is pending, show a loading state.
- On success, render a plain-language explanation, a real-life comparison, and a button whose visible text is exactly **I know this**.
- Use `textContent` for the word, explanation, comparison, and errors.
- On failure, replace the loading state with a readable error and leave no pending state.
- The **I know this** control is enabled only after a successful explanation.
- Activating it sends `MARK_KNOWN`; after success, remove every wrapper for that normalized word on the current page immediately and show a known status.
- If marking known fails, show an error and leave the underline and known state unchanged.

The content script must not fetch from the network. It may listen for `chrome.storage.onChanged` so a word marked known in another tab is removed from underlines already present.

#### Settings page

`extension/src/settings/settings.html` and `settings.js` must provide:

- A level `<select>` with exactly three options whose visible text and values are exactly `very simple`, `simple`, and `normal`.
- An editable API-key field.
- An editable endpoint-URL field.
- An editable model-name field.
- A save control.
- A status region for success and errors.
- A link to the glossary page.

Fresh-install rendering must be:

```text
level = simple
endpoint = https://integrate.api.nvidia.com/v1
apiKey = ""
model = ""
```

On save:

1. Read the current values.
2. Validate the level and endpoint.
3. If both API key and model name are non-empty, request optional host access for the configured endpoint’s origin. The request must be initiated by the save-button user gesture.
4. If access is denied, show readable permission guidance and do not replace the previous settings.
5. Save the exact entered level, endpoint, model, and API key through `SAVE_SETTINGS`.
6. Show a success status after persistence completes.

Saving blank API key or model name must be allowed so the documented fresh defaults can be retained.

#### Glossary page

`extension/src/glossary/glossary.html` and `glossary.js` must:

- Load the glossary through `GET_GLOSSARY` without requiring a scan.
- Display each saved word and its explanation.
- Display the associated real-life comparison and level as supporting information.
- Show an empty-state message when there are no entries.
- Offer no edit, delete, clear, import, export, search, or filtering controls.
- Include a link to Settings.

#### Build and package files

`extension/build.js` must:

- Remove and recreate `extension/extension/`.
- Copy only the manifest, background, shared modules, content, settings, glossary, and any explicitly required static assets.
- Preserve the import paths used by the background module.
- Validate that the manifest has MV3, a service worker, an action, and an options page.
- Validate that the content script has no module syntax.
- Fail if a required source file is missing.
- Never include tests or fixtures in the artifact.

`extension/package.json` must declare development dependencies for Vitest and jsdom and scripts:

```text
npm run build
npm run test:unit
```

`npm run test:unit` must run only the unit tests. Part B will add the final `test:e2e` and `test` scripts.

### Tests

`extension/tests/helpers/chrome-mock.js` must provide an in-memory implementation of the used Chrome APIs, including local storage, storage-change events, runtime listeners and messaging, action listeners, tab messaging, scripting injection, context menus, options-page opening, and optional-permission requests.

`extension/tests/helpers/fake-ai.js` must provide deterministic detection and explanation responses plus a request recorder. It must distinguish detection from explanation by the prompt and record the request URL, method, body, and model without printing a credential value.

`extension/tests/unit/manifest.test.js` must assert:

- `manifest_version` is `3`.
- A toolbar action exists and has no default popup.
- The background service worker and options page exist.
- Required permissions and optional host permissions match the specified arrays.
- The generated artifact contains every declared file.
- The content script contains no module syntax.
- Production source contains no hard-coded credential.

`extension/tests/unit/storage.test.js` must assert:

- Fresh settings exactly match the four specified defaults.
- Only local storage is accessed.
- Blank API key and model values can be saved.
- Invalid levels and endpoints are rejected.
- Known words normalize and deduplicate.
- Repeated glossary words upsert one record with the latest explanation.
- Concurrent upserts do not lose entries.

`extension/tests/unit/ai-client.test.js` must assert:

- The request URL uses the configured endpoint plus `/chat/completions`.
- The request body uses the exact model.
- Every explanation prompt contains the exact selected level label.
- The configured API key is used for the configured request and no other destination.
- Valid detection and explanation responses parse correctly.
- Malformed detection or explanation data rejects without partial output.

`extension/tests/unit/background.test.js` must assert:

- The action listener starts a scan.
- Missing API key or model produces setup guidance and zero network calls.
- A scan uses visible text, filters known words, and sends only remaining terms.
- A successful explanation automatically writes one complete glossary entry.
- A failed explanation writes no glossary entry and marks no known word.
- `MARK_KNOWN` persists only after a successful response.
- Runtime responses have the exact success/failure shape.
- Unknown messages and invalid payloads return one failure response.
- Context-menu navigation opens the correct extension pages without a scan.

`extension/tests/unit/content.test.js` must assert:

- Visible text is returned while CSS-hidden and form-control text is excluded.
- Visible code text is included.
- Every whole-word occurrence is wrapped and substrings are not.
- Original text is restored when wrappers are removed.
- The panel contains explanation, comparison, and the exact **I know this** label.
- The known control removes current wrappers only after background success.

### Commit gate

The first agent must finish with at least one real, non-empty commit containing the manifest, core implementation, generated artifact, and Part A tests. A scaffold-only or empty commit does not satisfy Part A.

## Part B (second agent)

### Files

Create:

- `extension/tests/helpers/extension-harness.js`
- `extension/tests/e2e/acceptance.test.js`
- `extension/tests/e2e/chrome-smoke.test.js`
- `extension/tests/e2e/fixtures/technical-page.html`
- `extension/tests/e2e/fixtures/second-page.html`
- `extension/README.md`

Update as required:

- `extension/package.json`
- `extension/package-lock.json`
- `extension/vitest.config.js`
- `extension/build.js`
- `extension/src/background/background.js`
- `extension/src/shared/constants.js`
- `extension/src/shared/storage.js`
- `extension/src/shared/ai-client.js`
- `extension/src/content/content.js`
- `extension/src/content/content.css`
- `extension/src/settings/settings.html`
- `extension/src/settings/settings.js`
- `extension/src/settings/settings.css`
- `extension/src/glossary/glossary.html`
- `extension/src/glossary/glossary.js`
- `extension/src/glossary/glossary.css`
- Generated files under `extension/extension/`

### Interfaces and behaviour

Part B must harden Part A rather than introduce a new product surface.

#### Deterministic acceptance harness

`extension/tests/helpers/extension-harness.js` must connect:

- The mocked background listener.
- The content script running in jsdom.
- In-memory `chrome.storage.local`.
- Runtime and tab message routing.
- Action-click invocation.
- Scripting injection of the real content script.
- The deterministic fake AI client.

The harness must reset storage, listeners, DOM, request history, and fake responses before each test.

The fake detection response must be:

```json
["api", "cache", "polymorphism"]
```

The fake explanation response must contain deterministic non-empty `explanation` and `comparison` strings.

The harness must fail any network request to an unregistered destination.

#### Fixture pages

`technical-page.html` must contain:

- Visible occurrences of `API`, `api`, and `cache`.
- Non-jargon prose that must remain unmarked.
- A longer token such as `APIError` that must not receive an `api` underline.
- CSS-hidden text containing a returned term.
- A visible `pre`/`code` example containing a returned term.
- More than one visible occurrence of a returned term.

`second-page.html` must contain another visible occurrence of at least `api` and be scanned using the same mocked storage, proving profile-wide known-word suppression.

#### Edge and error behavior

Part B must verify and, where necessary, implement:

- Missing API key: setup guidance, zero requests, no glossary or known-word mutation.
- Missing model name: setup guidance, zero requests, no glossary or known-word mutation.
- HTTP failure, network rejection, timeout, invalid JSON, missing choices/content, invalid detection schema, and invalid explanation schema: readable error, no incomplete glossary entry, no known word.
- No partial underlining from malformed detection data.
- Duplicate and differently-cased detection terms are normalized and deduplicated.
- A repeated lookup of the same normalized word leaves exactly one glossary entry with the latest explanation.
- Marking known removes the current page’s underline immediately and suppresses the word on the second page.
- A changed level is included in the next explanation request using the exact new label.
- A changed endpoint and model are used exactly by the next request.
- Settings, API key, known words, and glossary entries survive a storage-context or extension reload.
- Glossary and settings navigation works without a scan.
- The extension shows a readable unsupported-page message on a page where injection fails.
- The content panel never leaves a loading state after a failure.

#### Settings permission flow

When the user saves non-empty API settings for a new endpoint origin, the settings page must request that origin and save only after permission is granted. The test must confirm that a denied permission produces a readable error and leaves the previous endpoint unchanged.

#### README

`extension/README.md` must document:

- Loading `extension/extension/` as an unpacked Chrome extension.
- Clicking the toolbar action to scan the current page.
- Clicking an underlined word to open the explanation and real-life comparison.
- The exact **I know this** behavior.
- Automatic glossary saving and how to open the glossary.
- The exact settings fields and the three exact level labels.
- The fresh defaults, including `https://integrate.api.nvidia.com/v1`.
- Browser-local storage and the fact that requests go only to the configured AI endpoint.
- The optional browser permission for a configured endpoint origin.
- The final automated test command, `npm test`.
- The fact that the test suite uses deterministic fake AI responses, needs no API key, and makes no live AI request.
- Troubleshooting for setup, unsupported pages, request failures, and malformed responses.
- The absence of a bundled credential, backend, synchronization, offline dictionary, or manual glossary editing.

#### Final package scripts

`extension/package.json` must additionally expose:

```text
npm run test:e2e
npm test
```

The final commands must behave as follows:

```text
npm run build
npm run test:unit
npm run test:e2e
npm test = npm run build && npm run test:unit && npm run test:e2e
```

`npm test` must begin with no configured API key, replace live networking with deterministic fakes, and exit unsuccessfully on any failed assertion.

### Tests

`extension/tests/e2e/acceptance.test.js` must cover the complete deterministic flow:

1. Start with empty local storage and no API key.
2. Invoke the toolbar action and confirm missing setup produces guidance and zero AI requests.
3. Save settings through the real settings-page logic using a generated fake-only value, a changed endpoint, a changed model, and each of the three level labels.
4. Run the scan action against `technical-page.html`.
5. Assert every visible whole-word occurrence of the fake detection terms is underlined, while non-jargon text, `APIError`, hidden text, and extension UI remain unmarked.
6. Assert the visible code occurrence is underlined.
7. Click an underlined occurrence and assert the panel is positioned next to it and contains both the plain-language explanation and real-life comparison.
8. Assert the recorded explanation request contains the exact selected level label, changed model, and configured endpoint destination.
9. Assert the lookup is already in the glossary without activating **I know this**.
10. Open the glossary page and assert the word and explanation are displayed without a prior scan.
11. Repeat the lookup with a new fake explanation and assert one glossary entry contains the latest explanation.
12. Activate **I know this**, assert the current underline disappears immediately, scan `second-page.html`, and assert the known word remains un-underlined there.
13. Open Settings and Glossary through extension navigation without invoking a scan.
14. Run the complete failure matrix and assert readable errors plus unchanged glossary and known-word state.
15. Assert only the registered fake endpoint was called and no live request occurred.

`extension/tests/e2e/chrome-smoke.test.js` must use installed Chrome through Playwright’s Chrome channel and must not download a browser. It must:

1. Load `extension/extension/` as an unpacked extension.
2. Wait for the MV3 service worker and fail on a manifest or startup error.
3. Open the Settings and Glossary extension pages directly.
4. Confirm both pages load without a prior scan.
5. Write generated fake-only settings, known words, and glossary data to `chrome.storage.local`, reload the extension, and confirm the values remain.
6. Make no AI request and contact no live AI service.

### Commit gate

The second agent must continue from Part A’s commits and finish with at least one real, non-empty commit containing meaningful edge/error hardening, the acceptance and Chrome smoke tests, the final package scripts, regenerated artifact, and README. A documentation-only or test-only commit does not satisfy Part B.

## Acceptance-criteria mapping

| PRD criterion | Satisfying phase/part | Concrete check |
|---|---|---|
| 1. The manifest declares MV3, Chrome loads the unpacked extension without manifest errors, and a toolbar action is present. | Phase 1 / A and B | Part A manifest test checks MV3, action, service worker, options page, and declared files; Part B Chrome smoke loads `extension/extension/`, obtains the service worker, and opens both extension pages. |
| 2. A toolbar-triggered scan underlines every whole-word occurrence of fake-detected terms in rendered text while non-jargon and CSS-hidden text remain unmarked. | Phase 1 / B | The acceptance harness invokes the action against `technical-page.html` and asserts all eligible occurrences, including visible code, are wrapped while prose, `APIError`, and hidden text are not. |
| 3. A known word is omitted on every later scan in the same Chrome profile. | Phase 1 / A and B | Part A background test filters known terms before `UNDERLINE_JARGON`; Part B marks `api` known and rescans `second-page.html` with the same storage context. |
| 4. Clicking an underlined occurrence opens a small adjacent box containing an explanation and real-life comparison. | Phase 1 / A and B | Part A content test checks the panel contents and positioning inputs; Part B acceptance test clicks a wrapper and asserts both rendered fields and adjacency coordinates. |
| 5. The selected level is included in every subsequent explanation request using the exact chosen label. | Phase 1 / A and B | The fake request recorder captures the explanation prompt; tests assert the exact label for `very simple`, `simple`, and `normal`. |
| 6. The box contains the exact **I know this** control; activation records the word, removes its current underline immediately, and prevents underlining on another page. | Phase 1 / A and B | Part A asserts the exact label and successful removal behavior; Part B activates it and verifies storage, immediate removal, and omission on the second page. |
| 7. A successful lookup is saved without activating **I know this**, and the glossary page lists its word and explanation. | Phase 1 / A and B | Background tests assert automatic upsert; the acceptance test opens the glossary without a scan and finds the saved word and explanation. |
| 8. Repeated lookups of the same normalized word leave one glossary entry with the latest explanation. | Phase 1 / A and B | Storage unit tests and the acceptance test perform differently-cased repeated lookups and assert one record with the latest explanation. |
| 9. Settings offer exactly the three labels and three editable fields, with the specified fresh defaults. | Phase 1 / A and B | Settings tests inspect the select options and field values; the acceptance test loads fresh storage and asserts `simple`, the exact NVIDIA endpoint, and blank key/model. |
| 10. A changed endpoint, model, and level are used by the next fake AI request. | Phase 1 / A and B | The recorder asserts the changed request destination, body model, and exact level label after the settings save flow. |
| 11. Settings, API key, endpoint, model, known words, and glossary entries survive Chrome restart or extension reload. | Phase 1 / A and B | Storage tests verify local persistence; the Chrome smoke writes generated fake-only state, reloads the extension, and reads it back from local storage. |
| 12. The API key is stored only in browser-local storage and used to authenticate only the configured AI endpoint; no extension-owned or synchronization destination receives stored state. | Phase 1 / A and B | Storage tests assert only `chrome.storage.local`; AI tests assert the configured destination and credential use; static tests find no sync API, backend, analytics, or second network destination. |
| 13. AI failure, timeout, or malformed data shows a readable error, creates no incomplete glossary entry, and does not mark the word known. | Phase 1 / A and B | The Part B failure matrix covers HTTP, network, timeout, invalid JSON, missing fields, and wrong schemas, then asserts the UI error and unchanged local state. |
| 14. A missing API key or model shows setup guidance and sends no AI request. | Phase 1 / A and B | Unit and acceptance tests invoke scan and explanation with each field missing and assert readable guidance and zero fake-network calls. |
| 15. The documented test command succeeds without an API key, makes no live request, and covers detection, rendering, known-word suppression, glossary persistence, settings, and failure handling with fake responses. | Phase 1 / B | `npm test` runs build, unit, and e2e suites; the fake network rejects unregistered destinations and the acceptance suite covers every named flow. |
| 16. Glossary and Settings can each be opened through extension navigation without a scan first. | Phase 1 / A and B | Background tests invoke context-menu handlers without scanning; the Chrome smoke opens both pages directly before any scan. |

## Documentation sources

- None available; the supplied research report contains no documentation sources or URLs.

## Out of scope for this phase

- Automatic, continuous, background, or page-load scanning.
- Whole-page translation, summarization, rewriting, text-to-speech, or other features beyond explaining individual words.
- A maintained built-in jargon dictionary or fallback explanation when the AI service is unavailable.
- Manual glossary editing, deletion, clearing, search, filtering, import, or export.
- Accounts, a hosted application backend, a cloud database, cross-device synchronization, glossary sharing, analytics, telemetry, or tracking.
- Chrome extensions for other browsers, mobile applications, or native desktop applications.
- Chrome-restricted pages where content scripts cannot be injected, such as `chrome://` pages and the Chrome Web Store.
- A bundled or committed real API credential.
- Live AI calls as part of automated verification.
- A toolbar popup; the toolbar action itself performs the scan.
- Additional build phases; only the required third-pass review follows Phase 1 Part B.

## Spec assumptions

Gaps found while writing this spec were resolved as follows (nobody was asked):

- One build phase is sufficient for this bounded extension; the required third-agent review is not counted as a build phase.
- The toolbar action itself performs the scan through `chrome.action.onClicked`; it has no default popup.
- The glossary and settings pages are reachable through extension context-menu entries and links between the extension pages, without requiring a prior page scan.
- The canonical source will live under `extension/src/`, and `extension/extension/` will be the deterministic, committed Chrome-loadable build output.
- Production code will use dependency-free vanilla JavaScript and CSS; the background service worker and extension-page scripts may use ES modules, while the injected content script remains a self-contained classic script.
- The configured endpoint is an OpenAI-compatible base URL; requests append `/chat/completions`, and a trailing slash is removed before appending that path.
- The OpenAI-compatible response contract will use `choices[0].message.content`; detection content must be a JSON array of terms and explanation content must be a JSON object containing non-empty `explanation` and `comparison` strings.
- Detection terms and known words will be normalized as trimmed, lowercase single words; matching will be case-insensitive and whole-word rather than substring matching.
- Only the top document of the active tab will be scanned; visible code examples remain eligible, while form controls, editable values, extension UI, and CSS-hidden text are excluded.
- Underlining will use reversible wrapper elements with a dedicated class and normalized-word data attribute; removing the wrapper restores the original text.
- A successful explanation will be upserted into the glossary automatically before the content script renders it; there will be no separate manual glossary-save action.
- A glossary record will contain the display word, normalized word, explanation, comparison, selected level, and update timestamp; repeated normalized words update one record.
- The explanation level will affect explanation and comparison wording, not which terms qualify as jargon; every explanation prompt will contain the exact selected label.
- AI requests will time out after 15 seconds; detection input will be limited to 12,000 visible-text characters and explanation context to 400 characters.
- “Browser only” is implemented as browser-local persistence: the configured AI endpoint receives the API key for authentication and the request content needed to answer, while no extension-owned service or synchronization destination receives persisted state.
- Optional host access will be requested for the specific origin of a configured endpoint when the user saves non-empty AI settings; broad access will not be granted by default.
- The settings page will allow an empty API key or model name to be saved, but an AI-backed action will show setup guidance and make no request while either is missing.
- Runtime messages will use `{ok: true, data}` for success and `{ok: false, error: {code, message}}` for failure, with exactly one response per request.
- Automated tests will use an in-memory Chrome API mock and deterministic fake network responses; the documented test command will not require an API key or permit live network access.
- The final automated test command will be `npm test`; it will build the extension and run unit plus end-to-end tests.

## Implications

Second-order consequences found by an independent review of this spec. This section only adds to the spec; the locked PRD is unchanged.

### Additional acceptance criteria

S1. When local-storage quota is exhausted during a glossary upsert or known-word addition, the extension reports a readable STORAGE_ERROR, leaves all prior state unchanged, writes no partial record, and does not report the affected explanation or known-word operation as successful. _(data: The glossary grows without individual deletion, so the finite chrome.storage.local quota can eventually be exhausted; later successful AI responses may then be paid for but fail to save.)_
S2. The background authorizes every runtime message by sender context as specified; content-script senders are denied extension-page-only messages, extension-page senders are denied content-script-only messages, and rejected requests return PERMISSION_DENIED without revealing or changing stored data. _(security: If the background dispatcher trusts message names without checking sender context, a content script could request settings or mutate stored state and obtain the API key.)_
S3. The AI client rejects a redirect to an origin different from the configured endpoint before forwarding request content or credentials; the extension shows a readable AI_NETWORK_ERROR and leaves glossary and known-word state unchanged. _(security: Default fetch redirect handling could resend visible page content to a different origin, and a mistaken or hostile endpoint could redirect the authenticated request elsewhere.)_
S4. The API-key input is rendered as a masked password control, and no settings status, error message, glossary page, injected page UI, or test output displays the API key. _(security: If the API-key field is rendered as ordinary text, the credential is exposed through shoulder-surfing, screenshots, or copied page content.)_
S5. Every underlined occurrence is keyboard focusable, has a visible focus indicator, and opens the explanation panel with Enter or Space without requiring a pointer. _(user-impact: A span-only click interaction excludes keyboard and assistive-technology users from opening explanations.)_
S6. While a detection request for a tab is pending, additional toolbar clicks issue no additional provider requests and do not race the underline update; the pending scan is reused or the extra click is ignored. _(cost: Every completed scan or lookup can incur provider charges, and rapid toolbar clicks without an in-flight guard can launch parallel billable detection requests and race underline updates.)_
S7. Installing the locked dependencies downloads no browser binary, and npm test uses only an already-installed Chrome; when Chrome is unavailable, it exits nonzero with an explicit prerequisite message and does not attempt a download. _(maintenance: The final test command depends on a locally installed Chrome, so contributor and CI environments without Chrome can fail, while adding a conventional Playwright dependency can unexpectedly download browser binaries.)_

### Explicitly out of scope

- Encryption-at-rest, operating-system keychain integration, and protection from malware or another local user who can read the Chrome profile are out of scope; chrome.storage.local is not a secret vault. _(security)_
- Enforcing HTTPS, redacting page content, PII or secret filtering, endpoint trust checks, and confidentiality guarantees for content sent to the configured AI service are out of scope; users are responsible for endpoint trust and transport security. _(security)_
- Scanning beyond the first 12,000 eligible visible characters, chunked rescans of long pages, and matching multi-word jargon phrases are out of scope. _(user-impact)_
- The extension does not guarantee that AI detection is accurate or that explanations and comparisons are factually correct or beginner-appropriate; confidence indicators and fallback answers are out of scope. _(user-impact)_
