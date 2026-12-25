# Jargon Simplifier - Chrome Extension

A Chrome extension that helps beginners understand technical documentation by underlining jargon and providing plain-language explanations with real-life comparisons.

## Features

- **Scan & Highlight**: Click the extension button on any page to underline technical terms instantly
- **Plain Explanations**: Click any highlighted word for a simple explanation and a real-life comparison
- **Build Your Glossary**: Every word you look up is saved automatically. Review anytime, mark words as "I know this"
- **Your AI, Your Data**: Use any OpenAI-compatible API (NVIDIA, OpenAI, local models like Ollama/LM Studio). Everything stays in your browser
- **Three Explanation Levels**: Very Simple, Simple, Normal - choose what works for you
- **No Tracking**: All data stored locally in your browser. No external servers, no analytics

## Installation

### From Source (Developer Mode)

1. Open Chrome and go to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top right)
3. Click **Load unpacked**
4. Select the `extension` folder (the one containing `manifest.json`)

### First Time Setup

1. Click the extension icon in your toolbar
2. Click **"Open Settings"** (or right-click the icon → Options)
3. Configure your AI service:
   - **API Endpoint**: Default is `https://integrate.api.nvidia.com/v1` (NVIDIA's OpenAI-compatible endpoint)
   - **Model Name**: Enter your model (e.g., `meta/llama-3.1-70b-instruct` for NVIDIA, `gpt-4o-mini` for OpenAI)
   - **API Key**: Your API key from the provider
   - **Explanation Level**: Choose Very Simple, Simple, or Normal
4. Click **Save Settings**
5. (Optional) Click **Test Connection** to verify

## Usage

1. Navigate to any technical documentation page
2. Click the Jargon Simplifier extension icon
3. Click **"Scan Page for Jargon"**
4. Technical terms will be underlined with a wavy purple line
5. Click any underlined word to see:
   - Plain-language explanation
   - Real-life comparison/analogy
   - "I know this" button to stop highlighting that word
6. All looked-up words are saved to your **Glossary** (accessible from the popup or settings)

## Supported AI Services

Any OpenAI-compatible Chat Completions API:
- **NVIDIA NIM** (default): `https://integrate.api.nvidia.com/v1`
- **OpenAI**: `https://api.openai.com/v1`
- **Azure OpenAI**: `https://{resource}.openai.azure.com/openai/deployments/{deployment}`
- **Ollama** (local): `http://localhost:11434/v1`
- **LM Studio** (local): `http://localhost:1234/v1`
- **Any other OpenAI-compatible endpoint**

## Keyboard Shortcuts

- **Escape**: Close explanation box
- **Click outside**: Close explanation box
- **Scroll**: Close explanation box

## Data Privacy

- All settings, API keys, glossary entries, and known words are stored in `chrome.storage.local`
- Data never leaves your browser
- API keys are only sent to your configured AI endpoint
- No analytics, no tracking, no external servers

## Testing

Open `test-runner.html` in a browser to run the test suite with mocked AI responses (no API key needed).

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
├── shared/
│   ├── storage.js                # Chrome storage wrapper
│   ├── ai-client.js              # OpenAI-compatible API client
│   ├── jargon-detector.js        # DOM text processing
│   └── explanation-box.js        # Explanation UI component
└── tests/
    ├── mocks.js                  # Fake AI responses
    └── extension.test.js         # Test suite
```

## Development

### Rebuild After Changes

```bash
cd extension
node build.js
```

Then reload the extension in `chrome://extensions/`

### Running Tests

Open `extension/test-runner.html` in a browser tab and click "Run Tests"

## Troubleshooting

**"API key and model required"**
- Open Settings and enter your API key and model name

**"Cannot run on this page"**
- Extension doesn't work on `chrome://` pages, Chrome Web Store, or PDFs

**No words highlighted**
- Try a different page with more technical content
- Check that your API key is valid (use Test Connection)
- Some pages may have content in iframes (not supported)

**Explanation box doesn't appear**
- Click the underlined word directly
- Make sure you're not in an input field

## License

MIT License - Feel free to use and modify!