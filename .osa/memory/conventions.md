# Conventions

Stack, tools and conventions this project uses. One fact per line.

- Technologies/libraries this project documents and relies on: Chrome Extensions Manifest V3, Chrome Extensions action API, Chrome Extensions scripting API, Chrome Extensions content scripts, Chrome Extensions storage API, Chrome Extensions messaging API, Chrome Extensions exten... _(run f2a47dae, 2026-11-25)_
- Constraint: Target Chrome with a Manifest V3 extension. _(run f2a47dae, 2026-11-25)_
- Constraint: Integrate with an OpenAI-compatible service through a configurable API key, endpoint URL, and model name. _(run f2a47dae, 2026-11-25)_
- Constraint: Use 'http<path>' as the initial endpoint URL. _(run f2a47dae, 2026-11-25)_
- Constraint: Provide only the three explanation levels named 'very simple', 'simple', and 'normal'. _(run f2a47dae, 2026-11-25)_
- Constraint: Persist the API key, settings, known words, and glossary entries in browser-local storage only; do not add an application backend or cloud synchronization. _(run f2a47dae, 2026-11-25)_
- Technologies/libraries this project documents and relies on: Chrome Extensions Manifest V3, Chrome Extensions Manifest File Format, Chrome Extensions Permissions, Chrome Extensions Host Permissions, Chrome Extensions activeTab Permission, Chrome Extensions scripting API, Chrom... _(run f96e3ca6, 2026-11-25)_
- Constraint: The final loadable extension must be produced at extension/extension/. _(run f96e3ca6, 2026-11-25)_
- Constraint: The target platform is Chrome using Manifest V3. _(run f96e3ca6, 2026-11-25)_
- Constraint: Manifest permissions must remain limited to storage, activeTab, and scripting. _(run f96e3ca6, 2026-11-25)_
- Constraint: Host permissions must cover the NVIDIA API and <all_urls>. _(run f96e3ca6, 2026-11-25)_
- Constraint: All production fetch calls must be located in background/background.js. _(run f96e3ca6, 2026-11-25)_
