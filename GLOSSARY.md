# Glossary — Jargon Simplifier

Canonical domain terms for this extension. Devoid of implementation details.

## Terms

**Extension**  
The Chrome Manifest V3 extension named Jargon Simplifier.

**Toolbar action**  
The user clicking the extension icon in the browser toolbar. In the current build this opens the popup; the popup hosts the Scan action.

**Popup**  
The toolbar popup page. Shows setup status, glossary/known-term counts, and page tools (Scan this page, Clear Highlights).

**Content script**  
The script injected into a web page by `chrome.scripting.executeScript`. It underlines jargon terms, handles clicks on underlined terms, and renders the floating explanation panel. It must not make network calls or touch `chrome.storage` directly.

**Background service worker**  
The extension's service worker (`background/background.js`). The trusted coordinator: it owns all `chrome.storage.local` access, all network calls to the AI endpoint, message routing between popup/content script, glossary upserts, and known-word tracking.

**AI endpoint**  
The OpenAI-compatible chat-completions URL the extension calls. Fixed in production to NVIDIA's `https://integrate.api.nvidia.com/v1/chat/completions`.

**API key**  
The user's bearer token for the AI endpoint. Stored only in `chrome.storage.local`.

**Model**  
The chat-completions model identifier. Fixed in production to `nemotron-3-ultra` (default constant `nvidia/nemotron-3-ultra-550b-a55b`); not user-configurable in this rebuild.

**Explanation level**  
One of `very simple`, `simple`, or `normal`. Controls how plain the AI's explanation and comparison should be. Default: `simple`.

**Jargon term**  
A technical word or multi-word phrase detected on a page as beginner-unfriendly. Detected terms are underlined in the page.

**Scan**  
A user-initiated operation: collect visible page text, send it to the AI endpoint to identify jargon terms, filter out known terms, underline matches on the page. One API call per scan.

**Explanation**  
A plain-language definition of a jargon term plus a real-life comparison/analogy. Returned by the AI as a JSON object with non-empty `explanation` and `comparison` fields. One API call per term lookup.

**Glossary**  
The persisted collection of saved explanation records. Each record has `word`, `explanation`, `comparison`, `level`, and `timestamp`. Upserted case-insensitively by word: re-looking-up a word updates the existing record rather than duplicating it.

**Known word**  
A term the user has marked "I know this." Known words are excluded from future scans and their underlines are removed. Stored separately from the glossary; marking known does not delete the glossary entry.

**Explanation panel**  
The floating UI (`jargon-simplifier-panel`) shown when a user clicks an underlined term. Displays loading state, explanation, comparison, status, and action buttons (Save to glossary, I know this).

**Restricted page**  
A page where content scripts cannot be injected (e.g., `chrome://`, `chrome-extension://`, `about:`, Chrome Web Store, PDFs). Scan and clear are disabled on these pages.

**Host permission**  
A manifest-declared origin the extension may communicate with. Currently `https://integrate.api.nvidia.com/*` and `<all_urls>`.

**Production artifact**  
The committed, Chrome-loadable extension output at `extension/extension/`, built deterministically from `extension/src/` by `build.js`.

**Shared directory**  
`extension/src/shared/`. Documented in the README as holding `storage.js`, `ai-client.js`, `jargon-detector.js`, and `explanation-box.js`, but currently empty; functionality is inlined into `background.js` and `content.js`.
