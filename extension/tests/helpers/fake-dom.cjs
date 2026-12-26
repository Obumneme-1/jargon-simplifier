'use strict';

/**
 * Minimal fake DOM + Chrome extension APIs for unit-testing the content
 * script and extension pages in Node. Intentionally small: only what the
 * shipped code actually touches.
 */

class ClassList {
  constructor(element) {
    this.element = element;
    this._set = new Set();
  }
  add(...tokens) {
    for (const token of tokens) this._set.add(token);
    this.update();
  }
  remove(...tokens) {
    for (const token of tokens) this._set.delete(token);
    this.update();
  }
  toggle(token, force) {
    const current = this._set.has(token);
    const next = force === undefined ? !current : force;
    if (next) this._set.add(token); else this._set.delete(token);
    this.update();
    return next;
  }
  contains(token) {
    return this._set.has(token);
  }
  update() {
    this.element.className = [...this._set].join(' ');
  }
  toString() {
    return [...this._set].join(' ');
  }
}

function styleObject() {
  const styles = {};
  return {
    get(property) {
      return styles[property] || '';
    },
    set(property, value) {
      styles[property] = value;
    },
    _raw: styles
  };
}

function datasetAttributeName(property) {
  return 'data-' + String(property).replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
}

function createDataset(element) {
  return new Proxy({}, {
    get(target, property) {
      if (typeof property !== 'string') return undefined;
      const attr = datasetAttributeName(property);
      return Object.prototype.hasOwnProperty.call(element.attributes, attr)
        ? element.attributes[attr]
        : undefined;
    },
    set(target, property, value) {
      if (typeof property !== 'string') return false;
      element.attributes[datasetAttributeName(property)] = String(value);
      return true;
    },
    has(target, property) {
      if (typeof property !== 'string') return false;
      return Object.prototype.hasOwnProperty.call(element.attributes, datasetAttributeName(property));
    },
    deleteProperty(target, property) {
      if (typeof property !== 'string') return false;
      delete element.attributes[datasetAttributeName(property)];
      return true;
    },
    ownKeys() {
      return Object.keys(element.attributes)
        .filter((attr) => attr.startsWith('data-'))
        .map((attr) => attr.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()));
    },
    getOwnPropertyDescriptor(target, property) {
      if (typeof property !== 'string') return undefined;
      const attr = datasetAttributeName(property);
      if (!Object.prototype.hasOwnProperty.call(element.attributes, attr)) return undefined;
      return {
        enumerable: true,
        configurable: true,
        value: element.attributes[attr],
        writable: true
      };
    }
  });
}

class Element {
  constructor(tagName) {
    this.nodeType = 1;
    this.tagName = (tagName || 'div').toUpperCase();
    this.classList = new ClassList(this);
    this._className = '';
    this.attributes = {};
    this.dataset = createDataset(this);
    this._textContent = '';
    this.innerHTML = '';
    this.value = '';
    this.disabled = false;
    this.hidden = false;
    this.style = styleObject();
    this.children = [];
    this.childNodes = [];
    this.parentNode = null;
    this.parentElement = null;
    this._listeners = {};
    this._selectable = true;
  }

  get textContent() {
    let result = this._textContent || '';
    for (const child of this.childNodes) {
      if (child.nodeType === 3) result += child.textContent;
      else if (child.nodeType === 1) result += child.textContent;
    }
    return result;
  }

  set textContent(value) {
    while (this.childNodes.length) this.removeChild(this.childNodes[0]);
    this.children = [];
    this._textContent = String(value);
  }

  get className() {
    return this._className;
  }

  set className(value) {
    this._className = String(value);
    this.classList._set = new Set(String(value).split(/\s+/).filter(Boolean));
  }

