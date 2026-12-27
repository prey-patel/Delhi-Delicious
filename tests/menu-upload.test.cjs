// Run with node --test tests/menu-upload.test.cjs. No database or network access.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function loadTs(file, dependencies = {}) {
  const { outputText } = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  });
  const exports = {};
  new Function('require', 'exports', outputText)((name) => {
    assert.ok(dependencies[name], `Missing test dependency mock: ${name}`);
    return dependencies[name];
  }, exports);
  return exports;
}

test('ADMIN_CLIENT_NAMESPACES includes menu and dietary translations for preview cards', () => {
  const clientMessages = loadTs('lib/i18n/client-messages.ts');
  assert.ok(clientMessages.ADMIN_CLIENT_NAMESPACES.includes('menu'));

  for (const localeFile of ['messages/en.json', 'messages/pl.json']) {
    const raw = JSON.parse(fs.readFileSync(localeFile, 'utf8'));
    const picked = clientMessages.pickClientMessages(raw, clientMessages.ADMIN_CLIENT_NAMESPACES);
    assert.ok(picked.menu, `${localeFile}: missing menu namespace`);
    assert.ok(picked.menu.dietary?.chef_special, `${localeFile}: missing menu.dietary`);
    assert.ok(picked.menu.spiciness?.['1'], `${localeFile}: missing menu.spiciness`);
  }
});

test('prepareUploadPhoto normalizes missing MIME, enforces limits, and compresses >900KB images', async () => {
  const imageUpload = loadTs('lib/admin/image-upload.ts');
  const galleryUpload = loadTs('app/admin/settings/gallery-upload.ts', {
    '@/lib/admin/image-upload': imageUpload,
  });

  // Small PNG with empty File.type (common in some WebViews) is normalized and passed through.
  const smallBytes = new Uint8Array(1024);
  const unnamedTypePng = new File([smallBytes], 'paneer.PNG', { type: '' });
  const preparedSmall = await imageUpload.prepareUploadPhoto(unnamedTypePng, {
    maxInputBytes: 10 * 1024 * 1024,
  });
  assert.equal(preparedSmall.type, 'image/png');
  assert.equal(preparedSmall.size, 1024);

  // Oversized 2 MB JPEG is compressed client-side under 900 KB WebP before Server Action upload.
  const origCreateBitmap = globalThis.createImageBitmap;
  const origDocument = globalThis.document;
  globalThis.createImageBitmap = async () => ({
    width: 3000,
    height: 2000,
    close() {},
  });
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      return {
        width: 0,
        height: 0,
        getContext() {
          return { drawImage() {} };
        },
        toBlob(cb, mime) {
          cb(new Blob([new Uint8Array(120 * 1024)], { type: mime }));
        },
      };
    },
  };

  try {
    const bigPhoto = new File([new Uint8Array(2 * 1024 * 1024)], 'curry.jpg', {
      type: 'image/jpeg',
    });
    const preparedBig = await imageUpload.prepareUploadPhoto(bigPhoto, {
      maxInputBytes: 10 * 1024 * 1024,
    });
    assert.equal(preparedBig.type, 'image/webp');
    assert.equal(preparedBig.name, 'curry.webp');
    assert.ok(preparedBig.size <= 900 * 1024);

    // Gallery helper keeps strict 5 MB input limit.
    const sixMbPhoto = new File([new Uint8Array(6 * 1024 * 1024)], 'gallery.jpg', {
      type: 'image/jpeg',
    });
    await assert.rejects(() => galleryUpload.prepareGalleryPhoto(sixMbPhoto), /exceeds 5 MB/);
  } finally {
    globalThis.createImageBitmap = origCreateBitmap;
    globalThis.document = origDocument;
  }
});

test('public/sw.js bypasses /admin, /api, supabase, and non-GET requests without intercepting FetchEvent', () => {
  const handlers = {};
  const self = {
    location: { origin: 'https://delhi-delicious.vercel.app' },
    addEventListener: (k, fn) => (handlers[k] = fn),
  };
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), {
    self,
    URL,
    caches: { match: async () => null, open: async () => ({ put: async () => {} }) },
    fetch: async () => ({ status: 200, clone: () => ({}) }),
  });

  for (const [url, method, mode] of [
    ['https://delhi-delicious.vercel.app/admin/menu/items/123/edit', 'GET', 'cors'],
    ['https://delhi-delicious.vercel.app/admin/menu/items/123/edit', 'POST', 'cors'],
    ['https://delhi-delicious.vercel.app/api/health', 'GET', 'cors'],
    ['https://delhi-delicious.vercel.app/supabase/test', 'GET', 'cors'],
  ]) {
    let responded = false;
    handlers.fetch({
      request: {
        url,
        method,
        mode,
        destination: '',
        headers: { get: () => null },
      },
      respondWith() {
        responded = true;
      },
    });
    assert.equal(responded, false, `Expected SW to bypass ${method} ${url}`);
  }
});

test('next.config.mjs configures serverActions.bodySizeLimit above default 1 MB', () => {
  const configText = fs.readFileSync('next.config.mjs', 'utf8');
  assert.match(configText, /bodySizeLimit:\s*'4mb'/);
});
