'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { document, window, NodeFilter, chrome, setupIds, Event } = require('./helpers/fake-dom.cjs');

const SOURCE = path.join(__dirname, '..', 'src', 'content', 'content.js');

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

async function flush() {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

async function respondOnce(listener, message, sender = { id: 'test-extension-id', url: 'chrome-extension://test-extension-id/popup/popup.html' }) {
  const responses = [];
  const returned = listener(message, sender, (response) => {
    responses.push(response);
  });
  // Drain microtasks until a response arrives (or give up after 200 iterations).
  let attempts = 0;
  while (responses.length === 0 && attempts < 200) {
    await Promise.resolve();
    attempts += 1;
  }
  return { returned, responses: responses.map(clone) };
}

function loadContent(options = {}) {
  // Fresh document for every test.
  while (document.documentElement.firstChild) {
    document.documentElement.removeChild(document.documentElement.firstChild);
  }
  document.body = new (require('./helpers/fake-dom.cjs').Element)('body');
  document.documentElement.appendChild(document.body);
  // Remove listeners accumulated by previous loadContent calls (same document object is reused).
  document._listeners = {};
  setupIds();

  delete globalThis.__jargonSimplifierContentInitialized;

  const sent = [];
  chrome.runtime._sendMessageImpl = (message) => {
    sent.push(message);
    return typeof options.reply === 'function' ? options.reply(message) : { ok: true, data: {} };
  };
  chrome.runtime.onMessage._listeners = [];
  chrome.storage.onChanged._listeners.length = 0;

  const globalObject = {};
  const context = vm.createContext({
    document,
    window,
    chrome,
    NodeFilter,
    Promise,
    setTimeout,
    clearTimeout,
    console,
    RegExp,
    Set,
    Map,
    Error,
    TypeError,
    Object,
    Array,
    String,
    Number,
    Boolean,
    JSON,
    Math,
    Date,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    globalThis: globalObject
  });

  const source = fs.readFileSync(SOURCE, 'utf8');
  vm.runInContext(source, context, { filename: SOURCE });

  return {
    document,
    window,
    chrome,
    sent,
    listener: chrome.runtime.onMessage._listeners[0],
    reinject() {
      vm.runInContext(source, context, { filename: SOURCE });
    }
  };
}

test('content script registers exactly one listener per load', () => {
  const { listener, chrome: c } = loadContent();
  assert.equal(typeof listener, 'function');
  assert.equal(c.runtime.onMessage._listeners.length, 1);
  assert.equal(c.runtime.onMessage._listeners[0], listener);
});

test('re-injecting the content script replaces listeners instead of duplicating them', async () => {
  const { listener, chrome: c, reinject } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API is great.'));
  document.body.appendChild(para);

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API'] });
  assert.equal(document.querySelectorAll('.jargon-simplifier-term').length, 1);

  reinject();
  assert.equal(c.runtime.onMessage._listeners.length, 1);
  assert.equal(document._listeners.click.length, 1);
  assert.equal(c.storage.onChanged._listeners.length, 1);

  const result = await respondOnce(c.runtime.onMessage._listeners[0], {
    type: 'CLEAR_UNDERLINES'
  });
  assert.deepEqual(result.responses[0], { ok: true, data: { cleared: true } });
  assert.equal(document.querySelectorAll('.jargon-simplifier-term').length, 0);
});

test('every content listener call returns true and responds exactly once', async () => {
  const { listener } = loadContent();
  for (const message of [null, {}, { type: 42 }, { type: 'NOT_A_TYPE' }]) {
    const result = await respondOnce(listener, message);
    assert.equal(result.returned, true);
    assert.equal(result.responses.length, 1);
    assert.deepEqual(Object.keys(result.responses[0]).sort(), ['error', 'ok']);
    assert.equal(result.responses[0].ok, false);
  }
});

test('UNDERLINE_JARGON wraps up to two occurrences of each term and returns the count', async () => {
  const { listener, sent } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API is great and the API cache helps.'));
  document.body.appendChild(para);

  const result = await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API', 'cache'] });
  assert.equal(result.returned, true);
  assert.equal(result.responses.length, 1);
  assert.deepEqual(result.responses[0], { ok: true, data: { count: 3 } });

  const spans = document.querySelectorAll('.jargon-simplifier-term');
  assert.equal(spans.length, 3);
  assert.equal(spans[0].dataset.jargonTerm, 'API');
  assert.equal(spans[0].textContent, 'API');
  assert.equal(spans[1].dataset.jargonTerm, 'API');
  assert.equal(spans[1].textContent, 'API');
  assert.equal(spans[2].dataset.jargonTerm, 'cache');
  assert.equal(spans[2].textContent, 'cache');
  assert.equal(sent.length, 0);
});

test('repeated occurrences of the same term are capped instead of underlined everywhere', async () => {
  const { listener } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('docs docs API docs API docs'));
  document.body.appendChild(para);

  const result = await respondOnce(listener, {
    type: 'UNDERLINE_JARGON',
    terms: ['docs', 'API']
  });
  assert.deepEqual(result.responses[0], { ok: true, data: { count: 4 } });

  const spans = document.querySelectorAll('.jargon-simplifier-term');
  assert.equal(spans.length, 4);
  assert.deepEqual(
    spans.map((span) => span.textContent),
    ['docs', 'docs', 'API', 'API']
  );
});

