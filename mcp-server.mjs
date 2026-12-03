#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { defaultDevice, deviceProfiles, openPreview } from './lib/preview.mjs';

const server = new McpServer({ name: 'device-preview', version: '0.1.0' });

// One preview at a time; opening another replaces it.
let current = null;

async function closeCurrent() {
  const preview = current;
  current = null;
  await preview?.close();
}

function requirePreview() {
  if (!current) throw new Error('No preview is open. Call preview_open first.');
  return current;
}

const textResult = (value) => ({ content: [{ type: 'text', text: value }] });

// Clients may call tools in parallel; run them one at a time so opens and
// closes can't interleave and strand a browser.
let queue = Promise.resolve();

function registerSerialTool(name, description, inputSchema, handler) {
  server.registerTool(name, { description, inputSchema }, (args) => {
    const run = queue.then(async () => {
      try {
        return await handler(args);
      } catch (error) {
        return { ...textResult(error.message), isError: true };
      }
    });
    queue = run;
    return run;
  });
}

registerSerialTool('device_list', 'List the iPhone profiles preview_open accepts.', {}, async () =>
  textResult(deviceProfiles.join('\n')),
);

registerSerialTool(
  'preview_open',
  'Open an HTTP(S) URL (localhost works) in WebKit with an iPhone viewport, pixel density, touch and user agent. Replaces any open preview. Headless by default; set visible to show a window the user can watch.',
  {
    url: z.string().describe('HTTP or HTTPS URL, such as http://localhost:5173'),
    device: z.string().optional().describe(`iPhone profile from device_list (default ${defaultDevice})`),
    landscape: z.boolean().optional(),
    appearance: z.enum(['light', 'dark']).optional(),
    visible: z.boolean().optional().describe('Show a browser window (needs a display)'),
  },
  async ({ url, device, landscape, appearance, visible }) => {
    await closeCurrent();
    const preview = await openPreview({ url, device, landscape, appearance, headless: !visible });
    current = preview;
    preview.closed.then(() => {
      if (current === preview) current = null;
    });
    const { width, height } = preview.viewport;
    return textResult(`Opened ${preview.label} · ${width} × ${height}.\n\n${await preview.snapshot()}`);
  },
);

registerSerialTool('preview_navigate', 'Load another HTTP(S) URL in the open preview.', { url: z.string() }, async ({ url }) => {
  const preview = requirePreview();
  await preview.goto(url);
  return textResult(await preview.snapshot());
});

registerSerialTool(
  'preview_snapshot',
  'Return the page URL, title, accessibility tree and recent console messages. Prefer this to screenshots for reading content and finding selectors.',
  {},
  async () => textResult(await requirePreview().snapshot()),
);

registerSerialTool('preview_screenshot', 'Capture the device viewport as a PNG in CSS pixels, so its coordinates can be passed to preview_tap.', {}, async () => {
  const png = await requirePreview().screenshot();
  return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }] };
});

registerSerialTool(
  'preview_tap',
  'Tap an element by Playwright selector (e.g. "#pay", "text=Pay", "role=button[name=Pay]"), or tap viewport coordinates x, y in CSS pixels.',
  { selector: z.string().optional(), x: z.number().optional(), y: z.number().optional() },
  async (target) => {
    await requirePreview().tap(target);
    return textResult('Tapped.');
  },
);

registerSerialTool(
  'preview_type',
  'Fill an input matched by selector with text, replacing its value. Without a selector, type into the focused element.',
  { text: z.string(), selector: z.string().optional() },
  async ({ text, selector }) => {
    await requirePreview().type(text, selector);
    return textResult('Typed.');
  },
);

registerSerialTool(
  'preview_press',
  'Press a key or chord on the focused element, such as Enter, Tab, PageDown or Shift+Tab.',
  { key: z.string() },
  async ({ key }) => {
    await requirePreview().press(key);
    return textResult(`Pressed ${key}.`);
  },
);

registerSerialTool(
  'preview_evaluate',
  'Evaluate a JavaScript expression in the page and return its JSON result, e.g. "window.scrollBy(0, 600)" or "localStorage.length".',
  { expression: z.string() },
  async ({ expression }) => {
    const result = await requirePreview().evaluate(expression);
    return textResult(result === undefined ? 'undefined' : JSON.stringify(result, null, 2));
  },
);

registerSerialTool(
  'preview_scroll',
  'Scroll the page, or the scrollable element under selector, by dx/dy CSS pixels (positive dy scrolls down).',
  { dx: z.number().optional(), dy: z.number().optional(), selector: z.string().optional() },
  async (delta) => {
    await requirePreview().scroll(delta);
    return textResult('Scrolled.');
  },
);

registerSerialTool('preview_close', 'Close the open preview and its browser.', {}, async () => {
  await closeCurrent();
  return textResult('Closed.');
});

const shutdown = async () => {
  await closeCurrent();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.stdin.on('close', shutdown);

await server.connect(new StdioServerTransport());
