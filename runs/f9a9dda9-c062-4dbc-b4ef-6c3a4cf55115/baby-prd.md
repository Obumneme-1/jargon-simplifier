# Baby PRD -- Building a Manifest V3 Chrome extension for browser-local AI-assisted jargon detection, explanations, known-word tracking, and glossary history

## TL;DR
- A Chrome extension will underline technical terms on the page and show a beginner-friendly explanation when a term is clicked.
- The explanation box will also give a real-life comparison and an 'I know this' button.
- Known terms will stop being underlined everywhere, and every term the user looks up will appear in a local glossary.
- Settings will choose the explanation level and AI service details, defaulting the endpoint to NVIDIA; automated tests will use fake AI replies so no real key is needed.

## Baby PRD

### Problem
Complete beginners often encounter unexplained technical terms in documentation, lose track of unfamiliar words, and lack a private place to revisit what they have learned.

### Users / who it's for
Complete beginners reading technical documentation in Chrome who want plain-language explanations and a local record of words they have looked up.

### In scope
- Create a Chrome extension using Manifest V3.
- Make the extension's toolbar action, when clicked on a page, scan the page's visible text for technical jargon and underline matching words.
- Make each underlined word clickable so a small box opens next to it with a plain-language explanation and a real-life comparison.
- Put an 'I know this' button in the explanation box; words marked known must not be underlined on any page.
- Provide a glossary page that can be opened from the extension; save every word the user looks up and display its word and explanation.
- Provide a settings page with level choices named 'very simple', 'simple', and 'normal', plus fields for an AI API key, endpoint URL, and model name.
- Support any OpenAI-compatible service and initialize the endpoint URL to 'https://integrate.api.nvidia.com/v1'.
- Keep all saved data and the API key in browser-local storage without an extension-owned backend or synchronization service.
- Include automated tests that substitute fake AI responses and run without a real API key.

### Out of scope
- Automatic or continuous highlighting without the user clicking the extension button.
- Accounts, a hosted backend, a cloud database, cross-device synchronization, or sharing a glossary with other users.
- Chrome extensions for other browsers, mobile applications, or native desktop applications.

### Acceptance criteria
1. The extension manifest declares Manifest V3 and Chrome loads the extension without manifest errors.
2. Clicking the extension's toolbar action on a fixture page starts a scan of that page.
3. Using a fake AI detection response, the scan underlines the returned technical terms in the page's visible text while leaving hidden text and non-jargon text unmarked.
4. Clicking any underlined occurrence opens a small box adjacent to that occurrence containing both a plain-language explanation and a real-life comparison.
5. The explanation box contains a control labeled exactly 'I know this'; after it is activated, the word is removed from underlining on the current page and is omitted from underlining on every other page in the same browser profile.
6. Each word whose explanation box is opened is saved to the glossary even if 'I know this' is not pressed, and the glossary page can be opened from the extension and displays each saved word and its explanation.
7. The settings page offers the choices 'very simple', 'simple', and 'normal' and editable fields for API key, endpoint URL, and model name; the endpoint field initially contains 'https://integrate.api.nvidia.com/v1'.
8. The selected level is included in subsequent explanation requests.
9. Changing the endpoint URL and model name causes subsequent AI requests to use those configured values.
10. After an extension reload, the selected level, API key, endpoint URL, model name, known words, and glossary entries remain available from extension-local browser storage, and no extension-owned server or cloud-sync destination receives that saved state.
11. A failed, timed-out, or malformed AI response produces a visible error, does not create an incomplete glossary entry, and does not mark the word known.
12. The automated test suite runs with no API key configured and no live AI request, uses deterministic fake responses, and exits successfully.

### Constraints
- Target Chrome with a Manifest V3 extension.
- Integrate with an OpenAI-compatible AI service using a configurable endpoint URL and model name.
- Use 'https://integrate.api.nvidia.com/v1' as the initial endpoint URL.
- Provide only the three explanation levels named 'very simple', 'simple', and 'normal'.
- Persist all saved data and the API key in the browser only; do not add an application backend or cloud synchronization.
- Do not hard-code an API key in source code.
- Automated tests must use fake AI responses and must not require a real key or live AI service.

