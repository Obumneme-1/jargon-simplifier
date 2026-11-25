# Baby PRD -- Rebuilding a Chrome Manifest V3 extension with a background-only NVIDIA Nemotron API boundary and classic content scripts

## TL;DR
- A rebuilt Chrome extension will be produced in extension/extension/ while keeping the existing jargon-simplification experience.
- All AI traffic will go through the background worker to NVIDIA's nemotron-3-ultra model, use temperature 0.3, and return one predictable success or error reply.
- The interface will use a clean three-color theme, and content scripts will contain neither inline code nor module-based imports.
- The rebuild is ready when Chrome loads it, inspection confirms the required permissions and request boundaries, and both successful and failed actions return the promised reply shape.

## Baby PRD

### Problem
The Jargon Simplifier must be rebuilt as a predictable Chrome Manifest V3 extension so its browser access, AI traffic, message replies, model usage, and script packaging are controlled and verifiable without regressing the beginner explanation flow.

### Users / who it's for
Beginners and other non-experts reading technical documentation in Chrome who want unfamiliar terms highlighted and explained in plain language.

### In scope
- Rebuild the extension as a loadable Chrome Manifest V3 extension in extension/extension/.
- Retain the existing core flow: scan a page for technical jargon, underline matches, show a plain-language explanation and real-life comparison when a match is clicked, save lookups in a local glossary, and track words marked as known.
- Declare the manifest permissions exactly as ["storage", "activeTab", "scripting"].
- Declare host permissions for the NVIDIA API and <all_urls>.
- Place every production fetch call in extension/extension/background/background.js and route network work from other extension contexts through runtime messages.
- Make every runtime message listener return true and always invoke sendResponse, including validation failures, unknown message types, and exceptions.
- Return successful message responses as {ok: true, data} and failed message responses as {ok: false, error}.
- Call the NVIDIA API with model nemotron-3-ultra and temperature 0.3.
- Retain browser-local storage for settings, known terms, glossary records, and the API key.
- Apply a minimalist visual design using #F8FAFC, #1E293B, and #0F766E.
- Load all extension-page JavaScript from external files with no inline scripts.
- Ship content scripts as classic scripts with no ES module syntax.

### Out of scope
- Production network requests from content scripts, popup pages, settings pages, glossary pages, or welcome pages.
- Inline JavaScript in extension HTML.
- ES module syntax or module loading for content scripts.
- Alternative AI providers, endpoints, or models in this rebuild.
- A hosted backend, account system, cloud persistence, or cross-device synchronization.
- New product capabilities beyond the retained Jargon Simplifier behavior.

### Acceptance criteria
1. Chrome loads the unpacked extension from extension/extension/ without manifest errors, and the loaded manifest reports manifest_version as 3.
2. The manifest permissions array equals ["storage", "activeTab", "scripting"].
3. The manifest host_permissions array contains <all_urls> and one NVIDIA API URL pattern, with no additional host-permission entries.
4. A source scan of production JavaScript under extension/extension finds every fetch invocation in background/background.js and none in any other production file.
5. A runtime network trace triggered by an extension action shows the outgoing request originates from the extension background service-worker context rather than a content-script or extension-page context.
6. Invoking each supported runtime message through a mocked chrome.runtime.onMessage listener returns true from the listener.
7. Every tested message path invokes sendResponse exactly once, including successful requests, invalid requests, unknown message types, and thrown exceptions.
8. Every successful response is exactly {ok: true, data}, and every failed response is exactly {ok: false, error}.
9. An unknown message type produces {ok: false, error} rather than leaving the requesting channel unresolved.
10. A mocked NVIDIA request body contains model set to nemotron-3-ultra and temperature set to 0.3.
11. A forced network failure, timeout, or malformed model response produces {ok: false, error} and leaves no requesting message promise pending.
12. No extension HTML file contains an inline script block or an inline JavaScript event-handler attribute, and all page JavaScript is loaded from external files.
13. Every file executed as a content script under extension/extension contains no import, export, or dynamic import syntax and is not registered as a module.
14. The rebuilt stylesheets contain #F8FAFC, #1E293B, and #0F766E, and the main extension views visibly use all three colors.
15. On a fixture technical page, the user can scan for jargon, see matching terms underlined, open an explanation containing plain language and a real-life comparison, save the lookup to the glossary, and prevent a known term from being highlighted again.
16. Settings, known terms, glossary records, and the API key remain available after the extension is reloaded and are stored through chrome.storage.local rather than a remote synchronization service.
17. The rebuild can be verified with static inspection and mocked NVIDIA responses without requiring a live API key.

### Constraints
- The final loadable extension must be produced at extension/extension/.
- The target platform is Chrome using Manifest V3.
- Manifest permissions must remain limited to storage, activeTab, and scripting.
- Host permissions must cover the NVIDIA API and <all_urls>.
- All production fetch calls must be located in background/background.js.
- Runtime messages must use the {ok: true, data} and {ok: false, error} response contract, and listeners must return true and always send a response.
- The NVIDIA request must use nemotron-3-ultra with temperature 0.3.
- The required design colors are #F8FAFC, #1E293B, and #0F766E.
- Inline scripts are prohibited.
- Content scripts must not use ES modules.

