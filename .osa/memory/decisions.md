# Decisions

Choices made on this project and why. One fact per line. Written by OSA from each run's record; safe to edit by hand.

- Accepted risky assumption: The configured OpenAI-compatible service will both identify jargon during a toolbar-triggered scan and generate each explanation and real-life comparison; the first release will not ship or maintain a built-in jargon dictionary. _(run f2a47dae, 2026-11-25)_
- Accepted risky assumption: Chrome's extension-local storage will be the persistence layer for glossary entries, known words, settings, and the API key, rather than synchronized storage. _(run f2a47dae, 2026-11-25)_
- Accepted risky assumption: Browser-only will be interpreted as local persistence rather than zero transmission: the configured AI endpoint necessarily receives the API key and request content needed to answer, visible page text may be sent during detection, and the selected wo... _(run f2a47dae, 2026-11-25)_
- Accepted risky assumption: The API key and model name will initially be empty, and the extension will show setup guidance rather than make an AI request until the user supplies both. _(run f2a47dae, 2026-11-25)_
- Accepted risky assumption: A repeated lookup of the same normalized word will update one glossary entry with its latest explanation rather than create duplicates, and marking a word known will not delete its glossary entry. _(run f2a47dae, 2026-11-25)_
- Accepted risky assumption: AI requests will be made from the extension's trusted background context, and Chrome host permissions will be obtained as needed for each configured endpoint origin rather than exposing the key to page scripts or granting blanket access to every site. _(run f2a47dae, 2026-11-25)_
- Accepted risky assumption: The first release will exclude automatic or continuous scanning, whole-page rewriting or translation, manual glossary editing, accounts, cross-device synchronization, other browsers, mobile apps, native apps, and a maintained offline jargon dictionar... _(run f2a47dae, 2026-11-25)_
- Accepted risky assumption: The supplied NVIDIA URL, http<path> could not be opened in this intake environment, so NVIDIA-specific authentication details, model names, limits, and response schemas must be verified during research; the URL itself will be used exactly as supplied. _(run f2a47dae, 2026-11-25)_
- Architecture: kept the planned architecture -- The deciding trade-off is consistent trusted-state orchestration versus fewer page-local message steps. Keeping the service worker as coordinator centralizes current settings, response validation, glossary upserts, and known-word ... _(run f2a47dae, 2026-11-25)_
- Spec decision: One build phase is sufficient for this bounded extension; the required third-agent review is not counted as a build phase. _(run f2a47dae, 2026-11-25)_
- Spec decision: The toolbar action itself performs the scan through `chrome.action.onClicked`; it has no default popup. _(run f2a47dae, 2026-11-25)_
- Spec decision: The glossary and settings pages are reachable through extension context-menu entries and links between the extension pages, without requiring a prior page scan. _(run f2a47dae, 2026-11-25)_
- Spec decision: The canonical source will live under `extension/src/`, and `extension/extension/` will be the deterministic, committed Chrome-loadable build output. _(run f2a47dae, 2026-11-25)_
- Spec decision: Production code will use dependency-free vanilla JavaScript and CSS; the background service worker and extension-page scripts may use ES modules, while the injected content script remains a self-contained classic script. _(run f2a47dae, 2026-11-25)_
- Spec decision: The configured endpoint is an OpenAI-compatible base URL; requests append `/chat/completions`, and a trailing slash is removed before appending that path. _(run f2a47dae, 2026-11-25)_
- Spec decision: The OpenAI-compatible response contract will use `choices[0].message.content`; detection content must be a JSON array of terms and explanation content must be a JSON object containing non-empty `explanation` and `comparison` strings. _(run f2a47dae, 2026-11-25)_
- Spec decision: Detection terms and known words will be normalized as trimmed, lowercase single words; matching will be case-insensitive and whole-word rather than substring matching. _(run f2a47dae, 2026-11-25)_
- Out of scope: Automatic or continuous highlighting without the user clicking the extension button. _(run f2a47dae, 2026-11-25)_
- Out of scope: Accounts, a hosted application backend, a cloud database, cross-device synchronization, or sharing a glossary with other users. _(run f2a47dae, 2026-11-25)_
- Out of scope: Chrome extensions for other browsers, mobile applications, or native desktop applications. _(run f2a47dae, 2026-11-25)_
- Out of scope: Whole-page translation, summarization, rewriting, text-to-speech, or other features beyond explaining individual words. _(run f2a47dae, 2026-11-25)_
- Out of scope: Manual editing or deleting glossary entries. _(run f2a47dae, 2026-11-25)_
