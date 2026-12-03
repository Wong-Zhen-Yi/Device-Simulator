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

const text = (value) => ({ content: [{ type: 'text', text: value }] });

function tool(name, description, inputSchema, handler) {
  server.registerTool(name, { description, inputSchema }, async (args) => {
    try {
      return await handler(args);
    } catch (error) {
      return { ...text(error.message), isError: true };
    }
  });
}

tool('device_list', 'List the iPhone profiles preview_open accepts.', {}, async () =>
  text(deviceProfiles.join('\n')),
);

tool(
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
    return text(`Opened ${preview.label} · ${width} × ${height}.\n\n${await preview.snapshot()}`);
  },
);

tool('preview_navigate', 'Load another HTTP(S) URL in the open preview.', { url: z.string() }, async ({ url }) => {
  const preview = requirePreview();
  await preview.goto(url);
  return text(await preview.snapshot());
});

tool(
  'preview_snapshot',
  'Return the page URL, title, accessibility tree and recent console messages. Prefer this to screenshots for reading content and finding selectors.',
  {},
  async () => text(await requirePreview().snapshot()),
);

tool('preview_screenshot', 'Capture the device viewport as a PNG.', {}, async () => {
  const png = await requirePreview().screenshot();
  return { content: [{ type: 'image', data: png.toString('base64'), mimeType: 'image/png' }] };
});

tool(
  'preview_tap',
  'Tap an element by Playwright selector (e.g. "#pay", "text=Pay", "role=button[name=Pay]"), or tap viewport coordinates x, y in CSS pixels.',
  { selector: z.string().optional(), x: z.number().optional(), y: z.number().optional() },
  async (target) => {
    await requirePreview().tap(target);
    return text('Tapped.');
  },
);

tool(
  'preview_type',
  'Fill an input matched by selector with text, replacing its value. Without a selector, type into the focused element.',
  { text: z.string(), selector: z.string().optional() },
  async ({ text: value, selector }) => {
    await requirePreview().type(value, selector);
    return text('Typed.');
  },
);

tool(
  'preview_press',
  'Press a key or chord on the focused element, such as Enter, Tab, PageDown or Shift+Tab.',
  { key: z.string() },
  async ({ key }) => {
    await requirePreview().press(key);
    return text(`Pressed ${key}.`);
  },
);

tool(
  'preview_evaluate',
  'Evaluate a JavaScript expression in the page and return its JSON result, e.g. "window.scrollBy(0, 600)" or "localStorage.length".',
  { expression: z.string() },
  async ({ expression }) => {
    const result = await requirePreview().evaluate(expression);
    return text(result === undefined ? 'undefined' : JSON.stringify(result, null, 2));
  },
);

tool('preview_close', 'Close the open preview and its browser.', {}, async () => {
  await closeCurrent();
  return text('Closed.');
});

const shutdown = async () => {
  await closeCurrent();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.stdin.on('close', shutdown);

await server.connect(new StdioServerTransport());