### Research plan
- Topic: Rebuilding a Chrome Manifest V3 extension with a background-only NVIDIA Nemotron API boundary and classic content scripts
- Time range: last 3 years (2023–2026)
- Items:
  1. mv3-extension-packaging | Manifest V3 extension packaging | Which manifest version, directory layout, background service-worker declaration, action setup, and unpacked-loading rules are required for the rebuilt extension/extension/ artifact to load in Chrome? | modules: general-web
  2. chrome-permissions-and-host-access | Chrome permissions and host access | How should storage, activeTab, and scripting permissions be declared alongside the NVIDIA API host pattern and <all_urls>, and what browser behavior does each permission enable? | modules: general-web
  3. async-runtime-messaging | Asynchronous runtime messaging | What is the correct lifecycle for a chrome.runtime.onMessage listener that returns true, calls sendResponse exactly once on every path, and uses consistent success and error envelopes? | modules: general-web, stackoverflow
  4. background-only-fetch-boundary | Background-only network boundary | How can all production fetch calls be confined to the service worker while satisfying extension content-security policy, host-permission, authentication, timeout, and error-handling requirements? | modules: general-web, stackoverflow
  5. nvidia-nemotron-integration | NVIDIA Nemotron API integration | Which NVIDIA API endpoint, authentication method, request schema, model identifier, response schema, and error conventions apply to nemotron-3-ultra with temperature 0.3? | modules: general-web
  6. classic-content-script-packaging | Classic content-script packaging | How should scripts be injected or registered as classic content scripts so the shipped content code has no inline JavaScript and no ES module imports or exports? | modules: general-web
  7. local-storage-and-extension-ui | Local storage and extension interface | How should settings, API credentials, known terms, and glossary records be persisted with chrome.storage.local while the popup, settings, glossary, welcome, and injected interfaces share data and use the required color palette? | modules: general-web
  8. rebuild-verification | Rebuild verification | Which static, mocked-runtime, and network-trace checks can prove the final directory loads, the manifest permissions are exact, fetch calls occur only in the background, every listener responds, and the NVIDIA request uses the required model and temperature? | modules: github-debug, stackoverflow
- Official docs to read:
  - Chrome Extensions Manifest V3
  - Chrome Extensions Manifest File Format
  - Chrome Extensions Permissions
  - Chrome Extensions Host Permissions
  - Chrome Extensions activeTab Permission
  - Chrome Extensions scripting API
  - Chrome Extensions storage API
  - Chrome Extensions Service Workers
  - Chrome Extensions Messaging
  - Chrome Extensions Content Scripts
  - Chrome Extensions Extension Pages
  - Chrome Extensions action API
  - Chrome Extensions options page
  - Chrome Extensions Content Security Policy
  - Chrome Extensions Testing
  - NVIDIA API
  - NVIDIA Nemotron 3 Ultra
  - OpenAI API Chat Completions
  - OpenAI API Authentication
  - MDN Web Docs Fetch API
  - MDN Web Docs JavaScript
  - MDN Web Docs JavaScript Modules
  - MDN Web Docs HTML Script
  - MDN Web Docs CSS
- Academic searches:
  - (none)
- Prior-art searches:
  - github Chrome Manifest V3 extension NVIDIA API background service worker async sendResponse response envelope
  - github Chrome extension classic content script no inline scripts activeTab scripting storage
  - github Chrome extension NVIDIA Nemotron nemotron-3-ultra client

## Assumptions
- [risky] The rebuild retains the current Jargon Simplifier behavior: scanning visible page text for jargon, underlining matches, showing plain-language explanations and real-life comparisons, saving lookups to a glossary, tracking known words, and providing settings.
- [risky] extension/extension/ is the final loadable artifact, while extension/src/ and its build script are implementation inputs that may also be changed to produce that artifact.
- [risky] The phrase "NVIDIA API" means NVIDIA's OpenAI-compatible service at https://integrate.api.nvidia.com/v1, with a host permission of https://integrate.api.nvidia.com/*.
- [risky] The NVIDIA request uses OpenAI-style chat-completions JSON with model, messages, and temperature fields, bearer authentication, and a user-supplied API key.
- [risky] The API key, settings, known terms, and glossary records remain in chrome.storage.local; no extension-owned backend or synchronization service is introduced.
- [risky] Jargon scanning sends visible page text to NVIDIA, while an individual lookup sends the selected term and surrounding context, matching the existing product behavior.
- [risky] Alternative AI providers, configurable endpoints, and models other than nemotron-3-ultra are excluded from this rebuild because the request specifically names NVIDIA and that model.
- [risky] The color mapping is #F8FAFC for the primary light background, #1E293B for primary text and dark surfaces, and #0F766E for actions and accents, applied to the main extension UI and injected content UI.
- [risky] The message-listener requirement is applied to every runtime onMessage listener retained in the rebuild, including any content-script listener.
- [risky] The fetch-location rule governs production code, so test files may stub fetch without violating the background-only network boundary.
- [risky] Verification will use static source and manifest inspection plus mocked NVIDIA requests, so no live API credential is needed.
- [safe] In the response contract, data is the successful operation payload, error is a human-readable failure string, and each accepted message receives exactly one response.
- [safe] The no-inline-script rule covers inline script blocks and inline JavaScript event-handler attributes in all extension HTML, and it does not prohibit ES modules in the background service worker.
- [safe] The no-ES-module rule applies to content scripts as shipped under extension/extension/; source-level bundling is acceptable only when it produces a classic self-contained content script.

## Original request (authoritative)

The person's own words, unedited. Where anything above differs from this, this request wins.

> Rebuild Chrome MV3 extension at extension/extension/ with: manifest permissions [storage,activeTab,scripting], host_permissions [nvidia api, <all_urls>]; all fetch in background.js only; message listener returns true, always sendResponse; standardized {ok:true,data} / {ok:false,error}; NVIDIA API with nemotron-3-ultra, temp 0.3; minimalist design #F8FAFC/#1E293B/#0F766E; no inline scripts, no ES modules in content scripts