  get firstChild() { return this.childNodes[0] || null; }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  get nextSibling() {
    if (!this.parentNode) return null;
    const index = this.parentNode.childNodes.indexOf(this);
    return this.parentNode.childNodes[index + 1] || null;
  }

  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null; }
  removeAttribute(name) { delete this.attributes[name]; }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, name); }

  get scrollX() { return 0; }
  get scrollY() { return 0; }

  getBoundingClientRect() {
    return { left: 0, top: 0, bottom: 0, right: 0, width: 0, height: 0 };
  }

  getClientRects() {
    return this.hidden ? [] : [this.getBoundingClientRect()];
  }

  closest(selector) {
    let node = this;
    while (node) {
      if (node.nodeType === 1 && matches(node, selector)) return node;
      node = node.parentNode;
    }
    return null;
  }

  appendChild(child) {
    if (child.nodeType === 11) {
      for (const node of child.childNodes.slice()) this.appendChild(node);
      return child;
    }
    if (child.parentNode) child.parentNode.removeChild(child);
    this.childNodes.push(child);
    if (child.nodeType === 1) this.children.push(child);
    child.parentNode = this;
    child.parentElement = this.nodeType === 1 ? this : null;
    return child;
  }

  removeChild(child) {
    const index = this.childNodes.indexOf(child);
    if (index < 0) return child;
    this.childNodes.splice(index, 1);
    const cIndex = this.children.indexOf(child);
    if (cIndex >= 0) this.children.splice(cIndex, 1);
    child.parentNode = null;
    child.parentElement = null;
    return child;
  }

  replaceChild(newChild, oldChild) {
    const initialIndex = this.childNodes.indexOf(oldChild);
    if (initialIndex < 0) return oldChild;
    const nodes = newChild.nodeType === 11 ? newChild.childNodes.slice() : [newChild];
    for (const node of nodes) {
      if (node.parentNode) node.parentNode.removeChild(node);
    }
    const index = this.childNodes.indexOf(oldChild);
    if (index < 0) return oldChild;
    this.childNodes.splice(index, 1, ...nodes);
    for (const node of nodes) {
      node.parentNode = this;
      node.parentElement = this.nodeType === 1 ? this : null;
    }
    oldChild.parentNode = null;
    oldChild.parentElement = null;
    this.children = this.childNodes.filter((node) => node.nodeType === 1);
    return oldChild;
  }

  normalize() {
    for (let i = 0; i < this.childNodes.length; i++) {
      const node = this.childNodes[i];
      if (node.nodeType === 3) {
        while (this.childNodes[i + 1] && this.childNodes[i + 1].nodeType === 3) {
          const next = this.childNodes[i + 1];
          node.textContent += next.textContent;
          node.nodeValue = node.textContent;
          this.removeChild(next);
        }
      }
    }
    for (const child of this.childNodes) {
      if (child.nodeType === 1) child.normalize();
    }
  }

  addEventListener(type, listener, options) {
    const capture = typeof options === 'boolean' ? options : Boolean(options && options.capture);
    const list = (this._listeners[type] = this._listeners[type] || []);
    if (!list.some((entry) => entry.listener === listener && entry.capture === capture)) {
      list.push({ listener, capture });
    }
  }

  removeEventListener(type, listener, options) {
    const capture = typeof options === 'boolean' ? options : Boolean(options && options.capture);
    const list = this._listeners[type];
    if (!list) return;
    const index = list.findIndex((entry) => entry.listener === listener && entry.capture === capture);
    if (index >= 0) list.splice(index, 1);
  }

  dispatchEvent(event) {
    if (!event.target) event.target = this;
    event._propagationStopped = false;
    event._immediateStopped = false;

    const path = [];
    let node = this;
    while (node) {
      path.push(node);
      node = node.parentNode;
    }

    const invoke = (target, capturePhase) => {
      const list = target._listeners && target._listeners[event.type];
      if (!list) return;
      for (const entry of list.slice()) {
        if (event._immediateStopped) break;
        if (Boolean(entry.capture) !== capturePhase) continue;
        event.currentTarget = target;
        entry.listener.call(target, event);
      }
    };

    for (let i = path.length - 1; i >= 1; i--) {
      if (event._propagationStopped) break;
      invoke(path[i], true);
    }
    if (!event._propagationStopped) {
      invoke(this, true);
      invoke(this, false);
    }
    if (event.bubbles && !event._propagationStopped) {
      for (let i = 1; i < path.length; i++) {
        if (event._propagationStopped) break;
        invoke(path[i], false);
      }
    }
    event.currentTarget = null;
    return !event.defaultPrevented;
  }

  click() {
    const event = new Event('click', { bubbles: true, cancelable: true });
    event.isTrusted = true;
    return this.dispatchEvent(event);
  }

  contains(node) {
    let current = node;
    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }
    return false;
  }

  querySelector(selector) {
    const results = this.querySelectorAll(selector);
    return results[0] || null;
  }

  querySelectorAll(selector) {
    const results = [];
    (function walk(node) {
      if (node.nodeType === 1 && node !== document && matches(node, selector)) results.push(node);
      for (const child of node.childNodes) walk(child);
    })(this);
    return results;
  }

  replaceChildren(...nodes) {
    while (this.childNodes.length) this.removeChild(this.childNodes[0]);
    for (const node of nodes) this.appendChild(node);
  }

  focus() {}
  blur() {}
}

