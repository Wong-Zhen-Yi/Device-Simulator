import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  PreviewError,
  defaultDevice,
  listDeviceSpecs,
  normalizeOpenOptions,
  resolveDeviceSpec,
} from '../lib/device-spec.mjs';

test('resolves default iPhone 15 portrait and landscape specs with Apple hardware geometry', () => {
  const portrait = resolveDeviceSpec();
  assert.equal(portrait.name, defaultDevice);
  assert.equal(portrait.label, 'iPhone 15');
  assert.equal(portrait.cutout, 'dynamic-island');
  assert.deepEqual(portrait.viewport, { width: 393, height: 659 });
  assert.deepEqual(portrait.screen, { width: 393, height: 852 });
  assert.deepEqual(portrait.safeArea, { top: 59, right: 0, bottom: 34, left: 0 });
  assert.equal(portrait.contextOptions.colorScheme, 'light');
  assert.equal(portrait.contextOptions.reducedMotion, 'no-preference');

  const landscape = resolveDeviceSpec({ landscape: true, appearance: 'dark', reducedMotion: 'reduce' });
  assert.equal(landscape.label, 'iPhone 15 landscape');
  assert.deepEqual(landscape.viewport, { width: 734, height: 343 });
  assert.deepEqual(landscape.screen, { width: 852, height: 393 });
  assert.deepEqual(landscape.safeArea, { top: 0, right: 59, bottom: 21, left: 59 });
  assert.equal(landscape.contextOptions.colorScheme, 'dark');
  assert.equal(landscape.contextOptions.reducedMotion, 'reduce');
});

test('classifies home-button, notch, and dynamic-island hardware families', () => {
  const specs = new Map(listDeviceSpecs().map((spec) => [spec.name, spec]));

  assert.equal(specs.get('iPhone SE').cutout, 'home-button');
  assert.deepEqual(specs.get('iPhone SE').safeArea, { top: 20, right: 0, bottom: 0, left: 0 });

  assert.equal(specs.get('iPhone 13').cutout, 'notch');
  assert.deepEqual(specs.get('iPhone 13').safeArea, { top: 47, right: 0, bottom: 34, left: 0 });

  assert.equal(specs.get('iPhone 13 Mini').cutout, 'notch');
  assert.deepEqual(specs.get('iPhone 13 Mini').safeArea, { top: 50, right: 0, bottom: 34, left: 0 });

  assert.equal(specs.get('iPhone 16 Pro').cutout, 'dynamic-island');
  assert.deepEqual(specs.get('iPhone 16 Pro').safeArea, { top: 62, right: 0, bottom: 34, left: 0 });
});

test('computes landscape geometry safely when a registry omits the landscape key', () => {
  const minimalRegistry = {
    'iPhone 99': {
      userAgent: 'iPhone',
      viewport: { width: 400, height: 800 },
      screen: { width: 400, height: 900 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      defaultBrowserType: 'webkit',
    },
  };

  const spec = resolveDeviceSpec({ device: 'iPhone 99', landscape: true }, minimalRegistry);
  assert.deepEqual(spec.viewport, { width: 800, height: 400 });
  assert.deepEqual(spec.screen, { width: 900, height: 400 });
  assert.equal('defaultBrowserType' in spec.contextOptions, false);
});

test('rejects invalid inputs with typed PreviewError codes', () => {
  assert.throws(
    () => normalizeOpenOptions({ url: 'file:///tmp/app.ipa' }),
    (err) => err instanceof PreviewError && err.code === 'INVALID_INPUT' && /HTTP or HTTPS/.test(err.message),
  );
  assert.throws(
    () => normalizeOpenOptions({ url: 'http://localhost', device: 'Pixel 7' }),
    (err) => err instanceof PreviewError && err.code === 'UNKNOWN_DEVICE' && /Unknown iPhone profile/.test(err.message),
  );
  assert.throws(
    () => normalizeOpenOptions({ url: 'http://localhost', appearance: 'sepia' }),
    (err) => err instanceof PreviewError && err.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => normalizeOpenOptions({ url: 'http://localhost', reducedMotion: 'fast' }),
    (err) => err instanceof PreviewError && err.code === 'INVALID_INPUT',
  );
  assert.throws(
    () => normalizeOpenOptions({ url: 'http://localhost', headers: { Authorization: 123 } }),
    (err) => err instanceof PreviewError && err.code === 'INVALID_INPUT',
  );
});
