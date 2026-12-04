import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { PreviewError } from '../lib/device-spec.mjs';
import { createSimulatorSession } from '../lib/simulator-session.mjs';

function createFakeRuntime({ failGotoOnLaunch = null, timeoutSelectors = new Set() } = {}) {
  let launches = 0;
  const browsers = [];

  return {
    browsers,
    async launch({ headless }) {
      const id = ++launches;
      const browserEvents = new EventEmitter();
      const pageEvents = new EventEmitter();
      let currentUrl = 'about:blank';
      let closed = false;
      let contextOptions = null;
      const initScripts = [];
      const routes = [];
      const viewportChanges = [];
      const mediaChanges = [];
      const evalCalls = [];
      const screenshotCalls = [];

      const page = {
        on: (event, fn) => pageEvents.on(event, fn),
        once: (event, fn) => pageEvents.once(event, fn),
        emit: (event, payload) => pageEvents.emit(event, payload),
        url: () => currentUrl,
        async title() {
          return `Title for ${currentUrl}`;
        },
        async goto(href) {
          if (failGotoOnLaunch === id) {
            throw new Error('navigation failed');
          }
          currentUrl = href;
          return { status: () => 200 };
        },
        async setViewportSize(size) {
          viewportChanges.push(size);
        },
        async emulateMedia(media) {
          mediaChanges.push(media);
        },
        async evaluate(fnOrExpr, arg) {
          evalCalls.push({ fnOrExpr, arg });
          if (typeof fnOrExpr === 'function') {
            return { x: 0, y: 0 };
          }
          return 'eval-result';
        },
        async screenshot(options) {
          screenshotCalls.push(options);
          return Buffer.from('fake-png');
        },
        locator(selector) {
          return {
            first() {
              return {
                async waitFor() {
                  if (timeoutSelectors.has(selector)) {
                    const err = new Error('timed out');
                    err.name = 'TimeoutError';
                    throw err;
                  }
                },
                async tap() {},
                async fill() {},
                async evaluate(fn, arg) {
                  evalCalls.push({ selector, fn, arg });
                  return { x: arg?.[0] ?? 0, y: arg?.[1] ?? 0 };
                },
              };
            },
            async ariaSnapshot() {
              return '- heading "Fake"';
            },
          };
        },
        getByText(text) {
          return page.locator(`text=${text}`);
        },
        touchscreen: { async tap() {} },
        keyboard: { async type() {}, async press() {} },
      };

      const browser = {
        id,
        headless,
        get closed() {
          return closed;
        },
        get contextOptions() {
          return contextOptions;
        },
        initScripts,
        routes,
        viewportChanges,
        mediaChanges,
        evalCalls,
        screenshotCalls,
        page,
        once: (event, fn) => browserEvents.once(event, fn),
        emitDisconnected: () => browserEvents.emit('disconnected'),
        async newContext(options) {
          contextOptions = options;
          return {
            async addInitScript(fn, arg) {
              initScripts.push({ fn, arg });
            },
            async route(matcher, handler) {
              routes.push({ matcher, handler });
            },
            async newPage() {
              return page;
            },
          };
        },
        async close() {
          if (closed) return;
          closed = true;
          browserEvents.emit('disconnected');
        },
      };

      browsers.push(browser);
      return browser;
    },
  };
}

test('serializes concurrent open and close without stranding browsers', async () => {
  const runtime = createFakeRuntime();
  const session = createSimulatorSession({ runtime });

  const firstOpen = session.open({ url: 'http://localhost:3000' });
  const secondOpen = session.open({ url: 'http://localhost:4000', device: 'iPhone SE' });
  const closing = session.close();

  await Promise.all([firstOpen, secondOpen, closing]);

  assert.equal(runtime.browsers.length, 2);
  assert.equal(runtime.browsers[0].closed, true);
  assert.equal(runtime.browsers[1].closed, true);
  assert.equal(session.state().open, false);
});

test('closes the browser cleanly when initial navigation fails', async () => {
  const runtime = createFakeRuntime({ failGotoOnLaunch: 1 });
  const session = createSimulatorSession({ runtime });

  await assert.rejects(session.open({ url: 'http://localhost:3000' }), /navigation failed/);
  assert.equal(runtime.browsers.length, 1);
  assert.equal(runtime.browsers[0].closed, true);
  assert.equal(session.state().open, false);
});