class TextNode {
  constructor(text) {
    this.nodeType = 3;
    this.nodeValue = text;
    this.textContent = text;
    this.childNodes = [];
    this.children = [];
    this.parentNode = null;
    this.parentElement = null;
  }
}

class Document extends Element {
  constructor() {
    super('#document');
    this.nodeType = 9;
    this.documentElement = new Element('html');
    this.appendChild(this.documentElement);
    this.body = new Element('body');
    this.documentElement.appendChild(this.body);
    this._ids = {};
    this._listeners = {};
    this.readyState = 'complete';
  }

  getElementById(id) {
    return this._ids[id] || null;
  }

  registerId(element, id) {
    if (id) this._ids[id] = element;
  }

  createElement(tagName) {
    const el = new Element(tagName);
    el.ownerDocument = this;
    return el;
  }

  createElementNS() {
    return this.createElement.apply(this, arguments);
  }

  createTextNode(text) {
    return new TextNode(text);
  }

  createDocumentFragment() {
    const frag = new Element('#fragment');
    frag.nodeType = 11;
    return frag;
  }

  createEvent() {
    return new Event('');
  }

  createTreeWalker(root, whatToShow) {
    const nodes = [];
    (function collect(node) {
      if (node.nodeType === 3 && node !== document) nodes.push(node);
      for (const child of node.childNodes) collect(child);
    })(root);
    let index = 0;
    return {
      nextNode() {
        return nodes[index++] || null;
      }
    };
  }
}

class Event {
  constructor(type, options = {}) {
    this.type = type;
    this.bubbles = Boolean(options.bubbles);
    this.cancelable = Boolean(options.cancelable);
    this.isTrusted = options.isTrusted === true;
    this.defaultPrevented = false;
    this.target = options.target || null;
    this.currentTarget = null;
    this._propagationStopped = false;
    this._immediateStopped = false;
  }
  preventDefault() { this.defaultPrevented = true; }
  stopPropagation() { this._propagationStopped = true; }
  stopImmediatePropagation() {
    this._propagationStopped = true;
    this._immediateStopped = true;
  }
}

function matches(element, selector) {
  return String(selector)
    .split(',')
    .some((group) => matchesComplex(element, group.trim()));
}

function matchesComplex(element, selector) {
  if (!selector) return false;
  const parts = selector.split(/\s+/).filter(Boolean);
  if (!parts.length || element.nodeType !== 1) return false;
  if (!matchesOne(element, parts[parts.length - 1])) return false;
  let node = element.parentNode;
  for (let i = parts.length - 2; i >= 0; i--) {
    const part = parts[i];
    let found = node;
    while (found) {
      if (found.nodeType === 1 && matchesOne(found, part)) break;
      found = found.parentNode;
    }
    if (!found) return false;
    node = found.parentNode;
  }
  return true;
}

