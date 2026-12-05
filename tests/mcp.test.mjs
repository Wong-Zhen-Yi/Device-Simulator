import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

async function connect(t) {
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: ['mcp-server.mjs'] }));
  t.after(() => client.close());
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = result.content.filter((item) => item.type === 'text').map((item) => item.text).join('\n');
    return { ...result, text };
  };
  return { client, call };
}

async function serve(t, html) {
  const server = createServer((request, response) => {
    response.setHeader('Content-Type', 'text/html');
    response.end(html);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('lists iPhone profiles as a tool', async (t) => {
  const { call } = await connect(t);
  const { text } = await call('device_list');
  assert.match(text, /^iPhone 15$/m);
});

test('every tool declares a title and behaviour annotations', async (t) => {
  const { client } = await connect(t);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 13);
  for (const tool of tools) {
    assert.ok(tool.title, `${tool.name} has a title`);
    for (const hint of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) {
      assert.equal(typeof tool.annotations?.[hint], 'boolean', `${tool.name} sets ${hint}`);
    }
  }
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
  assert.equal(byName.preview_snapshot.annotations.readOnlyHint, true);
  assert.equal(byName.preview_evaluate.annotations.readOnlyHint, false);
  assert.ok(byName.device_list.outputSchema, 'device_list advertises structured output');
});

test('device_list returns structured content alongside text', async (t) => {
  const { call } = await connect(t);
  const plain = await call('device_list');
  assert.ok(plain.structuredContent.devices.includes('iPhone 15'));
  assert.equal(plain.structuredContent.specs, undefined);
  const detailed = await call('device_list', { details: true });
  const spec = detailed.structuredContent.specs.find((item) => item.name === 'iPhone 15');
  assert.equal(spec.deviceScaleFactor, 3);
});

test('reports tool errors without launching a browser for bad input', async (t) => {
  const { call } = await connect(t);
  const badUrl = await call('preview_open', { url: 'file:///tmp/app.ipa' });
  assert.equal(badUrl.isError, true);
  assert.match(badUrl.text, /HTTP or HTTPS/);
  const noSession = await call('preview_screenshot');
  assert.equal(noSession.isError, true);
  assert.match(noSession.text, /preview_open/);
});

test('an agent can open, inspect, interact with, and close a preview', async (t) => {
  const url = await serve(t, `<!doctype html>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <h1>Checkout</h1>
    <label>Name <input id="name"></label>
    <button id="pay" onclick="document.querySelector('h1').textContent = 'Paid ' + document.querySelector('#name').value; console.log('paid')">Pay</button>
    <div style="height: 3000px"></div>
    <script>console.log('touch=' + ('ontouchstart' in window))</script>`);
  const { call } = await connect(t);

  const opened = await call('preview_open', { url, landscape: true, appearance: 'dark' });
  assert.ok(!opened.isError, opened.text);
  assert.match(opened.text, /iPhone 15 landscape/);

  const before = await call('preview_snapshot');
  assert.match(before.text, /heading "Checkout"/);

  assert.ok(!(await call('preview_type', { selector: '#name', text: 'Ada' })).isError);
  assert.ok(!(await call('preview_tap', { selector: '#pay' })).isError);

  const after = await call('preview_snapshot');
  assert.match(after.text, /heading "Paid Ada"/);
  assert.match(after.text, /touch=true/);
  assert.match(after.text, /paid/);

  const scrolled = await call('preview_scroll', { dy: 400 });
  assert.ok(!scrolled.isError, scrolled.text);
  assert.match(scrolled.text, /y=400/, 'scroll reports where it landed');
  assert.equal((await call('preview_evaluate', { expression: 'window.scrollY' })).text, '400');

  const shot = await call('preview_screenshot');
  const image = shot.content.find((item) => item.type === 'image');
  assert.equal(image.mimeType, 'image/png');
  const png = Buffer.from(image.data, 'base64');
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.equal(png.readUInt32BE(16), 734, 'screenshot uses CSS pixels so taps can reuse its coordinates');
  assert.equal(png.readUInt32BE(20), 343);

  assert.ok(!(await call('preview_close')).isError);
  assert.equal((await call('preview_snapshot')).isError, true);
});

test('rejects unknown devices with the profiles an agent can choose from', async (t) => {
  const { call } = await connect(t);
  const result = await call('preview_open', { url: 'http://localhost', device: 'Pixel 7' });
  assert.equal(result.isError, true);
  assert.match(result.text, /Unknown iPhone profile "Pixel 7"/);
  assert.match(result.text, /iPhone 15/);
  assert.doesNotMatch(result.text, /--list/);
});

test('acting on a selector that matches nothing fails fast and names the selector', async (t) => {
  // Mirrors an app that aria-hides its main pane while a drawer is open:
  // role selectors no longer match the prompt box.
  const url = await serve(t, `<!doctype html>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <main aria-hidden="true"><input aria-label="Prompt"></main>
    <nav>Sidebar</nav>`);
  const { call } = await connect(t);
  assert.ok(!(await call('preview_open', { url })).isError);

  for (const [tool, args] of [
    ['preview_type', { selector: 'role=textbox[name="Prompt"]', text: 'binary search' }],
    ['preview_tap', { selector: 'role=textbox[name="Prompt"]' }],
  ]) {
    const started = Date.now();
    const result = await call(tool, args);
    const elapsed = Date.now() - started;
    assert.equal(result.isError, true, tool);
    assert.ok(elapsed < 10_000, `${tool} took ${elapsed}ms`);
    assert.match(result.text, /role=textbox\[name="Prompt"\]/);
    assert.match(result.text, /preview_snapshot/);
  }
});

test('sends preview_open headers to the opened origin only', async (t) => {
  const seen = { app: [], other: [] };
  const listen = async (name, handler) => {
    const server = createServer((request, response) => {
      seen[name].push(request.headers['x-local-token'] ?? null);
      handler(request, response);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise((resolve) => server.close(resolve)));
    return `http://127.0.0.1:${server.address().port}`;
  };
  const other = await listen('other', (request, response) => {
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.end('ok');
  });
  const app = await listen('app', (request, response) => {
    if (request.headers['x-local-token'] !== 'secret') {
      response.statusCode = 403;
      return response.end('Forbidden');
    }
    if (request.url === '/api') return response.end('{"balance":42}');
    response.setHeader('Content-Type', 'text/html');
    response.end(`<!doctype html><h1>Loading</h1><script>
      fetch('/api').then((r) => r.json()).then((d) => {
        document.querySelector('h1').textContent = 'Balance ' + d.balance;
        return fetch('${other}/beacon');
      });
    </script>`);
  });
  const { call } = await connect(t);

  const opened = await call('preview_open', { url: app, headers: { 'X-Local-Token': 'secret' } });
  assert.ok(!opened.isError, opened.text);
  await call('preview_evaluate', { expression: 'new Promise((resolve) => setTimeout(resolve, 500))' });
  assert.match((await call('preview_snapshot')).text, /heading "Balance 42"/);
  assert.deepEqual(seen.other, [null], 'the token never leaves the opened origin');
});

test('waits for content that renders after load', async (t) => {
  const url = await serve(t, `<!doctype html>
    <p>Opening…</p>
    <script>setTimeout(() => { document.body.innerHTML = '<h1>Portfolio</h1><button id="save">Save</button>'; }, 1500)</script>`);
  const { call } = await connect(t);
  assert.ok(!(await call('preview_open', { url })).isError);

  const byText = await call('preview_wait_for', { text: 'Portfolio' });
  assert.ok(!byText.isError, byText.text);
  assert.match(byText.text, /heading "Portfolio"/, 'returns a snapshot of the settled page');

  const bySelector = await call('preview_wait_for', { selector: '#save' });
  assert.ok(!bySelector.isError, bySelector.text);
});

test('stops waiting at the timeout and says what never appeared', async (t) => {
  const url = await serve(t, '<!doctype html><meta charset="utf-8"><p>Opening…</p>');
  const { call } = await connect(t);
  assert.ok(!(await call('preview_open', { url })).isError);

  const started = Date.now();
  const missing = await call('preview_wait_for', { text: 'Portfolio', timeout: 1 });
  const elapsed = Date.now() - started;
  assert.equal(missing.isError, true);
  assert.ok(elapsed < 5_000, `took ${elapsed}ms`);
  assert.match(missing.text, /"Portfolio"/);
  assert.match(missing.text, /1s/);
  assert.match(missing.text, /Opening…/, 'shows what is on screen instead');

  const noTarget = await call('preview_wait_for', {});
  assert.equal(noTarget.isError, true);
  assert.match(noTarget.text, /text or selector/);
});

test('supports Xcode-style live rotation, appearance, reduced motion, safe areas, and retina screenshots', async (t) => {
  const url = await serve(t, `<!doctype html>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <h1>Counter</h1>
    <script>window.__counter = 41; window.__counter += 1;</script>`);
  const { call } = await connect(t);

  const detailed = await call('device_list', { details: true });
  assert.ok(!detailed.isError, detailed.text);
  const catalog = JSON.parse(detailed.text);
  const iphone15 = catalog.find((item) => item.name === 'iPhone 15');
  assert.equal(iphone15.cutout, 'dynamic-island');
  assert.equal(iphone15.safeArea.top, 59);

  assert.ok(!(await call('preview_open', { url })).isError);
  const initialSafeTop = await call('preview_evaluate', {
    expression: 'getComputedStyle(document.documentElement).getPropertyValue("--safe-area-inset-top").trim()',
  });
  assert.equal(JSON.parse(initialSafeTop.text), '59px');

  const rotated = await call('preview_configure', {
    landscape: true,
    appearance: 'dark',
    reducedMotion: 'reduce',
  });
  assert.ok(!rotated.isError, rotated.text);
  assert.match(rotated.text, /Updated iPhone 15 landscape/);

  const liveState = JSON.parse(
    (
      await call('preview_evaluate', {
        expression: `({
          counter: window.__counter,
          landscape: matchMedia('(orientation: landscape)').matches,
          dark: matchMedia('(prefers-color-scheme: dark)').matches,
          reduced: matchMedia('(prefers-reduced-motion: reduce)').matches,
          safeLeft: getComputedStyle(document.documentElement).getPropertyValue('--safe-area-inset-left').trim(),
        })`,
      })
    ).text,
  );
  assert.equal(liveState.counter, 42, 'live rotation preserves page JS state');
  assert.equal(liveState.landscape, true);
  assert.equal(liveState.dark, true);
  assert.equal(liveState.reduced, true);
  assert.equal(liveState.safeLeft, '59px');

  const retina = await call('preview_screenshot', { scale: 'device' });
  const image = retina.content.find((item) => item.type === 'image');
  const png = Buffer.from(image.data, 'base64');
  assert.equal(png.readUInt32BE(16), 734 * 3, 'device scale captures native 3x retina pixels');

  const switched = await call('preview_configure', { device: 'iPhone SE', landscape: false });
  assert.ok(!switched.isError, switched.text);
  assert.match(switched.text, /Switched to iPhone SE/);
});
