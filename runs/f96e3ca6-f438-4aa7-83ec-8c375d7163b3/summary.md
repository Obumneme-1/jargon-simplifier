# What OSA got done before it stopped

## In short
- A rebuilt Chrome extension will be produced in extension/extension/ while keeping the existing jargon-simplification experience.
- All AI traffic will go through the background worker to NVIDIA's nemotron-3-ultra model, use temperature 0.3, and return one predictable success or error reply.
- The interface will use a clean three-color theme, and content scripts will contain neither inline code nor module-based imports.
- The rebuild is ready when Chrome loads it, inspection confirms the required permissions and request boundaries, and both successful and failed actions return the promised reply shape.

## It did not finish
An AI tool took too long on a step and was stopped.

## Stage by stage

### Stage 1 (did not complete)
#### What was built
- The agents did not record what they built in this stage.

#### What was decided
- No changes were saved to the project's history in this stage.

#### What is uncertain
- This stage did NOT finish.
- opencode-cli: The AI provider took too long to answer and was stopped.

## Choices made for you
- (you confirmed this risky one) The rebuild retains the current Jargon Simplifier behavior: scanning visible page text for jargon, underlining matches, showing plain-language explanations and real-life comparisons, saving lookups to a glossary, tracking known words, and providing settings.
- (you confirmed this risky one) extension/extension/ is the final loadable artifact, while extension/src/ and its build script are implementation inputs that may also be changed to produce that artifact.
- (you confirmed this risky one) The phrase "NVIDIA API" means NVIDIA's OpenAI-compatible service at https://integrate.api.nvidia.com/v1, with a host permission of https://integrate.api.nvidia.com/*.
- (you confirmed this risky one) The NVIDIA request uses OpenAI-style chat-completions JSON with model, messages, and temperature fields, bearer authentication, and a user-supplied API key.
- (you confirmed this risky one) The API key, settings, known terms, and glossary records remain in chrome.storage.local; no extension-owned backend or synchronization service is introduced.
- (you confirmed this risky one) Jargon scanning sends visible page text to NVIDIA, while an individual lookup sends the selected term and surrounding context, matching the existing product behavior.
- (you confirmed this risky one) Alternative AI providers, configurable endpoints, and models other than nemotron-3-ultra are excluded from this rebuild because the request specifically names NVIDIA and that model.
- (you confirmed this risky one) The color mapping is #F8FAFC for the primary light background, #1E293B for primary text and dark surfaces, and #0F766E for actions and accents, applied to the main extension UI and injected content UI.
- (you confirmed this risky one) The message-listener requirement is applied to every runtime onMessage listener retained in the rebuild, including any content-script listener.
- (you confirmed this risky one) The fetch-location rule governs production code, so test files may stub fetch without violating the background-only network boundary.
- (you confirmed this risky one) Verification will use static source and manifest inspection plus mocked NVIDIA requests, so no live API credential is needed.
- 17 technical decision(s) were made while writing the spec; they are listed under "For engineers" at the end.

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

- `Phase 1's own runDispatch() call did not complete successfully: opencode-cli: The AI provider took too long to answer and was stopped..`
- `decision: One build phase is sufficient for this bounded rebuild; the mandated third-agent review is not counted as a build phase.`
- `decision: 'extension/extension/' will be a committed, generated Chrome-loadable artifact built from 'extension/manifest.json' and 'extension/src/'.`
- `decision: “NVIDIA API” resolves to 'https://integrate.api.nvidia.com/v1/chat/completions', with the sole NVIDIA host pattern 'https://integrate.api.nvidia.com/*'.`
- `decision: The NVIDIA boundary will use the OpenAI-compatible chat-completions schema with 'model', 'messages', and 'temperature', bearer authentication, and the user-supplied API key.`
- `decision: The model identifier will be exactly 'nemotron-3-ultra'; no vendor-prefixed alias or configurable model will be accepted.`
- `decision: The provider, endpoint, and model will be fixed in production code; only the API key and explanation level will be user-configurable.`
- `decision: The retained explanation levels are 'very simple', 'simple', and 'normal', with 'simple' as the default.`
- `decision: “Extension action” means the user invoking the toolbar popup’s Scan action, which sends the scan request to the background service worker.`
- `decision: Saving a glossary lookup will be explicit through a “Save to glossary” button after a successful explanation is displayed.`
- `decision: All persisted-state reads and mutations will be owned by the background service worker; content scripts and extension pages will access that state through runtime messages.`
- `decision: The service worker will use a 30-second request timeout; scan input will be limited to 12,000 visible-text characters and explanation context to 400 characters.`
- `decision: A glossary record will contain 'word', 'explanation', 'comparison', 'level', and a millisecond 'timestamp', with case-insensitive upsert by term.`
- `decision: The existing backup/import/clear-data utilities are not part of the retained core flow and will not be rebuilt.`
- `decision: The implementation will use dependency-free vanilla JavaScript in production, Node’s built-in test runner for unit/static checks, and Playwright as a Phase 1 Part B development-only dependency for real-Chrome verification.`
- `decision: The Part B browser test requires an installed Google Chrome installation; it must not download a browser or contact the live NVIDIA service.`
- `decision: No live API credential will be present in source, generated artifacts, fixtures, logs, or documentation; production defaults will contain an empty API key.`
- `decision: Architecture: kept the original plan after an independent review -- The planned architecture keeps the locked PRD’s required NVIDIA boundary intact while also giving persistent domain state one authoritative owner, reducing races and making storage mutations, validation, and synchronization easier to test and audit. The storage-first alternative offers modest latency and messaging savings, but distributes glossary, settings, and known-term rules across clients and introduces concurrent-update risks that this small product does not need. Although the PRD requires background-only netwo`
- `tokens (estimated): 389829 total -- file_exploration 0%, research_input 0%, handoffs 1%, spec_prd 13%, tool_output 0%, model_output 86%`