test('underlines article content only and skips navigation and page chrome', async () => {
  const { listener } = loadContent();

  const header = document.createElement('header');
  const headerText = document.createElement('p');
  headerText.appendChild(document.createTextNode('Docs Docs API'));
  header.appendChild(headerText);
  document.body.appendChild(header);

  const nav = document.createElement('nav');
  const navText = document.createElement('p');
  navText.appendChild(document.createTextNode('Docs API docs'));
  nav.appendChild(navText);
  document.body.appendChild(nav);

  const main = document.createElement('main');
  const article = document.createElement('article');
  const para = document.createElement('p');
  para.appendChild(
    document.createTextNode('The API documentation explains API calls and docs.')
  );
  article.appendChild(para);

  const aside = document.createElement('aside');
  const asideText = document.createElement('p');
  asideText.appendChild(document.createTextNode('Docs API docs'));
  aside.appendChild(asideText);
  article.appendChild(aside);
  main.appendChild(article);
  document.body.appendChild(main);

  const result = await respondOnce(listener, {
    type: 'UNDERLINE_JARGON',
    terms: ['API', 'docs']
  });
  assert.deepEqual(result.responses[0], { ok: true, data: { count: 3 } });

  const spans = document.querySelectorAll('.jargon-simplifier-term');
  assert.equal(spans.length, 3);
  assert.deepEqual(
    spans.map((span) => span.textContent),
    ['API', 'API', 'docs']
  );
  for (const span of spans) {
    assert.equal(span.closest('nav'), null);
    assert.equal(span.closest('header'), null);
    assert.equal(span.closest('aside'), null);
  }
});

test('matching is case-insensitive and whole-word only', async () => {
  const { listener } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('APIs polymorphism caching cache API.'));
  document.body.appendChild(para);

  const result = await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API', 'cache', 'polymorphism'] });
  assert.deepEqual(result.responses[0], { ok: true, data: { count: 3 } });

  const spanTexts = Array.from(document.querySelectorAll('.jargon-simplifier-term')).map(
    (el) => el.dataset.jargonTerm || el.textContent
  );
  assert.ok(spanTexts.includes('APIs') === false, 'APIs must not be underlined: ' + spanTexts.join(','));
  assert.ok(spanTexts.includes('caching') === false, 'caching must not be underlined: ' + spanTexts.join(','));
  assert.ok(spanTexts.includes('polymorphisms') === false, 'polymorphisms must not be underlined: ' + spanTexts.join(','));
  assert.ok(spanTexts.some((t) => t.toLowerCase() === 'api'), spanTexts.join(','));
  assert.ok(spanTexts.some((t) => t.toLowerCase() === 'cache'), spanTexts.join(','));
  assert.ok(spanTexts.some((t) => t.toLowerCase() === 'polymorphism'), spanTexts.join(','));
});

test('multi-word terms match across whitespace and line breaks', async () => {
  const { listener } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The REST\n   API and rest\u00a0api are not RESTful APIs.'));
  document.body.appendChild(para);

  const result = await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['REST API'] });
  assert.deepEqual(result.responses[0], { ok: true, data: { count: 2 } });

  const spans = document.querySelectorAll('.jargon-simplifier-term');
  assert.equal(spans.length, 2);
  assert.equal(spans[0].textContent, 'REST\n   API');
  assert.equal(spans[1].textContent, 'rest\u00a0api');
});

test('known terms are not underlined and underlines are removed when a term becomes known', async () => {
  const { listener } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API and the cache.'));
  document.body.appendChild(para);

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API', 'cache'] });
  assert.equal(document.querySelectorAll('.jargon-simplifier-term').length, 2);

  chrome.storage.onChanged._listeners[0]({ jargon_simplifier_known_words: { newValue: ['api'] } }, 'local');

  const spans = document.querySelectorAll('.jargon-simplifier-term');
  assert.equal(spans.length, 1);
  assert.equal(spans[0].textContent, 'cache');
});

