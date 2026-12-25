'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { createChromeMock } = require('./chrome-mock.cjs');
const { createFetchMock } = require('./fetch-mock.cjs');

function loadBackground(options = {}) {
  const chromeMock = createChromeMock(options);
  const fetchMock = createFetchMock(options.fetchResponder);
  const sourcePath = path.join(__dirname, '..', '..', 'src', 'background', 'background.js');
  const source = fs.readFileSync(sourcePath, 'utf8');
  const context = vm.createContext({
    AbortController,
    chrome: chromeMock.chrome,
    clearTimeout,
    console,
    fetch: fetchMock,
    Promise,
    setTimeout,
    URL
  });
  context.globalThis = context;

  vm.runInContext(source, context, {
    filename: sourcePath
  });

  return {
    ...chromeMock,
    context,
    fetchMock,
    async flush() {
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
    }
  };
}

module.exports = {
  loadBackground
};
