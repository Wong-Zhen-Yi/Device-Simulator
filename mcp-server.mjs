#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import {
  appearances,
  createSimulatorSession,
  defaultDevice,
  deviceProfiles,
  formatSnapshotText,
  listDeviceSpecs,
  reducedMotionModes,
} from './lib/preview.mjs';

const textResult = (value) => ({ content: [{ type: 'text', text: value }] });

function formatToolError(error) {
  if (error?.code === 'NO_SESSION') {
    return 'No preview is open. Call preview_open first.';
  }
  if (error?.code === 'ELEMENT_NOT_FOUND') {
    return `${error.message} Call preview_snapshot to see what is on screen.`;
  }
  if (error?.code === 'WAIT_TIMEOUT' && error.details?.snapshot) {
    return `${error.message}\n\n${formatSnapshotText(error.details.snapshot)}`;
  }
  return error?.message ?? String(error);
}

function formatDeviceHeader(prefix, spec) {
  const { width, height } = spec.viewport;
  return `${prefix} ${spec.label} · ${width} × ${height}.`;
}

export function createMcpServer(session = createSimulatorSession()) {
  const server = new McpServer({ name: 'device-preview', version: '0.1.0' });

  function registerTool(name, description, inputSchema, handler) {
    server.registerTool(name, { description, inputSchema }, async (args) => {
      try {
        return await handler(args);
      } catch (error) {
        return { ...textResult(formatToolError(error)), isError: true };
      }
    });
  }

  registerTool(
    'device_list',
    'List the iPhone profiles preview_open accepts. Set details to true for viewport, screen, DPR, cutout, and safe-area geometry.',
    {
      details: z.boolean().optional().describe('Return JSON hardware specs instead of plain names'),
    },
    async ({ details } = {}) => {
      if (details) {
        return textResult(JSON.stringify(listDeviceSpecs(), null, 2));
      }
      return textResult(deviceProfiles.join('\n'));
    },
  );

  registerTool(
    'preview_open',
    'Open an HTTP(S) URL (localhost works) in WebKit with an iPhone viewport, pixel density, safe-area insets, touch and user agent. Replaces any open preview. Headless by default; set visible to show a window the user can watch.',
    {
      url: z.string().describe('HTTP or HTTPS URL, such as http://localhost:5173'),
      device: z.string().optional().describe(`iPhone profile from device_list (default ${defaultDevice})`),
      landscape: z.boolean().optional(),
      appearance: z.enum(appearances).optional(),
      reducedMotion: z.enum(reducedMotionModes).optional(),
      locale: z.string().optional().describe('Browser locale tag, e.g. en-US'),
      timezone: z.string().optional().describe('IANA timezone ID, e.g. America/Los_Angeles'),
      visible: z.boolean().optional().describe('Show a browser window (needs a display)'),
      headers: z
        .record(z.string(), z.string())
        .optional()
        .describe("Extra HTTP headers, such as an auth token, sent only to the opened URL's origin"),
    },
    async ({ url, device, landscape, appearance, reducedMotion, locale, timezone, visible, headers }) => {
      const opened = await session.open({
        url,
        device,
        landscape,
        appearance,
        reducedMotion,
        locale,
        timezone,
        headers,
        headless: !visible,
      });
      const snapshot = await session.snapshot();
      return textResult(`${formatDeviceHeader('Opened', opened)}\n\n${formatSnapshotText(snapshot)}`);
    },
  );

  registerTool(
    'preview_configure',
    'Update the running simulated iPhone live (rotate landscape/portrait, toggle light/dark appearance, toggle reducedMotion, or switch iPhone model) and return a snapshot.',
    {
      device: z.string().optional().describe('Switch to another iPhone profile (reloads the current URL)'),
      landscape: z.boolean().optional().describe('Rotate between portrait and landscape in place'),
      appearance: z.enum(appearances).optional().describe('Toggle light or dark appearance in place'),
      reducedMotion: z.enum(reducedMotionModes).optional().describe('Toggle reduced motion in place'),
      locale: z.string().optional().describe('Override browser locale (reloads the current URL)'),
      timezone: z.string().optional().describe('Override IANA timezone (reloads the current URL)'),
    },
    async (changes) => {
      const updated = await session.configure(changes);
      const snapshot = await session.snapshot();
      const verb = updated.reloaded ? 'Switched to' : 'Updated';
      return textResult(`${formatDeviceHeader(verb, updated)}\n\n${formatSnapshotText(snapshot)}`);
    },
  );

  registerTool(
    'preview_navigate',
    'Load another HTTP(S) URL in the open preview.',
    { url: z.string() },
    async ({ url }) => {
      await session.goto(url);
      return textResult(formatSnapshotText(await session.snapshot()));
    },
  );

  registerTool(
    'preview_snapshot',
    'Return the page URL, title, accessibility tree, recent console messages, and failed requests or dialogs. Prefer this to screenshots for reading content and finding selectors.',
    {},
    async () => textResult(formatSnapshotText(await session.snapshot())),
  );

  registerTool(
    'preview_wait_for',
    'Wait until text or a Playwright selector is visible, for pages that render after load. Returns a snapshot of the page.',
    {
      text: z.string().optional().describe('Visible text to wait for (substring match)'),
      selector: z.string().optional(),
      timeout: z.number().positive().max(60).optional().describe('Seconds to wait (default 10, max 60)'),
    },
    async (target) => {
      await session.waitFor(target);
      return textResult(formatSnapshotText(await session.snapshot()));
    },
  );

  registerTool(
    'preview_screenshot',
    'Capture the device viewport as a PNG. Defaults to CSS pixels so coordinates work with preview_tap; set scale to "device" for native retina pixels or fullPage for the full document.',
    {
      scale: z.enum(['css', 'device']).optional(),
      fullPage: z.boolean().optional(),
    },
    async ({ scale, fullPage } = {}) => {
      const png = await session.screenshot({ scale, fullPage });
      return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }] };
    },
  );

  registerTool(
    'preview_tap',
    'Tap an element by Playwright selector (e.g. "#pay", "text=Pay", "role=button[name=Pay]"), or tap viewport coordinates x, y in CSS pixels.',
    { selector: z.string().optional(), x: z.number().optional(), y: z.number().optional() },
    async (target) => {
      await session.tap(target);
      return textResult('Tapped.');
    },
  );

  registerTool(
    'preview_type',
    'Fill an input matched by selector with text, replacing its value. Without a selector, type into the focused element.',
    { text: z.string(), selector: z.string().optional() },
    async ({ text, selector }) => {
      await session.type(text, selector);
      return textResult('Typed.');
    },
  );

  registerTool(
    'preview_press',
    'Press a key or chord on the focused element, such as Enter, Tab, PageDown or Shift+Tab.',
    { key: z.string() },
    async ({ key }) => {
      await session.press(key);
      return textResult(`Pressed ${key}.`);
    },
  );

  registerTool(
    'preview_evaluate',
    'Evaluate a JavaScript expression in the page and return its JSON result, e.g. "window.scrollBy(0, 600)" or "localStorage.length".',
    { expression: z.string() },
    async ({ expression }) => {
      const result = await session.evaluate(expression);
      return textResult(result === undefined ? 'undefined' : JSON.stringify(result, null, 2));
    },
  );

  registerTool(
    'preview_scroll',
    'Scroll the page, or the scrollable element under selector, by dx/dy CSS pixels (positive dy scrolls down).',
    { dx: z.number().optional(), dy: z.number().optional(), selector: z.string().optional() },
    async (delta) => {
      await session.scroll(delta);
      return textResult('Scrolled.');
    },
  );

  registerTool('preview_close', 'Close the open preview and its browser.', {}, async () => {
    await session.close();
    return textResult('Closed.');
  });

  return server;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const session = createSimulatorSession();
  const server = createMcpServer(session);

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await session.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.stdin.on('close', shutdown);

  await server.connect(new StdioServerTransport());
}