test('validation failures produce failure envelopes', async () => {
  const { listener } = loadContent();
  const bad = [
    { type: 'UNDERLINE_JARGON', terms: 'not-an-array' },
    { type: 'UNDERLINE_JARGON', terms: [1, 2] },
    { type: 'UNDERLINE_JARGON', terms: [''] },
    { type: 'UNDERLINE_JARGON', terms: ['a'.repeat(201)] },
    { type: 'REMOVE_KNOWN_TERM', word: '' },
    { type: 'REMOVE_KNOWN_TERM' }
  ];
  for (const message of bad) {
    const result = await respondOnce(listener, message);
    assert.equal(result.returned, true);
    assert.equal(result.responses.length, 1);
    assert.deepEqual(result.responses[0], { ok: false, error: 'Invalid request.' });
  }
});

test('CLEAR_UNDERLINES removes underlines and restores text', async () => {
  const { listener } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API and the cache.'));
  document.body.appendChild(para);

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API', 'cache'] });
  assert.equal(document.querySelectorAll('.jargon-simplifier-term').length, 2);

  const result = await respondOnce(listener, { type: 'CLEAR_UNDERLINES' });
  assert.deepEqual(result.responses[0], { ok: true, data: { cleared: true } });
  assert.equal(document.querySelectorAll('.jargon-simplifier-term').length, 0);

  // Text is preserved inside the fragment node that replaced the underlines.
  let paraText = '';
  const collect = (node) => {
    if (node.nodeType === 3) paraText += node.textContent;
    else for (const child of node.childNodes) collect(child);
  };
  collect(para);
  assert.equal(paraText, 'The API and the cache.');
});

test('GET_HIGHLIGHT_STATE reports underline state', async () => {
  const { listener } = loadContent();
  assert.deepEqual((await respondOnce(listener, { type: 'GET_HIGHLIGHT_STATE' })).responses[0], {
    ok: true, data: { hasHighlights: false, count: 0 }
  });

  const original = document.querySelectorAll.bind(document);
  document.querySelectorAll = (selector) => selector === '.jargon-simplifier-term' ? [{}, {}] : original(selector);
  try {
    assert.deepEqual((await respondOnce(listener, { type: 'GET_HIGHLIGHT_STATE' })).responses[0], {
      ok: true, data: { hasHighlights: true, count: 2 }
    });
  } finally {
    document.querySelectorAll = original;
  }
});

test('REMOVE_KNOWN_TERM remembers and removes matching underlines', async () => {
  const { listener } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('API cache'));
  document.body.appendChild(para);

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API', 'cache'] });

  const result = await respondOnce(listener, { type: 'REMOVE_KNOWN_TERM', word: ' API ' });
  assert.deepEqual(result.responses[0], { ok: true, data: { word: 'api' } });

  const spans = document.querySelectorAll('.jargon-simplifier-term');
  assert.equal(spans.length, 1);
  assert.equal(spans[0].textContent, 'cache');
});

test('trusted click on an underlined term requests an explanation and renders the panel', async () => {
  const { listener, sent } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API is great.'));
  document.body.appendChild(para);

  chrome.runtime._sendMessageImpl = (message) => {
    sent.push(message);
    if (message.type === 'GET_EXPLANATION') {
      return { ok: true, data: { word: 'API', explanation: 'An interface.', comparison: 'Like a plug.', level: 'simple' } };
    }
    return { ok: true, data: {} };
  };

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API'] });
  const term = document.querySelector('.jargon-simplifier-term');
  assert.ok(term);

  const click = new Event('click', { isTrusted: true, target: term });
  document.dispatchEvent(click);
  await flush();

  const explanationCalls = sent.filter((m) => m.type === 'GET_EXPLANATION');
  assert.equal(explanationCalls.length, 1);
  assert.deepEqual(explanationCalls[0], {
    type: 'GET_EXPLANATION',
    word: 'API',
    context: 'The API is great.'
  });

  const panel = document.documentElement.querySelector('.jargon-simplifier-panel');
  assert.ok(panel, 'Explanation panel should be rendered');
  assert.equal(panel.querySelector('h2').textContent, 'API');
  const explanation = panel.querySelector('.jargon-simplifier-explanation');
  assert.equal(explanation.hidden, false);
  assert.equal(explanation.textContent, 'An interface.');
  const comparison = panel.querySelector('.jargon-simplifier-comparison');
  assert.equal(comparison.hidden, false);
  assert.equal(comparison.textContent, 'Like a plug.');
  const save = panel.querySelector('.jargon-simplifier-action[data-action="save"]');
  const known = panel.querySelector('.jargon-simplifier-action[data-action="known"]');
  assert.equal(save.disabled, false);
  assert.equal(known.disabled, false);
});

test('untrusted clicks do nothing', async () => {
  const { listener, sent } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API is great.'));
  document.body.appendChild(para);

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API'] });
  const term = document.querySelector('.jargon-simplifier-term');

  const click = new Event('click', { isTrusted: false, target: term });
  document.dispatchEvent(click);
  await flush();

  assert.equal(sent.length, 0);
  assert.equal(document.documentElement.querySelector('.jargon-simplifier-panel'), null);
});

