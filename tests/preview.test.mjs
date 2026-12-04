import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);
const preview = (...args) => run(process.execPath, ['device-preview.mjs', ...args], { timeout: 30_000 });

test('lists iPhone profiles', async () => {
  const { stdout } = await preview('--list');
  assert.match(stdout, /^iPhone 15$/m);
});

test('rejects unsupported targets before launching a browser', async () => {
  await assert.rejects(preview('file:///tmp/app.ipa'), /HTTP or HTTPS/);
  await assert.rejects(preview('http://localhost', '--device', 'Desktop Chrome'), /Unknown iPhone profile/);
});

test('reports errors as JSON with a code in --json mode', async () => {
  const failure = await preview('--json', '--device', 'Pixel 7', '--', 'http://localhost').catch((error) => error);
  assert.equal(failure.code, 1);
  const payload = JSON.parse(failure.stderr);
  assert.equal(payload.code, 'UNKNOWN_DEVICE');
  assert.match(payload.error, /Unknown iPhone profile "Pixel 7"/);

  const badOption = await preview('--json', '--bogus').catch((error) => error);
  assert.match(JSON.parse(badOption.stderr).error, /bogus/);
});

test('lists device hardware specs as JSON', async () => {
  const { stdout } = await preview('--list', '--json');
  const { devices } = JSON.parse(stdout);
  const iphone15 = devices.find((item) => item.name === 'iPhone 15');
  assert.equal(iphone15.cutout, 'dynamic-island');
  assert.deepEqual(iphone15.viewport, { width: 393, height: 659 });
});

test('renders a local page in landscape with mobile touch settings', async (t) => {
  const folder = await mkdtemp(join(tmpdir(), 'device-preview-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  let observed;
  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost');
    if (url.pathname === '/metrics') {
      observed = {
        ...JSON.parse(url.searchParams.get('data')),
        userAgent: request.headers['user-agent'],
      };
      response.writeHead(204).end();
      return;
    }
    response.setHeader('Content-Type', 'text/html');
    response.end(`<!doctype html>
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <body>Preview
      <script>
        const metrics = {
          landscape: matchMedia('(orientation: landscape)').matches,
          touch: 'ontouchstart' in window,
          dark: matchMedia('(prefers-color-scheme: dark)').matches,
        };
        const probe = new Image();
        probe.src = '/metrics?data=' + encodeURIComponent(JSON.stringify(metrics));
        document.body.append(probe);
      </script>`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const capture = join(folder, 'preview.png');
  const url = `http://127.0.0.1:${server.address().port}`;
  const { stdout } = await preview('--json', '--landscape', '--appearance', 'dark', '--screenshot', capture, '--', url);
  const result = JSON.parse(stdout);
  assert.equal(result.output, capture);
  assert.equal(result.device, 'iPhone 15', 'reports the normalized default device');
  assert.equal(result.label, 'iPhone 15 landscape');
  assert.deepEqual([result.width, result.height], [734, 343], 'reports the PNG size it wrote');
  assert.ok(observed, 'the page reported its emulation settings');
  assert.equal(observed.landscape, true, 'landscape media query');
  assert.equal(observed.touch, true, 'touch capability');
  assert.equal(observed.dark, true, 'dark appearance media query');
  assert.match(observed.userAgent, /iPhone/);
  const png = await readFile(capture);
  assert.equal(png.subarray(1, 4).toString(), 'PNG');
  assert.ok(png.readUInt32BE(16) > png.readUInt32BE(20));
});
