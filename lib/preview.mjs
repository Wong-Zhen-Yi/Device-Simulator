import { devices, webkit } from 'playwright';

export const defaultDevice = 'iPhone 15';
export const deviceProfiles = Object.keys(devices).filter(
  (name) => name.startsWith('iPhone ') && !name.endsWith(' landscape'),
);

const maxLogs = 50;

function webUrl(target) {
  const url = URL.canParse(target ?? '') ? new URL(target) : null;
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Provide one HTTP or HTTPS URL, such as http://localhost:5173.');
  }
  return url;
}

/**
 * Opens a web page in WebKit with an iPhone profile. All input is validated
 * before a browser launches. The returned preview owns the browser; call
 * close() when done. `closed` resolves when the page closes for any reason,
 * including the user closing a visible window.
 */
export async function openPreview({
  url,
  device = defaultDevice,
  landscape = false,
  appearance = 'light',
  headless = true,
}) {
  const target = webUrl(url);
  if (!deviceProfiles.includes(device)) {
    throw new Error(`Unknown iPhone profile "${device}". Available: ${deviceProfiles.join(', ')}.`);
  }
  if (!['light', 'dark'].includes(appearance)) {
    throw new Error('Appearance must be light or dark.');
  }

  const label = device + (landscape ? ' landscape' : '');
  const { defaultBrowserType, ...profile } = devices[label];
  const browser = await webkit.launch({ headless });
  const logs = [];
  let page;
  try {
    const context = await browser.newContext({ ...profile, colorScheme: appearance });
    page = await context.newPage();
    const log = (line) => {
      logs.push(line);
      if (logs.length > maxLogs) logs.shift();
    };
    page.on('console', (message) => log(`[${message.type()}] ${message.text()}`));
    page.on('pageerror', (error) => log(`[pageerror] ${error.message}`));
    await page.goto(target.href);
  } catch (error) {
    await browser.close();
    throw error;
  }
  // Closing the page (e.g. the user closes a visible window) also ends the browser.
  page.once('close', () => browser.close());
  const closed = new Promise((resolve) => browser.once('disconnected', resolve));

  return {
    label,
    viewport: profile.viewport,
    closed,
    async goto(next) {
      await page.goto(webUrl(next).href);
    },
    async tap({ selector, x, y }) {
      if (selector) await page.locator(selector).tap();
      else if (Number.isFinite(x) && Number.isFinite(y)) await page.touchscreen.tap(x, y);
      else throw new Error('Tap needs a selector or both x and y.');
    },
    async type(text, selector) {
      if (selector) await page.locator(selector).fill(text);
      else await page.keyboard.type(text);
    },
    async scroll({ dx = 0, dy = 0, selector }) {
      // Mobile WebKit has no wheel or swipe input in Playwright, so scroll programmatically.
      if (selector) await page.locator(selector).evaluate((element, [x, y]) => element.scrollBy(x, y), [dx, dy]);
      else await page.evaluate(([x, y]) => document.scrollingElement.scrollBy(x, y), [dx, dy]);
    },
    async press(key) {
      await page.keyboard.press(key);
    },
    async evaluate(expression) {
      return page.evaluate(expression);
    },
    async snapshot() {
      const tree = await page.locator('body').ariaSnapshot();
      return [
        `URL: ${page.url()}`,
        `Title: ${await page.title()}`,
        '',
        tree,
        '',
        `Console (last ${logs.length}):`,
        ...logs,
      ].join('\n');
    },
    async screenshot(path) {
      // CSS-pixel scale, so coordinates read off the image work for tap().
      return page.screenshot({ path, type: 'png', scale: 'css' });
    },
    async close() {
      await browser.close();
    },
  };
}
