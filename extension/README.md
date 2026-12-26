# Jargon Simplifier - Chrome Extension

A Chrome extension that helps beginners understand technical documentation by underlining jargon and providing plain-language explanations with real-life comparisons.

## Features

- **Scan & Highlight**: Click the extension button on any page to underline technical terms instantly
- **Plain Explanations**: Click any highlighted word for a simple explanation and a real-life comparison
- **Build Your Glossary**: Every word you look up is saved automatically. Review anytime, mark words as "I know this"
- **No Setup Required**: The extension works immediately after installation — no API keys or settings needed
- **Three Explanation Levels**: Very Simple, Simple, Normal - choose what works for you
- **No Tracking**: All data stored locally in your browser. No external servers, no analytics

## Installation

### One-Click Install

1. Open the extension link in Chrome.
2. Click **Add to Chrome**.
3. Open any technical page and click the extension icon → **Scan this page**.

### From Source (Developer Mode)

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top right)
3. Click **Load unpacked**
4. Select the `extension/extension` folder (the one containing `manifest.json`)

## Usage

1. Navigate to any technical documentation page
2. Click the Jargon Simplifier extension icon
3. Click **"Scan this page"**
4. Technical terms will be underlined with a wavy purple line
5. Click any underlined word to see:
    - Plain-language explanation
    - Real-life comparison/analogy
    - "I know this" button to stop highlighting that word
6. All looked-up words are saved to your **Glossary** (accessible from the popup or settings)

## Supported Explanation Levels

- **Very simple**: Shortest explanations for early readers
- **Simple**: Clear everyday language (default)
- **Normal**: Plain but more detailed

## Keyboard Shortcuts

- **Escape**: Close explanation box
- **Click outside**: Close explanation box
- **Scroll**: Close explanation box

## Data Privacy

- All settings, glossary entries, and known words are stored in `chrome.storage.local`
- Page text is sent to the explanation service only when you explicitly scan or request an explanation
- No API keys are stored in the extension
- No analytics, no tracking, no external servers beyond the explanation service

## Testing

Run the unit tests:

```bash
cd extension
npm test
```

Run end-to-end tests against real Chrome (requires installed Google Chrome):

```bash
cd extension
npm run test:e2e
```

## Project Structure

```
extension/
├── manifest.json
├── background/background.js      # Service worker
├── content/
│   ├── content.js                # Content script (underlining, clicks)
│   └── content.css               # Underline styles
├── popup/
│   ├── popup.html/js/css         # Toolbar popup
│   └── welcome.html              # First-install page
├── settings/
│   ├── settings.html/js/css      # Options page
├── glossary/
│   ├── glossary.html/js/css      # Glossary page
├── welcome/
│   ├── welcome.html/js/css       # Welcome page
├── build.js                      # Builds and validates the artifact
└── tests/
    ├── background.test.cjs       # Background service worker tests
    ├── content.test.cjs          # Content script tests
    ├── static.test.cjs           # Artifact validation tests
    └── e2e/                      # End-to-end Playwright tests
```

## Development

### Rebuild After Changes

```bash
cd extension
node build.js
```

Then reload the extension in `chrome://extensions/`

## License

MIT License - Feel free to use and modify!
