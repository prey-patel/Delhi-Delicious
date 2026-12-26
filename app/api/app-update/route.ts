import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { validateUserAccess } from '@/lib/auth/guards';

export type AppUpdateReleaseInfo = {
  versionCode: number;
  versionName: string;
  downloadUrl: string;
  sha256: string | null;
  signed: boolean;
  publishedAt: string | null;
  releaseUrl: string;
};

type GitHubAsset = {
  name?: string;
  browser_download_url?: string;
};

type GitHubRelease = {
  tag_name?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  body?: string;
  assets?: GitHubAsset[];
};

const EXPECTED_DOWNLOAD_PREFIX =
  'https://github.com/prey-patel/Delhi-Delicious/releases/download/';

async function fetchLatestAndroidReleaseUncached(): Promise<AppUpdateReleaseInfo | null> {
  try {
    const res = await fetch(
      'https://api.github.com/repos/prey-patel/Delhi-Delicious/releases?per_page=10',
      {
        headers: {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'DelhiDelicious-AppUpdater',
        },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!res.ok) return null;

    const releases = (await res.json().catch(() => null)) as GitHubRelease[] | null;
    if (!Array.isArray(releases)) return null;

    for (const rel of releases) {
      if (rel.draft || !rel.tag_name?.startsWith('android-v')) continue;
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const apkAsset = assets.find(
        (a) =>
          typeof a.name === 'string' &&
          a.name.endsWith('.apk') &&
          typeof a.browser_download_url === 'string' &&
          a.browser_download_url.startsWith(EXPECTED_DOWNLOAD_PREFIX)
      );
      if (!apkAsset?.browser_download_url) continue;

      let versionCode = 0;
      let versionName = rel.tag_name.replace(/^android-v/, '');
      let sha256: string | null = null;
      let signed = true;

      const metaAsset = assets.find(
        (a) =>
          a.name === 'latest.json' &&
          typeof a.browser_download_url === 'string' &&
          a.browser_download_url.startsWith(EXPECTED_DOWNLOAD_PREFIX)
      );

      if (metaAsset?.browser_download_url) {
        try {
          const metaRes = await fetch(metaAsset.browser_download_url, {
            headers: { 'User-Agent': 'DelhiDelicious-AppUpdater' },
            signal: AbortSignal.timeout(4000),
          });
          if (metaRes.ok) {
            const meta = (await metaRes.json().catch(() => null)) as {
              versionCode?: unknown;
              versionName?: unknown;
              sha256?: unknown;
              signed?: unknown;
            } | null;
            if (typeof meta?.versionCode === 'number' && Number.isFinite(meta.versionCode)) {
              versionCode = Math.floor(meta.versionCode);
            }
            if (typeof meta?.versionName === 'string' && meta.versionName.trim()) {
              versionName = meta.versionName.trim();
            }
            if (typeof meta?.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(meta.sha256)) {
              sha256 = meta.sha256.toLowerCase();
            }
            if (typeof meta?.signed === 'boolean') {
              signed = meta.signed;
            }
          }
        } catch {
          // Fallback to parsing tag and body below
        }
      }

      if (versionCode <= 0) {
        const bodyMatch = rel.body?.match(/versionCode:\s*(\d+)/i);
        const tagRunMatch = versionName.match(/^\d+\.\d+\.(\d+)$/);
        versionCode = Number(bodyMatch?.[1] || tagRunMatch?.[1] || 0);
      }
      if (!sha256) {
        const shaMatch = rel.body?.match(/sha256:\s*([a-f0-9]{64})/i);
        if (shaMatch?.[1]) sha256 = shaMatch[1].toLowerCase();
      }
      if (versionCode <= 0) continue;

      return {
        versionCode,
        versionName,
        downloadUrl: apkAsset.browser_download_url,
        sha256,
        signed,
        publishedAt: rel.published_at || null,
        releaseUrl:
          typeof rel.html_url === 'string' && rel.html_url.startsWith('https://github.com/')
            ? rel.html_url
            : 'https://github.com/prey-patel/Delhi-Delicious/releases',
      };
    }

    return null;
  } catch {
    return null;
  }
}

const getCachedLatestAndroidRelease = unstable_cache(
  async () => fetchLatestAndroidReleaseUncached(),
  ['android-app-latest-release-v1'],
  { revalidate: 60 }
);

export async function GET(request: Request) {
  try {
    await validateUserAccess();
  } catch {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  const url = new URL(request.url);
  const fresh = url.searchParams.get('fresh') === '1';
  const latest = fresh
    ? await fetchLatestAndroidReleaseUncached()
    : await getCachedLatestAndroidRelease();

  return NextResponse.json(
    { ok: true, latest },
    { headers: { 'Cache-Control': 'private, no-store' } }
  );
}