test('Save to glossary sends SAVE_GLOSSARY with the active explanation', async () => {
  const { listener, sent } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API is great.'));
  document.body.appendChild(para);

  chrome.runtime._sendMessageImpl = (message) => {
    sent.push(message);
    if (message.type === 'GET_EXPLANATION') {
      return { ok: true, data: { word: 'API', explanation: 'An interface.', comparison: 'Like a plug.', level: 'normal' } };
    }
    if (message.type === 'SAVE_GLOSSARY') return { ok: true, data: message };
    return { ok: true, data: {} };
  };

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API'] });
  const term = document.querySelector('.jargon-simplifier-term');
  const click = new Event('click', { isTrusted: true, target: term });
  document.dispatchEvent(click);
  await flush();

  const panel = document.documentElement.querySelector('.jargon-simplifier-panel');
  const save = panel.querySelector('.jargon-simplifier-action[data-action="save"]');
  save.click();
  await flush();

  const saves = sent.filter((m) => m.type === 'SAVE_GLOSSARY');
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0], {
    type: 'SAVE_GLOSSARY',
    word: 'API',
    explanation: 'An interface.',
    comparison: 'Like a plug.',
    level: 'normal'
  });
  const status = panel.querySelector('.jargon-simplifier-status');
  assert.equal(status.textContent, 'Saved to glossary.');
});

test('I know this sends MARK_KNOWN and removes the underline immediately', async () => {
  const { listener, sent } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API is great.'));
  document.body.appendChild(para);

  chrome.runtime._sendMessageImpl = (message) => {
    sent.push(message);
    if (message.type === 'GET_EXPLANATION') {
      return { ok: true, data: { word: 'API', explanation: 'An interface.', comparison: 'Like a plug.', level: 'simple' } };
    }
    if (message.type === 'MARK_KNOWN') return { ok: true, data: { word: 'api' } };
    return { ok: true, data: {} };
  };

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API'] });
  const term = document.querySelector('.jargon-simplifier-term');
  const click = new Event('click', { isTrusted: true, target: term });
  document.dispatchEvent(click);
  await flush();

  const panel = document.documentElement.querySelector('.jargon-simplifier-panel');
  const known = panel.querySelector('.jargon-simplifier-action[data-action="known"]');
  known.click();
  await flush();

  const marks = sent.filter((m) => m.type === 'MARK_KNOWN');
  assert.deepEqual(marks, [{ type: 'MARK_KNOWN', word: 'API' }]);
  assert.equal(document.querySelectorAll('.jargon-simplifier-term').length, 0, 'API underline must be removed');
});

test('a failed explanation shows an error without leaving a pending request', async () => {
  const { listener } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API is great.'));
  document.body.appendChild(para);

  chrome.runtime._sendMessageImpl = () => ({ ok: false, error: 'NVIDIA returned an invalid response.' });

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API'] });
  const term = document.querySelector('.jargon-simplifier-term');
  const click = new Event('click', { isTrusted: true, target: term });
  document.dispatchEvent(click);
  await flush();

  const panel = document.documentElement.querySelector('.jargon-simplifier-panel');
  const status = panel.querySelector('.jargon-simplifier-status');
  assert.equal(status.textContent, 'NVIDIA returned an invalid response.');
  const save = panel.querySelector('.jargon-simplifier-action[data-action="save"]');
  const known = panel.querySelector('.jargon-simplifier-action[data-action="known"]');
  assert.equal(save.disabled, true);
  assert.equal(known.disabled, true);
});

test('clicking outside the panel closes it', async () => {
  const { listener } = loadContent();
  const para = document.createElement('p');
  para.appendChild(document.createTextNode('The API is great.'));
  document.body.appendChild(para);

  chrome.runtime._sendMessageImpl = (message) => {
    if (message.type === 'GET_EXPLANATION') {
      return { ok: true, data: { word: 'API', explanation: 'An interface.', comparison: 'Like a plug.', level: 'simple' } };
    }
    return { ok: true, data: {} };
  };

  await respondOnce(listener, { type: 'UNDERLINE_JARGON', terms: ['API'] });
  const term = document.querySelector('.jargon-simplifier-term');
  const click = new Event('click', { isTrusted: true, target: term });
  document.dispatchEvent(click);
  await flush();

  assert.ok(document.documentElement.querySelector('.jargon-simplifier-panel'));

  const outside = new Event('click', { isTrusted: true, target: document.body });
  document.dispatchEvent(outside);

  assert.equal(document.documentElement.querySelector('.jargon-simplifier-panel'), null);
});
