// Run with node --test tests/app-update.test.cjs. No database or network access.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

function loadRoute({ authorized = true } = {}) {
  const { outputText } = ts.transpileModule(
    fs.readFileSync('app/api/app-update/route.ts', 'utf8'),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        esModuleInterop: true,
      },
    }
  );
  const exports = {};
  const deps = {
    'next/server': {
      NextResponse: {
        json(body, init = {}) {
          return {
            status: init.status ?? 200,
            headers: init.headers ?? {},
            async json() {
              return body;
            },
          };
        },
      },
    },
    'next/cache': {
      unstable_cache: (fn) => fn,
    },
    '@/lib/auth/guards': {
      async validateUserAccess() {
        if (!authorized) throw new Error('Unauthorized');
        return { userId: 'u-1', role: 'admin' };
      },
    },
  };

  new Function('require', 'exports', outputText)((name) => {
    assert.ok(deps[name], `Missing test dependency mock: ${name}`);
    return deps[name];
  }, exports);

  return exports;
}

test('GET /api/app-update rejects unauthenticated callers with 401', async (t) => {
  let fetchCalled = false;
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    fetchCalled = true;
    throw new Error('Should not fetch when unauthorized');
  };
  t.after(() => {
    globalThis.fetch = origFetch;
  });

  const route = loadRoute({ authorized: false });
  const res = await route.GET(new Request('https://delhidelicious.pl/api/app-update?fresh=1'));
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { ok: false, error: 'Unauthorized' });
  assert.equal(fetchCalled, false);
});

test('GET /api/app-update validates download host, prefers latest.json, and ignores draft or untrusted releases', async (t) => {
  const validPrefix = 'https://github.com/prey-patel/Delhi-Delicious/releases/download/';
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('/releases?per_page=10')) {
      return {
        ok: true,
        async json() {
          return [
            {
              tag_name: 'android-v1.0.99',
              draft: true,
              assets: [{ name: 'app.apk', browser_download_url: `${validPrefix}android-v1.0.99/app.apk` }],
            },
            {
              tag_name: 'android-v1.0.98',
              draft: false,
              assets: [
                {
                  name: 'evil.apk',
                  browser_download_url: 'https://evil.example.com/fake.apk',
                },
              ],
            },
            {
              tag_name: 'android-v1.0.8',
              html_url: 'https://github.com/prey-patel/Delhi-Delicious/releases/tag/android-v1.0.8',
              published_at: '2026-12-26T18:00:00Z',
              draft: false,
              assets: [
                {
                  name: 'Delhi-Delicious-v1.0.8.apk',
                  browser_download_url: `${validPrefix}android-v1.0.8/Delhi-Delicious-v1.0.8.apk`,
                },
                {
                  name: 'latest.json',
                  browser_download_url: `${validPrefix}android-v1.0.8/latest.json`,
                },
              ],
            },
          ];
        },
      };
    }
    if (s.endsWith('/latest.json')) {
      return {
        ok: true,
        async json() {
          return {
            fileName:'Delhi-Delicious-v1.0.8.apk',
            versionCode: 8,
            versionName: '1.0.8',
            sha256: 'a'.repeat(64),
            signed: true,
          };
        },
      };
    }
    throw new Error(`Unexpected fetch URL: ${s}`);
  };
  t.after(() => {
    globalThis.fetch = origFetch;
  });

  const route = loadRoute({ authorized: true });
  const res = await route.GET(new Request('https://delhidelicious.pl/api/app-update?fresh=1'));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.deepEqual(body.latest, {
    versionCode: 8,
    versionName: '1.0.8',
    downloadUrl: `${validPrefix}android-v1.0.8/Delhi-Delicious-v1.0.8.apk`,
    sha256: 'a'.repeat(64),
    signed: true,
    publishedAt: '2026-12-26T18:00:00Z',
    releaseUrl: 'https://github.com/prey-patel/Delhi-Delicious/releases/tag/android-v1.0.8',
  });
});

test('GET /api/app-update rejects release body metadata when latest.json is missing', async (t) => {
  const validPrefix = 'https://github.com/prey-patel/Delhi-Delicious/releases/download/';
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('/releases?per_page=10')) {
      return {
        ok: true,
        async json() {
          return [
            {
              tag_name: 'android-v1.0.9',
              published_at: '2026-12-26T19:00:00Z',
              draft: false,
              body: `versionCode: 9\nsha256: ${'B'.repeat(64)}`,
              assets: [
                {
                  name: 'Delhi-Delicious-v1.0.9.apk',
                  browser_download_url: `${validPrefix}android-v1.0.9/Delhi-Delicious-v1.0.9.apk`,
                },
              ],
            },
          ];
        },
      };
    }
    return { ok: false, async json() { return null; } };
  };
  t.after(() => {
    globalThis.fetch = origFetch;
  });

  const route = loadRoute({ authorized: true });
  const res = await route.GET(new Request('https://delhidelicious.pl/api/app-update?fresh=1'));
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.latest,null);
});

test('reject debug, unsigned and mismatched APK metadata', async t=>{
  const original=globalThis.fetch
  t.after(()=>{globalThis.fetch=original})
  const tag='android-v1.0.10'
  const apk='Delhi-Delicious-v1.0.10.apk'
  const assets=[apk,'latest.json'].map(name=>({name,browser_download_url:'https://github.com/prey-patel/Delhi-Delicious/releases/download/'+tag+'/'+name}))
  for(const patch of [{signed:false},{sha256:''},{fileName:'debug.apk'},{versionCode:9}]){
    globalThis.fetch=async url=>({ok:true,json:async()=>url.endsWith('latest.json')?
      {signed:true,fileName:apk,versionName:'1.0.10',versionCode:10,sha256:'f'.repeat(64),...patch}:
      [{tag_name:tag,assets}]})
    const res=await loadRoute().GET(new Request('https://delhidelicious.pl/api/app-update?fresh=1'))
    assert.equal((await res.json()).latest,null)
  }
})
