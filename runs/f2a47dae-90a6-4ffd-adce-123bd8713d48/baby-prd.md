# Baby PRD -- Building a browser-local Manifest V3 Chrome extension for AI-assisted jargon detection, beginner explanations, known-word tracking, and glossary history

## TL;DR
- A Chrome add-on will underline unfamiliar technical words on a page after you click its button.
- Click an underlined word to see a simple meaning and an everyday comparison in a small box beside it.
- You can mark a word 'I know this' so it stops being underlined, while every lookup builds a glossary kept in your browser.
- A settings page lets you choose the language level and enter details for your preferred AI service, starting with NVIDIA's address.
- Automated checks use pretend AI answers, so the extension can be tested without a real API key.

## Baby PRD

### Problem
Complete beginners reading technical documentation often get stopped by unfamiliar words, have to leave the page to understand them, and lose track of terms they have already learned.

### Users / who it's for
Complete beginners reading technical documentation in Chrome who want plain-language explanations, familiar comparisons, and a local record of the words they look up.

### In scope
- Build a Chrome extension using Manifest V3.
- When the user clicks the extension button on a page, scan that page's visible text for technical jargon and underline the detected words.
- Use the configured OpenAI-compatible service to identify jargon and generate explanations and real-life comparisons.
- Make each underlined word clickable so a small box opens next to it with a plain-language explanation and a real-life comparison.
- Include a button labeled exactly 'I know this' in the explanation box; words marked known must not be underlined on any page.
- Save every successfully explained lookup to a glossary page that can be opened from the extension and displays each saved word and its explanation.
- Provide a settings page with the choices 'very simple', 'simple', and 'normal' and editable fields for an AI API key, endpoint URL, and model name.
- Support any OpenAI-compatible service and initialize the endpoint URL field to 'https://integrate.api.nvidia.com/v1'.
- Keep all saved data and the API key in browser-local storage only, without an extension-owned backend or synchronization service.
- Include automated tests that use deterministic fake AI responses and require no real API key or live AI service.

### Out of scope
- Automatic or continuous highlighting without the user clicking the extension button.
- Accounts, a hosted application backend, a cloud database, cross-device synchronization, or sharing a glossary with other users.
- Chrome extensions for other browsers, mobile applications, or native desktop applications.
- Whole-page translation, summarization, rewriting, text-to-speech, or other features beyond explaining individual words.
- Manual editing or deleting glossary entries.
- A separately maintained built-in jargon dictionary or fallback explanations when the AI service is unavailable.
- Chrome-restricted pages where extensions cannot inject scripts, such as chrome:// pages and the Chrome Web Store.

### Acceptance criteria
1. The extension's manifest file declares manifest_version 3, Chrome loads the unpacked extension without manifest errors, and a toolbar action is present.
2. On a deterministic fixture page, clicking the extension button starts a scan and visibly underlines every whole-word occurrence of the technical terms returned by the fake AI detection response in rendered text, while non-jargon text and CSS-hidden text remain unmarked.
3. A word already marked known is omitted from underlining on every later scan in the same Chrome profile.
4. Clicking an underlined occurrence opens a small box positioned next to that occurrence, and the box contains both a plain-language explanation and a real-life comparison for the clicked word.
5. A fake AI request recorder shows that the selected level is included in each subsequent explanation request using the exact chosen label.
6. The explanation box contains a control labeled exactly 'I know this'; activating it records the word as known, removes its existing extension underline immediately, and prevents that word from being underlined on a different page in the same Chrome profile.
7. After a successful explanation is displayed, the lookup is saved even when 'I know this' is not activated, and the extension-provided glossary page lists the saved word and explanation.
8. Repeated lookups of the same normalized word leave one glossary entry containing the latest explanation.
9. The settings page offers exactly 'very simple', 'simple', and 'normal' and editable fields for API key, endpoint URL, and model name; a fresh installation displays 'https://integrate.api.nvidia.com/v1' in the endpoint URL field and starts with level 'simple', a blank API key, and a blank model name.
10. After a changed endpoint URL, model name, and level are saved, the next fake AI request uses those exact values.
11. After Chrome restarts or the extension reloads, the level, API key, endpoint URL, model name, known words, and glossary entries remain available from extension-local browser storage.
12. The API key is stored only in browser-local extension storage and is sent only to the configured AI endpoint for authentication; no extension-owned service or synchronization destination receives the stored key, glossary, settings, or known words.
13. If an AI request fails, times out, or returns malformed data, the extension shows a readable error, creates no incomplete glossary entry, and does not mark the word known.
14. If the API key or model name is missing, an AI-backed action shows setup guidance and sends no AI request.
15. Running the documented automated test command exits successfully with no API key configured, makes no live AI request, and covers detection, explanation rendering, known-word suppression, glossary persistence, settings, and failure handling using deterministic fake responses.
16. The glossary and settings pages can each be opened through extension-provided navigation without requiring a page scan first.

