import { parseArgs } from 'node:util';
import { devices, webkit } from 'playwright';

const defaultDevice = 'iPhone 15';
const profiles = Object.keys(devices).filter(
  (name) => name.startsWith('iPhone ') && !name.endsWith(' landscape'),
);

const help = `Usage: npm run preview -- <http-or-https-url> [options]

  --device <name>        iPhone profile (default: ${defaultDevice})
  --landscape            Open in landscape orientation
  --appearance <mode>    light or dark (default: light)
  --screenshot <file>    Save a PNG and exit without opening a window
  --list                 List available iPhone profiles
  --help                 Show usage`;

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      device: { type: 'string', default: defaultDevice },
      landscape: { type: 'boolean' },
      appearance: { type: 'string', default: 'light' },
      screenshot: { type: 'string' },
      list: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });

  if (values.help || process.argv.length === 2) {
    console.log(help);
    return;
  }
  if (values.list) {
    console.log(profiles.join('\n'));
    return;
  }

  const [target] = positionals;
  const url = URL.canParse(target ?? '') ? new URL(target) : null;
  if (positionals.length !== 1 || !url || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Provide one HTTP or HTTPS URL, such as http://localhost:5173.');
  }
  if (!profiles.includes(values.device)) {
    throw new Error(`Unknown iPhone profile "${values.device}". Use --list to see available profiles.`);
  }
  if (!['light', 'dark'].includes(values.appearance)) {
    throw new Error('Appearance must be light or dark.');
  }

  const profileName = values.device + (values.landscape ? ' landscape' : '');
  const { defaultBrowserType, ...profile } = devices[profileName];
  const browser = await webkit.launch({ headless: Boolean(values.screenshot) });
  try {
    const context = await browser.newContext({ ...profile, colorScheme: values.appearance });
    const page = await context.newPage();
    const closed = new Promise((resolve) => page.once('close', resolve));
    await page.goto(url.href);
    if (values.screenshot) {
      await page.screenshot({ path: values.screenshot, type: 'png' });
      console.log(`Saved ${values.screenshot} (${profileName}).`);
      return;
    }
    console.log(`${profileName} · ${profile.viewport.width} × ${profile.viewport.height}. Close the window to exit.`);
    await closed;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
