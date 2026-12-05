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

// Shared tool annotation presets. Hints only; clients must not rely on them for security.
const LOCAL_READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
// Input events can submit forms or trigger requests on the page under test.
const PAGE_INPUT = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

function formatDeviceHeader(prefix, spec) {
  const { width, height } = spec.viewport;
  return `${prefix} ${spec.label} · ${width} × ${height}.`;
}

export function createMcpServer(session = createSimulatorSession()) {
  const server = new McpServer({ name: 'device-preview', version: '0.1.0' });

  function registerTool(name, config, handler) {
    server.registerTool(name, config, async (args) => {
      try {
        return await handler(args);
      } catch (error) {
        return { ...textResult(formatToolError(error)), isError: true };
      }
    });
  }

  registerTool(
    'device_list',
    {
      title: 'List iPhone profiles',
      description:
        'List the iPhone profiles preview_open accepts. Set details to true for viewport, screen, DPR, cutout, and safe-area geometry.',
      inputSchema: {
        details: z.boolean().optional().describe('Return JSON hardware specs instead of plain names'),
      },
      outputSchema: {
        devices: z.array(z.string()).describe('Profile names accepted by preview_open and preview_configure'),
        specs: z
          .array(
            z.object({
              name: z.string(),
              viewport: z.object({ width: z.number(), height: z.number() }),
              screen: z.object({ width: z.number(), height: z.number() }),
              deviceScaleFactor: z.number(),
              cutout: z.string(),
              safeArea: z.object({ top: z.number(), right: z.number(), bottom: z.number(), left: z.number() }),
            }),
          )
          .optional()
          .describe('Hardware geometry, present when details is true'),
      },
      annotations: LOCAL_READ,
    },
    async ({ details } = {}) => {
      if (details) {
        const specs = listDeviceSpecs();
        return {
          ...textResult(JSON.stringify(specs, null, 2)),
          structuredContent: { devices: [...deviceProfiles], specs },
        };
      }
      return { ...textResult(deviceProfiles.join('\n')), structuredContent: { devices: [...deviceProfiles] } };
    },
  );

  registerTool(
    'preview_open',
    {
      title: 'Open iPhone preview',
      description:
        'Open an HTTP(S) URL (localhost works) in WebKit with an iPhone viewport, pixel density, safe-area insets, touch and user agent, and return a snapshot. Replaces any open preview. Headless by default; set visible to show a window the user can watch.',
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
      inputSchema: {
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
    {
      title: 'Configure open preview',
      description:
        'Update the running simulated iPhone live (rotate landscape/portrait, toggle light/dark appearance, toggle reducedMotion, or switch iPhone model) and return a snapshot. landscape, appearance and reducedMotion keep page state; device, locale and timezone reload the page and lose it.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      inputSchema: {
      device: z.string().optional().describe('Switch to another iPhone profile (reloads the current URL)'),
      landscape: z.boolean().optional().describe('Rotate between portrait and landscape in place'),
      appearance: z.enum(appearances).optional().describe('Toggle light or dark appearance in place'),
      reducedMotion: z.enum(reducedMotionModes).optional().describe('Toggle reduced motion in place'),
      locale: z.string().optional().describe('Override browser locale (reloads the current URL)'),
      timezone: z.string().optional().describe('Override IANA timezone (reloads the current URL)'),
      },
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
    {
      title: 'Navigate preview',
      description: 'Load another HTTP(S) URL in the open preview and return a snapshot.',
      inputSchema: { url: z.string().describe('HTTP or HTTPS URL, such as http://localhost:5173/settings') },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ url }) => {
      await session.goto(url);
      return textResult(formatSnapshotText(await session.snapshot()));
    },
  );

  registerTool(
    'preview_snapshot',
    {
      title: 'Snapshot preview',
      description:
        'Return the page URL, title, accessibility tree, recent console messages, and failed requests or dialogs. Prefer this to screenshots for reading content and finding selectors.',
      inputSchema: {},
      annotations: LOCAL_READ,
    },
    async () => textResult(formatSnapshotText(await session.snapshot())),
  );

  registerTool(
    'preview_wait_for',
    {
      title: 'Wait for content',
      description:
        'Wait until text or a Playwright selector is visible, for pages that render after load. Pass exactly one of text or selector. Returns a snapshot of the page; on timeout, the error includes what is on screen instead.',
      inputSchema: {
        text: z.string().optional().describe('Visible text to wait for (substring match)'),
        selector: z.string().optional().describe('Playwright selector, e.g. "#save" or "role=button[name=Save]"'),
        timeout: z.number().positive().max(60).optional().describe('Seconds to wait (default 10, max 60)'),
      },
      annotations: LOCAL_READ,
    },
    async (target) => {
      await session.waitFor(target);
      return textResult(formatSnapshotText(await session.snapshot()));
    },
  );

  registerTool(
    'preview_screenshot',
    {
      title: 'Screenshot preview',
      description:
        'Capture the device viewport as a PNG. Defaults to CSS pixels so coordinates work with preview_tap; set scale to "device" for native retina pixels or fullPage for the full document.',
      inputSchema: {
        scale: z.enum(['css', 'device']).optional().describe('css (default) matches preview_tap coordinates; device is native retina'),
        fullPage: z.boolean().optional().describe('Capture the whole scrollable document instead of the viewport'),
      },
      annotations: LOCAL_READ,
    },
    async ({ scale, fullPage } = {}) => {
      const png = await session.screenshot({ scale, fullPage });
      return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }] };
    },
  );

  registerTool(
    'preview_tap',
    {
      title: 'Tap',
      description:
        'Tap an element by Playwright selector (e.g. "#pay", "text=Pay", "role=button[name=Pay]"), or tap viewport coordinates x, y in CSS pixels. Waits up to 5 seconds for a visible match. Call preview_snapshot afterwards to see the result.',
      inputSchema: {
        selector: z.string().optional().describe('Playwright selector; takes precedence over x and y'),
        x: z.number().min(0).optional().describe('Viewport x in CSS pixels (from a css-scale screenshot)'),
        y: z.number().min(0).optional().describe('Viewport y in CSS pixels'),
      },
      annotations: PAGE_INPUT,
    },
    async (target) => {
      await session.tap(target);
      return textResult('Tapped.');
    },
  );

  registerTool(
    'preview_type',
    {
      title: 'Type text',
      description:
        'Fill an input matched by selector with text, replacing its value. Without a selector, type into the focused element (appends). Waits up to 5 seconds for a visible match.',
      inputSchema: {
        text: z.string(),
        selector: z.string().optional().describe('Playwright selector of the input, e.g. "#name"'),
      },
      annotations: PAGE_INPUT,
    },
    async ({ text, selector }) => {
      await session.type(text, selector);
      return textResult('Typed.');
    },
  );

  registerTool(
    'preview_press',
    {
      title: 'Press key',
      description: 'Press a key or chord on the focused element, such as Enter, Tab, PageDown or Shift+Tab.',
      inputSchema: { key: z.string().describe('Playwright key name, e.g. Enter, Escape, ArrowDown, Shift+Tab') },
      annotations: PAGE_INPUT,
    },
    async ({ key }) => {
      await session.press(key);
      return textResult(`Pressed ${key}.`);
    },
  );

  registerTool(
    'preview_evaluate',
    {
      title: 'Evaluate JavaScript',
      description:
        'Evaluate a JavaScript expression in the page and return its JSON result, e.g. "localStorage.length" or "document.title". Promises are awaited. The expression runs with the page\'s full privileges, so it can change page state or send requests.',
      inputSchema: { expression: z.string().describe('JavaScript expression evaluated in the page') },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true },
    },
    async ({ expression }) => {
      const result = await session.evaluate(expression);
      return textResult(result === undefined ? 'undefined' : JSON.stringify(result, null, 2));
    },
  );

  registerTool(
    'preview_scroll',
    {
      title: 'Scroll',
      description:
        'Scroll the page, or the scrollable element under selector, by dx/dy CSS pixels (positive dy scrolls down). Returns the new scroll position; if it did not change, the target is at its edge or not scrollable.',
      inputSchema: {
        dx: z.number().optional().describe('Horizontal CSS pixels (positive scrolls right)'),
        dy: z.number().optional().describe('Vertical CSS pixels (positive scrolls down)'),
        selector: z.string().optional().describe('Scrollable element; omit to scroll the page'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    async (delta) => {
      const position = await session.scroll(delta);
      if (!position) return textResult('Scrolled.');
      return textResult(`Scrolled to x=${Math.round(position.x)}, y=${Math.round(position.y)}.`);
    },
  );

  registerTool(
    'preview_close',
    {
      title: 'Close preview',
      description: 'Close the open preview and its browser. Safe to call when nothing is open.',
      inputSchema: {},
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    },
    async () => {
      await session.close();
      return textResult('Closed.');
    },
  );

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