### Constraints
- Target Chrome with a Manifest V3 extension.
- Integrate with an OpenAI-compatible service through a configurable API key, endpoint URL, and model name.
- Use 'https://integrate.api.nvidia.com/v1' as the initial endpoint URL.
- Provide only the three explanation levels named 'very simple', 'simple', and 'normal'.
- Persist the API key, settings, known words, and glossary entries in browser-local storage only; do not add an application backend or cloud synchronization.
- Do not hard-code an API key in source code.
- Automated tests must use fake AI responses and must not require a real key or live AI service.
- Jargon scanning is initiated by the user clicking the extension button.

### Research plan
- Topic: Building a browser-local Manifest V3 Chrome extension for AI-assisted jargon detection, beginner explanations, known-word tracking, and glossary history
- Time range: last 3 years
- Items:
  1. mv3-extension-shell-and-action | Manifest V3 extension shell and toolbar action | Which Manifest V3 declarations, toolbar-action behavior, service-worker lifecycle, and page-script injection permissions are required for the extension to load and scan the active page? | modules: general-web
  2. extension-pages-and-navigation | Glossary and settings extension pages | How should internal extension pages for the glossary and settings be structured and reached while preserving the toolbar button's primary scan behavior? | modules: general-web
  3. visible-text-detection-and-annotation | Visible-text extraction and jargon underlining | How can the extension identify rendered word nodes, exclude hidden text, match returned terms as whole words, and add reversible underlines without corrupting page text or selection? | modules: general-web, stackoverflow
  4. local-storage-and-cross-page-state | Browser-local persistence and cross-page state | How should settings, the API key, known words, and glossary entries be stored locally, synchronized between extension contexts and tabs, and isolated from page scripts? | modules: general-web, github-debug
  5. openai-compatible-api-client | OpenAI-compatible API client | What request path, JSON shape, authorization header, model field, and response schema should the client use so a user-configured OpenAI-compatible endpoint works reliably, including timeout, cancellation, and malformed-response handling? | modules: general-web, stackoverflow
  6. nvidia-endpoint-integration | NVIDIA default endpoint integration | Which authentication, request, model-selection, limit, and response conventions apply to NVIDIA's OpenAI-compatible endpoint, and which behavior must remain user-configurable? | modules: general-web
  7. beginner-explanation-prompting | Level-aware explanation and comparison prompting | How should prompts request jargon detections, plain-language explanations, and real-life comparisons at the selected levels while producing a structure the extension can validate and parse deterministically? | modules: general-web
  8. fake-ai-extension-testing | Credential-free extension testing | Which unit and integration patterns can fake the AI network boundary and Chrome APIs to test detection, explanation rendering, known-word suppression, glossary persistence, settings, and failures without a live endpoint? | modules: general-web, github-debug, stackoverflow
