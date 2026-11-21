# Baby PRD -- Building a Chrome Manifest V3 extension with AI-generated jargon explanations for beginners

## TL;DR
- A Chrome extension that, when you click its button on a page, underlines technical jargon words in the visible text.
- Clicking an underlined word opens a small box next to it with a plain-language explanation and a real-life comparison.
- Words you click have an 'I know this' button; marked words stop being underlined on every page, and every looked-up word is saved to a glossary you can open from the extension.
- A settings page lets you pick your level (very simple, simple, normal) and enter an OpenAI-compatible API key, endpoint URL and model name, with NVIDIA's endpoint as the default.
- All your data and the key stay in the browser; automated tests use fake AI responses so no real key is needed.

## Baby PRD

### Problem
A complete beginner reads technical documentation but cannot understand the jargon, and there is no lightweight tool that highlights jargon on a page and explains it in plain language with real-life comparisons.

### Users / who it's for
Complete beginners (and learners) reading technical documentation who want to follow along without getting stuck on technical terms.

### In scope
- Manifest V3 Chrome extension with a toolbar button that, when clicked on a page, detects and underlines technical jargon words in the visible text.
- Clicking an underlined word shows a small box next to it with a plain-language explanation of the word and a real-life comparison of it.
- The box has an 'I know this' button; marked words are no longer underlined on any page.
- Every word the user looks up is saved to a glossary page showing the word and its explanation; the page is openable from the extension.
- Settings page: choose level from 'very simple', 'simple', 'normal'; enter API key, endpoint URL and model name for any OpenAI-compatible service; default endpoint is https://integrate.api.nvidia.com/v1.
- All saved data and the API key are stored in the browser only.
- Automated tests are included that use fake AI responses, so no real API key is needed.

### Out of scope
- No automatic highlighting while typing or without clicking the button.
- No translation, text-to-speech or other features beyond the explanations described.
- No account sync or cloud storage; everything is browser-local.
- No support for non-Chrome browsers.
- No editing of saved glossary entries after they are created.

### Acceptance criteria
1. After clicking the toolbar button on a page, every detected technical jargon word in the visible text is visually underlined.
2. Clicking an underlined word opens a small box next to the word showing a plain-language explanation of the term and a real-life comparison of it.
3. Clicking 'I know this' makes the word stop being underlined on subsequent pages.
4. The glossary page, opened from the extension, lists every word the user has looked up, each with its word and explanation.
5. The settings page provides a level selector with the values 'very simple', 'simple' and 'normal', and the default endpoint is shown as https://integrate.api.nvidia.com/v1.
6. Entering an invalid endpoint URL is flagged or normalized by the settings page.
7. Saved settings (level, API key, endpoint, model) persist after reopening the settings page.
8. The automated test suite passes using fake AI responses and does not require any real API key or network endpoint.
9. The API key and saved data can be verified to live only in browser storage, not sent to a server.

### Constraints
- Manifest V3 Chrome extension: background service worker, page-annotation content script, and extension pages for settings and glossary.
- Default endpoint is https://integrate.api.nvidia.com/v1.
- Level values are fixed: 'very simple', 'simple', 'normal'.
- Storage is browser-only via chrome.storage.local; glossary entries, known words and settings are saved locally.
- AI calls go to the user-configured OpenAI-compatible endpoint; tests use fake responses and no real key.

### Research plan
- Topic: Building a Chrome Manifest V3 extension with AI-generated jargon explanations for beginners
- Time range: last 3 years
- Items:
  1. chrome-mv3-foundation | Chrome Manifest V3 extension basics | Service worker lifecycle, toolbar action, content scripts, chrome.storage and message passing needed to annotate a page's text | modules: general-web
  2. chrome-storage-local | chrome.storage.local for browser-only persistence | How to persist glossary entries, known words, settings and the API key locally without any server | modules: general-web
  3. jargon-detection-strategy | How to detect technical jargon in visible text | Conventional approaches such as term lists and regex heuristics for finding technical terms in page text that fit the level setting | modules: general-web, stackoverflow
  4. beginner-explanation-prompting | Prompting for plain-language explanations with real-life comparisons | Prompt structure that makes a language model produce a plain-language explanation of a technical word plus a real-life comparison suitable for a beginner | modules: general-web, stackoverflow
  5. nvidia-integrate-api | NVIDIA integrate.api.nvidia.com/v1 API details | Authentication, endpoint paths and model naming for the NVIDIA hosted OpenAI-compatible API | modules: general-web
  6. openai-chat-completions | OpenAI chat completions API shape for custom endpoints | How to call any OpenAI-compatible base URL with a custom key and model: request body format, response parsing and error handling | modules: general-web
  7. extension-testing-mocked-ai | Testing Chrome extension content scripts with fake AI responses | How to write automated tests for the extension that mock fetch and inject fake AI responses so no real key is needed | modules: github-debug, stackoverflow
- Official docs to read:
  - Chrome Extensions documentation
  - NVIDIA Integrate API documentation
  - OpenAI API documentation
- Academic searches:
  - (none)
- Prior-art searches:
  - chrome extension that highlights technical terms and explains them in plain language

## Assumptions
- [risky] Jargon detection uses a built-in list of common technical terms (a conventional default), while the AI is used to generate the plain-language explanation and real-life comparison when a word is clicked.
- [risky] Data is stored in chrome.storage.local: glossary entries (word, explanation, timestamp), the known-words exclusion list, and settings (level, API key, endpoint URL, model name). Nothing is sent to a server; everything is browser-only.
- [risky] The glossary page and settings page are extension pages reachable from the extension (toolbar action or chrome://extensions).
- [risky] The level setting changes which technical terms are treated as jargon: 'very simple' flags a smaller set of the most common terms and 'normal' flags a broader set of technical terms.
- [risky] Detection applies to any page (API docs, developer references, etc.) when the button is clicked; there is no page filtering.
- [risky] If the API key is blank, clicking a word shows a built-in short definition from the terms list instead of an AI explanation.
- [risky] The default model name is left blank; the user enters a model name, and the settings page validates that key and model are present when saving the AI configuration.
- [risky] The link https://integrate.api.nvidia.com/v1 could not be opened or verified from this environment, so the endpoint string is taken as stated from the request.
- [safe] Clicking the toolbar button toggles the underlining of jargon on and off for the current page.
- [safe] The small explanation box appears as an overlay near the clicked word, stays open while reading, and closes when clicking elsewhere.
- [safe] Words are matched case-insensitively as whole words in the visible text and underlined with a CSS underline style.

## Original request (authoritative)

The person's own words, unedited. Where anything above differs from this, this request wins.

> Build a Chrome extension (Manifest V3) that helps a complete beginner read technical documentation. When I click the extension button on a page, it finds technical jargon words in the visible text and underlines them. When I click an underlined word, a small box appears next to it with a plain-language explanation and a real-life comparison. The box has an 'I know this' button: words I mark as known are no longer underlined on any page. Every word I look up is saved to a glossary page I can open from the extension, showing the word and its explanation. A settings page lets me choose my level (very simple, simple, normal) and enter an AI API key, an endpoint URL and a model name for any OpenAI-compatible service, with NVIDIA's endpoint (https://integrate.api.nvidia.com/v1) as the default. All saved data and the key stay in the browser only. Include automated tests that use fake AI responses, so no real key is needed.