function matchesOne(element, selector) {
  selector = selector.trim();
  let rest = selector;

  // Optional tag name at the start
  const tagMatch = rest.match(/^([a-zA-Z][\w-]*)/);
  if (tagMatch) {
    if (element.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false;
    rest = rest.slice(tagMatch[1].length);
  }

  // Zero or more class names: .class
  const classMatches = rest.match(/\.[\w-]+/g);
  if (classMatches) {
    for (const cm of classMatches) {
      if (!element.classList.contains(cm.slice(1))) return false;
    }
    rest = rest.replace(/\.[\w-]+/g, '');
  }

  // Zero or more attribute expressions: [attr] or [attr="value"]
  const attrMatches = rest.match(/\[[^\]]*\]/g);
  if (attrMatches) {
    for (const am of attrMatches) {
      const spec = am.slice(1, -1);
      const eqIndex = spec.indexOf('=');
      if (eqIndex >= 0) {
        const attrName = spec.slice(0, eqIndex);
        const attrValue = spec.slice(eqIndex + 1).replace(/^["']|["']$/g, '');
        if (element.getAttribute(attrName) !== attrValue) return false;
      } else {
        if (!element.hasAttribute(spec)) return false;
      }
    }
    rest = rest.replace(/\[[^\]]*\]/g, '');
  }

  return rest === '';
}

const document = new Document();
const window = {
  scrollX: 0,
  scrollY: 0,
  getComputedStyle(element) {
    return {
      display: element.style._raw.display || '',
      visibility: element.style._raw.visibility || '',
      opacity: element.style._raw.opacity || ''
    };
  }
};
window.window = window;
document.defaultView = window;
document.parentNode = window;

const NodeFilter = { SHOW_TEXT: 4, SHOW_ELEMENT: 1 };
const chrome = {
  runtime: {
    id: 'test-extension-id',
    lastError: null,
    onMessage: {
      addListener(listener) {
        chrome.runtime.onMessage._listeners = chrome.runtime.onMessage._listeners || [];
        if (!chrome.runtime.onMessage._listeners.includes(listener)) {
          chrome.runtime.onMessage._listeners.push(listener);
        }
      },
      removeListener(listener) {
        const list = chrome.runtime.onMessage._listeners || [];
        const index = list.indexOf(listener);
        if (index >= 0) list.splice(index, 1);
      }
    },
    getURL(path) { return `chrome-extension://test-extension-id/${path.replace(/^\//, '')}`; },
    openOptionsPage: async () => undefined,
    sendMessage(message, callback) {
      const wireMessage = message === undefined ? undefined : JSON.parse(JSON.stringify(message));
      const result = chrome.runtime._sendMessageImpl
        ? chrome.runtime._sendMessageImpl(wireMessage)
        : { ok: true, data: {} };
      if (callback) queueMicrotask(() => callback(result));
      return result;
    }
  },
  storage: {
    local: (() => {
      const store = {};
      const listeners = [];
      return {
        async get(keys, callback) {
          const result = {};
          if (Array.isArray(keys)) {
            for (const key of keys) {
              if (Object.prototype.hasOwnProperty.call(store, key)) result[key] = JSON.parse(JSON.stringify(store[key]));
            }
          } else if (keys && typeof keys === 'object') {
            for (const key of Object.keys(keys)) {
              if (Object.prototype.hasOwnProperty.call(store, key)) result[key] = JSON.parse(JSON.stringify(store[key]));
            }
          }
          if (callback) queueMicrotask(() => callback(result));
          return result;
        },
        async set(items, callback) {
          const changes = {};
          for (const [key, value] of Object.entries(items)) {
            changes[key] = { oldValue: JSON.parse(JSON.stringify(store[key])), newValue: JSON.parse(JSON.stringify(value)) };
            store[key] = JSON.parse(JSON.stringify(value));
          }
          for (const listener of listeners) listener(changes, 'local');
          for (const listener of topLevelListeners) listener(changes, 'local');
          if (callback) queueMicrotask(() => callback());
        },
        onChanged: {
          addListener(listener) { listeners.push(listener); },
          removeListener(listener) {
            const index = listeners.indexOf(listener);
            if (index >= 0) listeners.splice(index, 1);
          }
        }
      };
    })(),
    sync: {},
    onChanged: (() => {
      const topLevelListeners = [];
      return {
        addListener(listener) { topLevelListeners.push(listener); },
        removeListener(listener) {
          const index = topLevelListeners.indexOf(listener);
          if (index >= 0) topLevelListeners.splice(index, 1);
        },
        _listeners: topLevelListeners
      };
    })()
  },
  tabs: {
    async query() { return []; },
    async sendMessage() { return { ok: true, data: { count: 0 } }; },
    async create() { return { id: 1 }; }
  },
  scripting: {
    async executeScript() { return [{ result: null }]; }
  }
};

function setupIds() {
  const originalCreateElement = document.createElement.bind(document);
  document.createElement = (tagName) => {
    const el = originalCreateElement(tagName);
    const register = el.setAttribute.bind(el);
    el.setAttribute = (name, value) => {
      register(name, value);
      if (name === 'id') document.registerId(el, value);
      return undefined;
    };
    return el;
  };
}

module.exports = {
  document,
  window,
  Element,
  TextNode,
  Event,
  NodeFilter,
  chrome,
  setupIds
};
