# What OSA got done before it stopped

## In short
- A Chrome add-on will underline unfamiliar technical words on a page after you click its button.
- Click an underlined word to see a simple meaning and an everyday comparison in a small box beside it.
- You can mark a word 'I know this' so it stops being underlined, while every lookup builds a glossary kept in your browser.
- A settings page lets you choose the language level and enter details for your preferred AI service, starting with NVIDIA's address.
- Automated checks use pretend AI answers, so the extension can be tested without a real API key.

## It did not finish
Another build was already running in this folder.

## Stage by stage

### Stage 1 (did not complete)
#### What was built

No completed feature from this stage was reported. The planned add-on features and automated checks were not confirmed as built.

#### What was decided

No product choices were recorded. The run stopped rather than proceed while an earlier task still held control, to avoid conflicting changes.

#### What is uncertain

Stage 1 did not complete. An earlier task was still holding control of the project, preventing this run from proceeding. It is unclear whether any partial changes were made, whether that earlier task is still active, and what remains to be done. The earlier task may need to finish or be stopped before the stage can be run again.

## Choices made for you
- (you confirmed this risky one) The configured OpenAI-compatible service will both identify jargon during a toolbar-triggered scan and generate each explanation and real-life comparison; the first release will not ship or maintain a built-in jargon dictionary.
- (you confirmed this risky one) Chrome's extension-local storage will be the persistence layer for glossary entries, known words, settings, and the API key, rather than synchronized storage.
- (you confirmed this risky one) Browser-only will be interpreted as local persistence rather than zero transmission: the configured AI endpoint necessarily receives the API key and request content needed to answer, visible page text may be sent during detection, and the selected word with minimal context may be sent during lookup; no analytics or other external persistence will be added.
- (you confirmed this risky one) The API key and model name will initially be empty, and the extension will show setup guidance rather than make an AI request until the user supplies both.
- (you confirmed this risky one) A repeated lookup of the same normalized word will update one glossary entry with its latest explanation rather than create duplicates, and marking a word known will not delete its glossary entry.
- (you confirmed this risky one) AI requests will be made from the extension's trusted background context, and Chrome host permissions will be obtained as needed for each configured endpoint origin rather than exposing the key to page scripts or granting blanket access to every site.
- (you confirmed this risky one) The first release will exclude automatic or continuous scanning, whole-page rewriting or translation, manual glossary editing, accounts, cross-device synchronization, other browsers, mobile apps, native apps, and a maintained offline jargon dictionary because these were not requested.
- (you confirmed this risky one) The supplied NVIDIA URL, https://integrate.api.nvidia.com/v1, could not be opened in this intake environment, so NVIDIA-specific authentication details, model names, limits, and response schemas must be verified during research; the URL itself will be used exactly as supplied.
- 21 technical decision(s) were made while writing the spec; they are listed under "For engineers" at the end.

## How it was checked
- Research was switched off in the settings, so the plan was not backed by looked-up sources.
- Every build stage was written by one AI and reviewed by a different one, and every change was recorded in git.

## What to look at
- opencode-cli reviewed work written by opencode-cli: the same model. This works, but a model tends to favour its own output; a second model, ideally from another family, would make the check more independent.
- To make the review more independent, install a second provider (ideally from another model family), or name models in osa.config.json: providers.seatModels, and providers.models.opencode-cli if opencode-cli's models are not recognised automatically.
- Research is disabled: the spec was written without researched documentation sources.
- The lateral architecture review is weakly independent. opencode-cli reviewed work written by opencode-cli (nvidia/minimaxai/minimax-m3.1-flash): one side uses its tool's default model, so it may be the same model. Name a model for each seat to make the check verifiable.

## For engineers (technical detail)

_Everything above is written for non-engineers; this is the raw detail behind it._

- `Phase 1's own runDispatch() call did not complete successfully: Run lock at C:\Users\user\Documents\simplify/.osa/run.lock is held by pid 24792 (acquired at 2026-11-25T04:44:25.560Z)..`
- `decision: One build phase is sufficient for this bounded extension; the required third-agent review is not counted as a build phase.`
- `decision: The toolbar action itself performs the scan through 'chrome.action.onClicked'; it has no default popup.`
- `decision: The glossary and settings pages are reachable through extension context-menu entries and links between the extension pages, without requiring a prior page scan.`
- `decision: The canonical source will live under 'extension/src/', and 'extension/extension/' will be the deterministic, committed Chrome-loadable build output.`
- `decision: Production code will use dependency-free vanilla JavaScript and CSS; the background service worker and extension-page scripts may use ES modules, while the injected content script remains a self-contained classic script.`
- `decision: The configured endpoint is an OpenAI-compatible base URL; requests append '/chat/completions', and a trailing slash is removed before appending that path.`
- `decision: The OpenAI-compatible response contract will use 'choices[0].message.content'; detection content must be a JSON array of terms and explanation content must be a JSON object containing non-empty 'explanation' and 'comparison' strings.`
- `decision: Detection terms and known words will be normalized as trimmed, lowercase single words; matching will be case-insensitive and whole-word rather than substring matching.`
- `decision: Only the top document of the active tab will be scanned; visible code examples remain eligible, while form controls, editable values, extension UI, and CSS-hidden text are excluded.`
- `decision: Underlining will use reversible wrapper elements with a dedicated class and normalized-word data attribute; removing the wrapper restores the original text.`
- `decision: A successful explanation will be upserted into the glossary automatically before the content script renders it; there will be no separate manual glossary-save action.`
- `decision: A glossary record will contain the display word, normalized word, explanation, comparison, selected level, and update timestamp; repeated normalized words update one record.`
- `decision: The explanation level will affect explanation and comparison wording, not which terms qualify as jargon; every explanation prompt will contain the exact selected label.`
- `decision: AI requests will time out after 15 seconds; detection input will be limited to 12,000 visible-text characters and explanation context to 400 characters.`
- `decision: “Browser only” is implemented as browser-local persistence: the configured AI endpoint receives the API key for authentication and the request content needed to answer, while no extension-owned service or synchronization destination receives persisted state.`
- `decision: Optional host access will be requested for the specific origin of a configured endpoint when the user saves non-empty AI settings; broad access will not be granted by default.`
- `decision: The settings page will allow an empty API key or model name to be saved, but an AI-backed action will show setup guidance and make no request while either is missing.`
- `decision: Runtime messages will use '{ok: true, data}' for success and '{ok: false, error: {code, message}}' for failure, with exactly one response per request.`
- `decision: Automated tests will use an in-memory Chrome API mock and deterministic fake network responses; the documented test command will not require an API key or permit live network access.`
- `decision: The final automated test command will be 'npm test'; it will build the extension and run unit plus end-to-end tests.`
- `decision: Architecture: kept the original plan after an independent review -- The deciding trade-off is consistent trusted-state orchestration versus fewer page-local message steps. Keeping the service worker as coordinator centralizes current settings, response validation, glossary upserts, and known-word state across tabs while leaving the content script focused on DOM behavior. The alternative is viable, but it moves stale-read and tab-lifecycle races into content scripts and extension pages, making cross-page suppression and failure atomicity harder for this bounded release.`
- `tokens (estimated): 76006 total -- file_exploration 0%, research_input 0%, handoffs 1%, spec_prd 68%, tool_output 0%, model_output 32%`