### Research plan
- Topic: Building a Manifest V3 Chrome extension for browser-local AI-assisted jargon detection, explanations, known-word tracking, and glossary history
- Time range: last 3 years
- Items:
  1. manifest-v3-extension-shell | Manifest V3 extension shell | Which Manifest V3 declarations, toolbar-action behavior, extension-page URLs, and local packaging requirements are needed for the extension to load and run in Chrome? | modules: general-web
  2. popup-options-and-glossary-pages | Extension user-interface pages | How should the toolbar popup, glossary page, and options page be structured and communicate so users can scan, review saved words, and change settings? | modules: general-web
  3. visible-text-jargon-detection | Visible-text jargon detection and underlining | How can a content script find rendered word nodes, exclude hidden text, request technical-term detections, and underline terms without changing the underlying page content? | modules: general-web, stackoverflow
  4. local-storage-and-cross-page-state | Browser-local persistence and shared state | How can the API key, settings, known words, and glossary be stored locally and updated across extension pages and content scripts without remote persistence? | modules: general-web, github-debug
  5. openai-compatible-api-client | OpenAI-compatible API integration | What JSON request and response conventions, authentication headers, model parameter, prompt structure, timeout handling, and error states are needed to support configurable OpenAI-compatible services? | modules: general-web, stackoverflow
  6. nvidia-endpoint-integration | NVIDIA default endpoint integration | What authentication and request conventions apply to NVIDIA's OpenAI-compatible endpoint, and which service-specific behavior must remain configurable? | modules: general-web
  7. fake-ai-test-strategy | Credential-free automated testing | How should the AI adapter be mocked with deterministic fake responses to test detection, explanation rendering, known-word suppression, glossary persistence, settings, and failure handling without network credentials? | modules: general-web, github-debug, stackoverflow
- Official docs to read:
  - Chrome Extensions Manifest V3
  - Chrome Extensions action API
  - Chrome Extensions content scripts
  - Chrome Extensions storage API
  - Chrome Extensions messaging
  - Chrome Extensions options page
  - Chrome Extensions extension pages
  - Chrome Extensions testing
  - OpenAI API Chat Completions
  - NVIDIA API
- Academic searches:
  - (none)
- Prior-art searches:
  - GitHub Chrome extension Manifest V3 AI technical term explanation content script glossary
  - GitHub OpenAI-compatible Chrome extension local storage known words popup options page

## Assumptions
- [risky] The configured OpenAI-compatible service will identify technical jargon and generate both the plain-language explanation and the real-life comparison; the MVP will not include a separate built-in jargon dictionary.
- [risky] The AI integration will use an OpenAI chat-completions-style JSON request and parse a text response, while keeping the endpoint and model configurable.
- [risky] Browser-local persistence will use Chrome's extension-local storage API, specifically the local rather than synchronized storage area.
- [risky] To generate an explanation, the extension will transmit the selected word, minimal surrounding context, and API key to the configured AI endpoint; no extension-owned analytics or external persistence of saved state will be added.
- [risky] If the API key or model is missing, the extension will show setup guidance and avoid making an AI request; failed or malformed AI responses will show a visible error and will not save an incomplete entry or mark the word known.
- [risky] The first release is limited to the Chrome extension environment; other browsers, mobile applications, and native applications are excluded.
- [risky] The supplied NVIDIA endpoint URL could not be opened in this intake environment, so no NVIDIA-specific model names, authentication headers, limits, or response schemas will be assumed; the URL itself will be used exactly as supplied.
- [safe] The level setting will control the wording and detail of explanations and comparisons but not which words count as jargon; the initial level will be 'simple'.
- [safe] A word will be recorded in the glossary when its explanation box is opened, and repeated lookups of the same word will update one glossary entry rather than create duplicates.
- [safe] Jargon matching and known-word checks will be case-insensitive and tolerate surrounding punctuation.
- [safe] Underlining will be a visual DOM treatment that leaves the underlying page text unchanged and does not prevent normal text selection.
- [safe] Marking a word known will immediately remove existing underlining for that word in extension-managed open pages and prevent later scans from underlining it.
- [safe] No model name will be preselected because none was specified; the user must enter one before AI-backed detection and explanations can run.
- [safe] Automated tests will mock the AI adapter at its network boundary and cover the core detection, explanation, known-word, glossary, settings, and error-handling flows.

## Original request (authoritative)

The person's own words, unedited. Where anything above differs from this, this request wins.

> Build a Chrome extension (Manifest V3) that helps a complete beginner read technical documentation. When I click the extension button on a page, it finds technical jargon words in the visible text and underlines them. When I click an underlined word, a small box appears next to it with a plain-language explanation and a real-life comparison. The box has an 'I know this' button: words I mark as known are no longer underlined on any page. Every word I look up is saved to a glossary page I can open from the extension, showing the word and its explanation. A settings page lets me choose my level (very simple, simple, normal) and enter an AI API key, an endpoint URL and a model name for any OpenAI-compatible service, with NVIDIA's endpoint (https://integrate.api.nvidia.com/v1) as the default. All saved data and the key stay in the browser only. Include automated tests that use fake AI responses, so no real key is needed.
