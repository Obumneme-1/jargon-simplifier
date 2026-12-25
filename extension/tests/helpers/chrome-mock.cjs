'use strict';

const nodeAssert = require('node:assert/strict');

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function createChromeMock(options = {}) {
  const storage = clone(options.initialStorage || {});
  const storageAreasAccessed = [];
  const messageListeners = [];
  const installedListeners = [];
  const storageChangeListeners = [];
  const runtime = {
    id: 'test-extension-id',
    lastError: null,
    onMessage: {
      addListener(listener) {
        messageListeners.push(listener);
      }
    },
    onInstalled: {
      addListener(listener) {
        installedListeners.push(listener);
      }
    },
    getURL(filePath = '') {
      return `chrome-extension://test-extension-id/${filePath.replace(/^\//, '')}`;
    },
    openOptionsPage: async () => undefined
  };

  const local = {
    get(keys, callback) {
      storageAreasAccessed.push('local');
      if (options.storageGetError) {
        return Promise.reject(options.storageGetError);
      }

      let result;
      if (typeof keys === 'string') {
        result = Object.prototype.hasOwnProperty.call(storage, keys)
          ? { [keys]: clone(storage[keys]) }
          : {};
      } else if (Array.isArray(keys)) {
        result = {};
        for (const key of keys) {
          if (Object.prototype.hasOwnProperty.call(storage, key)) {
            result[key] = clone(storage[key]);
          }
        }
      } else if (keys && typeof keys === 'object') {
        result = clone(keys);
        for (const [key, value] of Object.entries(storage)) {
          result[key] = clone(value);
        }
      } else {
        result = clone(storage);
      }

      if (typeof callback === 'function') {
        queueMicrotask(() => callback(clone(result)));
      }
      return Promise.resolve(clone(result));
    },

    set(items, callback) {
      storageAreasAccessed.push('local');
      if (options.storageSetError) {
        return Promise.reject(options.storageSetError);
      }

      const changes = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: clone(storage[key]), newValue: clone(value) };
        storage[key] = clone(value);
      }
      if (typeof callback === 'function') {
        queueMicrotask(() => callback());
      }
      for (const listener of storageChangeListeners) {
        listener(changes, 'local');
      }
      return Promise.resolve(undefined);
    },

    remove(keys, callback) {
      storageAreasAccessed.push('local');
      const list = Array.isArray(keys) ? keys : [keys];
      for (const key of list) {
        delete storage[key];
      }
      if (typeof callback === 'function') {
        queueMicrotask(() => callback());
      }
      return Promise.resolve();
    },

    clear(callback) {
      storageAreasAccessed.push('local');
      for (const key of Object.keys(storage)) {
        delete storage[key];
      }
      if (typeof callback === 'function') {
        queueMicrotask(() => callback());
      }
      return Promise.resolve();
    }
  };

  const sync = {};
  for (const method of ['get', 'set', 'remove', 'clear']) {
    sync[method] = () => {
      storageAreasAccessed.push('sync');
      throw new Error('chrome.storage.sync must not be accessed.');
    };
  }

  const scripting = {
    async executeScript(injection, callback) {
      const execute = options.executeScript || defaultExecuteScript;
      const result = await execute(injection);
      if (typeof callback === 'function') {
        queueMicrotask(() => callback(result));
      }
      return result;
    }
  };

  const tabs = {
    async query(queryInfo, callback) {
      const query = options.queryTabs || (() => []);
      const result = await query(queryInfo);
      if (typeof callback === 'function') {
        queueMicrotask(() => callback(result));
      }
      return result;
    },

    async sendMessage(tabId, message, callback) {
      const responder = options.sendTabMessage || (() => ({ ok: true, data: { count: 1 } }));
      const result = await responder(tabId, message);
      if (typeof callback === 'function') {
        queueMicrotask(() => callback(result));
      }
      return result;
    },

    async create(properties, callback) {
      if (typeof callback === 'function') {
        queueMicrotask(() => callback({ id: 1, ...properties }));
      }
      return { id: 1, ...properties };
    }
  };

  const chrome = {
    runtime,
    storage: {
      local,
      sync,
      onChanged: {
        addListener(listener) {
          storageChangeListeners.push(listener);
        }
      }
    },
    scripting,
    tabs
  };

  return {
    chrome,
    storage,
    storageAreasAccessed,
    get messageListener() {
      nodeAssert.equal(messageListeners.length, 1, 'Expected exactly one runtime message listener.');
      return messageListeners[0];
    },
    get installedListeners() {
      return installedListeners.slice();
    },
    triggerInstalled(reason = 'install') {
      for (const listener of installedListeners) {
        listener({ reason });
      }
    }
  };
}

function defaultExecuteScript(injection) {
  if (injection && injection.files) {
    return [{ result: null }];
  }
  return [{ result: 'Visible technical documentation about APIs and browser caching.' }];
}

module.exports = {
  createChromeMock
};