test('reconfigures orientation, appearance, and reducedMotion live in place without reloading', async () => {
  const runtime = createFakeRuntime();
  const session = createSimulatorSession({ runtime });

  await session.open({ url: 'http://localhost:3000' });
  const updated = await session.configure({
    landscape: true,
    appearance: 'dark',
    reducedMotion: 'reduce',
  });

  assert.equal(runtime.browsers.length, 1, 'did not relaunch browser');
  assert.equal(updated.reloaded, false);
  assert.equal(updated.label, 'iPhone 15 landscape');
  assert.deepEqual(runtime.browsers[0].viewportChanges, [{ width: 734, height: 343 }]);
  assert.deepEqual(runtime.browsers[0].mediaChanges, [
    { colorScheme: 'dark', reducedMotion: 'reduce' },
  ]);
  assert.equal(session.state().device.appearance, 'dark');
});

test('switches device model cleanly by swapping context and preserving same-origin headers', async () => {
  const runtime = createFakeRuntime();
  const session = createSimulatorSession({ runtime });

  await session.open({
    url: 'http://localhost:3000/app',
    headers: { 'X-Token': 'abc' },
  });
  const switched = await session.configure({ device: 'iPhone SE' });

  assert.equal(switched.reloaded, true);
  assert.equal(switched.name, 'iPhone SE');
  assert.equal(runtime.browsers.length, 2);
  assert.equal(runtime.browsers[0].closed, true);
  assert.equal(runtime.browsers[1].closed, false);
  assert.equal(runtime.browsers[1].routes.length, 1, 'same-origin headers preserved');
  assert.equal(session.state().url, 'http://localhost:3000/app');
});

test('scroll uses unified element resolution and core errors contain no MCP tool names', async () => {
  const runtime = createFakeRuntime({ timeoutSelectors: new Set(['#missing']) });
  const session = createSimulatorSession({ runtime, findTimeoutMs: 50 });

  await session.open({ url: 'http://localhost:3000' });

  for (const op of [
    () => session.tap({ selector: '#missing' }),
    () => session.type('hi', '#missing'),
    () => session.scroll({ selector: '#missing', dy: 100 }),
  ]) {
    await assert.rejects(op, (err) => {
      assert.equal(err instanceof PreviewError, true);
      assert.equal(err.code, 'ELEMENT_NOT_FOUND');
      assert.match(err.message, /#missing/);
      assert.doesNotMatch(err.message, /preview_snapshot/);
      return true;
    });
  }
});

test('diagnostics cap console logs, record failed requests, and auto-dismiss dialogs', async () => {
  const runtime = createFakeRuntime();
  const session = createSimulatorSession({ runtime, maxLogs: 2 });

  await session.open({ url: 'http://localhost:3000' });
  const { page } = runtime.browsers[0];

  page.emit('console', { type: () => 'log', text: () => 'one' });
  page.emit('console', { type: () => 'warn', text: () => 'two' });
  page.emit('pageerror', new Error('boom'));
  page.emit('response', {
    status: () => 500,
    statusText: () => 'Server Error',
    url: () => 'http://localhost:3000/api',
    request: () => ({ method: () => 'GET' }),
  });
  page.emit('requestfailed', {
    url: () => 'http://localhost:3000/offline',
    method: () => 'POST',
    failure: () => ({ errorText: 'net::ERR_FAILED' }),
  });
  let dismissed = false;
  page.emit('dialog', {
    type: () => 'alert',
    message: () => 'Confirm?',
    dismiss: async () => {
      dismissed = true;
    },
  });

  const snap = await session.snapshot();
  assert.deepEqual(snap.console, [
    { type: 'warn', text: 'two' },
    { type: 'pageerror', text: 'boom' },
  ]);
  assert.equal(snap.failedRequests.length, 2);
  assert.equal(snap.failedRequests[0].status, 500);
  assert.equal(snap.failedRequests[1].failure, 'net::ERR_FAILED');
  assert.deepEqual(snap.dialogs, [{ type: 'alert', message: 'Confirm?' }]);
  assert.equal(dismissed, true);
});
