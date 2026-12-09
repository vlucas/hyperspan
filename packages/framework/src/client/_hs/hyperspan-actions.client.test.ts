import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type Listener = (event: { target: unknown; preventDefault: () => void }) => void;

const submitListeners: Listener[] = [];

class FakeElement {
  tagName: string;
  parentElement: FakeElement | null = null;
  attrs: Record<string, string> = {};
  children: FakeElement[] = [];

  constructor(tag: string) {
    this.tagName = tag.toUpperCase();
  }

  closest(selector: string): FakeElement | null {
    let node: FakeElement | null = this;
    while (node) {
      if (selector === 'hs-action' && node.tagName === 'HS-ACTION') {
        return node;
      }
      node = node.parentElement;
    }
    return null;
  }

  getAttribute(name: string) {
    return this.attrs[name] ?? null;
  }

  setAttribute(name: string, value: string) {
    this.attrs[name] = String(value);
  }

  querySelector() {
    return null;
  }

  appendChild(child: FakeElement) {
    this.children.push(child);
    child.parentElement = this;
    return child;
  }

  dispatchEvent() {
    return true;
  }
}

class FakeForm extends FakeElement {
  constructor() {
    super('form');
  }
}

function installDom() {
  const documentStub = {
    addEventListener(type: string, fn: Listener) {
      if (type === 'submit') {
        submitListeners.push(fn);
      }
    },
    removeEventListener() {},
    getElementById() {
      return null;
    },
    createElement(tag: string) {
      return new FakeElement(tag);
    },
    head: { appendChild() {} },
    querySelectorAll() {
      return [];
    },
    body: new FakeElement('body'),
  };

  const customElementsStub = {
    registry: new Map<string, unknown>(),
    get(name: string) {
      return this.registry.get(name);
    },
    define(name: string, ctor: unknown) {
      this.registry.set(name, ctor);
    },
  };

  Object.assign(globalThis, {
    document: documentStub,
    HTMLElement: FakeElement,
    HTMLFormElement: FakeForm,
    customElements: customElementsStub,
    IntersectionObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    FormData: class {
      constructor(public form: FakeForm) {}
    },
    fetch: vi.fn(async () => ({
      headers: { has: () => false, get: () => null },
      body: null,
      text: async () => '',
    })),
  });

  Object.assign(globalThis, {
    window: {
      document: documentStub,
      customElements: customElementsStub,
      addEventListener() {},
      confirm: () => true,
      location: { href: 'http://localhost/', origin: 'http://localhost', assign() {} },
    },
  });
}

function dispatchSubmit(form: FakeForm) {
  const event = {
    target: form,
    preventDefault() {},
  };
  for (const listener of [...submitListeners]) {
    listener(event);
  }
}

function actionForm(confirm?: string) {
  const action = new FakeElement('hs-action');
  action.setAttribute('url', '/expenses/1');
  const form = new FakeForm();
  form.setAttribute('method', 'post');
  if (confirm !== undefined) {
    form.setAttribute('data-confirm', confirm);
  }
  action.appendChild(form);
  return form;
}

installDom();
await import('./hyperspan-actions.client.ts');

describe('action data-confirm', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockClear();
    window.confirm = vi.fn(() => true);
  });

  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  test('a cancelled confirmation keeps the handler and ignores the submit from that click', () => {
    const form = actionForm('Delete this expense?');
    window.confirm = vi.fn(() => {
      dispatchSubmit(form);
      return false;
    });

    dispatchSubmit(form);
    dispatchSubmit(form);

    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(window.confirm).toHaveBeenCalledWith('Delete this expense?');
    expect(fetch).not.toHaveBeenCalled();
    expect(submitListeners).toHaveLength(1);

    vi.runAllTimers();

    window.confirm = vi.fn(() => true);
    dispatchSubmit(form);

    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe('/expenses/1');
  });

  test('confirming still submits once when the dialog click submits again', () => {
    const form = actionForm('Delete this expense?');
    window.confirm = vi.fn(() => {
      dispatchSubmit(form);
      return true;
    });

    dispatchSubmit(form);
    dispatchSubmit(form);

    expect(window.confirm).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