- Official docs to read:
  - Chrome Extensions Manifest V3
  - Chrome Extensions action API
  - Chrome Extensions scripting API
  - Chrome Extensions content scripts
  - Chrome Extensions storage API
  - Chrome Extensions messaging API
  - Chrome Extensions extension pages
  - Chrome Extensions options page
  - Chrome Extensions permissions API
  - Chrome Extensions host permissions
  - Chrome Extensions testing
  - OpenAI API Chat Completions
  - OpenAI API authentication
  - NVIDIA API
  - MDN Web Docs DOM API
- Academic searches:
  - (none)
- Prior-art searches:
  - github chrome extension manifest v3 highlight technical jargon plain language tooltip
  - github chrome extension openai compatible api glossary known words local storage
  - github chrome extension mock openai compatible fetch deterministic tests

## Assumptions
- [risky] The configured OpenAI-compatible service will both identify jargon during a toolbar-triggered scan and generate each explanation and real-life comparison; the first release will not ship or maintain a built-in jargon dictionary.
- [risky] Chrome's extension-local storage will be the persistence layer for glossary entries, known words, settings, and the API key, rather than synchronized storage.
- [risky] Browser-only will be interpreted as local persistence rather than zero transmission: the configured AI endpoint necessarily receives the API key and request content needed to answer, visible page text may be sent during detection, and the selected word with minimal context may be sent during lookup; no analytics or other external persistence will be added.
- [risky] The API key and model name will initially be empty, and the extension will show setup guidance rather than make an AI request until the user supplies both.
- [risky] A repeated lookup of the same normalized word will update one glossary entry with its latest explanation rather than create duplicates, and marking a word known will not delete its glossary entry.
- [risky] AI requests will be made from the extension's trusted background context, and Chrome host permissions will be obtained as needed for each configured endpoint origin rather than exposing the key to page scripts or granting blanket access to every site.
- [risky] The first release will exclude automatic or continuous scanning, whole-page rewriting or translation, manual glossary editing, accounts, cross-device synchronization, other browsers, mobile apps, native apps, and a maintained offline jargon dictionary because these were not requested.
- [risky] The supplied NVIDIA URL, https://integrate.api.nvidia.com/v1, could not be opened in this intake environment, so NVIDIA-specific authentication details, model names, limits, and response schemas must be verified during research; the URL itself will be used exactly as supplied.
- [safe] The selected level will control the wording and amount of detail in explanations and comparisons rather than which words count as jargon; the initial level will be 'simple'.
- [safe] Jargon matching and known-word checks will be case-insensitive and match whole words despite surrounding punctuation.
- [safe] Only rendered text will be scanned; text hidden by page styling, editable form values, and browser-restricted pages will not be processed, while rendered code examples remain eligible because they are visible.
- [safe] Underlining will use a reversible DOM or CSS treatment that preserves the original text, selection, and visible page content.
- [safe] Failed, timed-out, non-success, or malformed AI responses will show a readable error and will not create a partial glossary entry or mark a word known.
- [safe] The toolbar button's primary click will remain the scan trigger, while separate extension pages for the glossary and settings will be reachable through extension-provided navigation.
- [safe] Automated tests will fake the AI response at the network boundary and cover the core detection, explanation, known-word, glossary, settings, and error flows without live calls.

## Original request (authoritative)

The person's own words, unedited. Where anything above differs from this, this request wins.

> Build a Chrome extension (Manifest V3) that helps a complete beginner read technical documentation. When I click the extension button on a page, it finds technical jargon words in the visible text and underlines them. When I click an underlined word, a small box appears next to it with a plain-language explanation and a real-life comparison. The box has an 'I know this' button: words I mark as known are no longer underlined on any page. Every word I look up is saved to a glossary page I can open from the extension, showing the word and its explanation. A settings page lets me choose my level (very simple, simple, normal) and enter an AI API key, an endpoint URL and a model name for any OpenAI-compatible service, with NVIDIA's endpoint (https://integrate.api.nvidia.com/v1) as the default. All saved data and the key stay in the browser only. Include automated tests that use fake AI responses, so no real key is needed.
