'use client';

import { useCallback, useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import { Download, ExternalLink, RefreshCw, ShieldCheck, X } from 'lucide-react';
import {
  downloadAndInstallNativeUpdate,
  getNativeInstallerStatus,
  isNativeAndroidApp,
  openNativeInstallPermissionSettings,
  subscribeNativeUpdateProgress,
  type NativeInstallerStatus,
} from '@/lib/native/android-bridge';
import type { AppUpdateReleaseInfo } from '@/app/api/app-update/route';

const CHECK_STORAGE_KEY = 'dd-app-update-check-v2';
const CHECK_TTL_MS = 30 * 60 * 1000;

export function useNativeAppUpdate() {
  const nativeAndroid = typeof window !== 'undefined' && isNativeAndroidApp();
  const [installer, setInstaller] = useState<NativeInstallerStatus | null>(null);
  const [latest, setLatest] = useState<AppUpdateReleaseInfo | null>(null);
  const [checking, setChecking] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [signatureMismatch, setSignatureMismatch] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<number | null>(null);

  const checkForUpdate = useCallback(
    async (force = false) => {
      if (!nativeAndroid || !navigator.onLine) return;
      if (!force) {
        try {
          const raw = sessionStorage.getItem(CHECK_STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as {
              checkedAt?: number;
              latest?: AppUpdateReleaseInfo | null;
            };
            if (parsed.checkedAt && Date.now() - parsed.checkedAt < CHECK_TTL_MS && parsed.latest) {
              setLatest(parsed.latest);
              const status = await getNativeInstallerStatus();
              setInstaller(status);
              return;
            }
          }
        } catch {
          // Ignore session storage failures
        }
      }

      setChecking(true);
      try {
        const [status, res] = await Promise.all([
          getNativeInstallerStatus(),
          fetch(force ? '/api/app-update?fresh=1' : '/api/app-update', { cache: 'no-store' }),
        ]);
        setInstaller(status);
        if (res.ok) {
          const payload = (await res.json()) as { ok?: boolean; latest?: AppUpdateReleaseInfo | null };
          const nextLatest = payload.latest || null;
          setLatest(nextLatest);
          try {
            sessionStorage.setItem(
              CHECK_STORAGE_KEY,
              JSON.stringify({ checkedAt: Date.now(), latest: nextLatest })
            );
          } catch {
            // Ignore session storage failures
          }
        }
      } catch {
        // Update checks are best-effort
      } finally {
        setChecking(false);
      }
    },
    [nativeAndroid]
  );

  useEffect(() => {
    if (!nativeAndroid) return;
    void checkForUpdate(false);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void getNativeInstallerStatus().then((status) => {
          if (status) setInstaller(status);
        });
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [nativeAndroid, checkForUpdate]);

  const installUpdate = useCallback(async () => {
    if (!latest?.signed || !latest.sha256 || downloading) return;
    setErrorMsg(null);
    setSignatureMismatch(false);

    const status = await getNativeInstallerStatus();
    if (status) setInstaller(status);
    if (status && !status.canRequestPackageInstalls) {
      await openNativeInstallPermissionSettings();
      return;
    }

    setDownloading(true);
    setProgressPct(0);
    const unsubscribe = await subscribeNativeUpdateProgress((ev) => {
      if (ev.percent >= 0) setProgressPct(ev.percent);
    });

    try {
      const result = await downloadAndInstallNativeUpdate({
        downloadUrl: latest.downloadUrl,
        sha256: latest.sha256,
        versionCode: latest.versionCode,
      });

      if (result.status === 'needs_permission') {
        await openNativeInstallPermissionSettings();
      } else if (result.status === 'signature_mismatch') {
        setSignatureMismatch(true);
        setErrorMsg(result.message || 'Please uninstall the older build once to switch to release updates.');
      } else if (!result.started) {
        setErrorMsg(result.message || 'Could not start APK update.');
      }
    } finally {
      unsubscribe();
      setDownloading(false);
      setProgressPct(null);
    }
  }, [latest, downloading]);

  const hasUpdate = Boolean(
    nativeAndroid &&
      installer &&
      latest?.signed && latest.sha256 && /^[a-f0-9]{64}$/i.test(latest.sha256) &&
      latest.versionCode > installer.versionCode
  );

  return {
    nativeAndroid,
    installer,
    latest,
    hasUpdate,
    checking,
    downloading,
    progressPct,
    errorMsg,
    signatureMismatch,
    dismissed: Boolean(latest && dismissedVersion === latest.versionCode),
    dismiss: () => setDismissedVersion(latest?.versionCode ?? null),
    checkForUpdate,
    installUpdate,
  };
}

export function AppUpdateBanner() {
  const pl = useLocale() === 'pl';
  const {
    nativeAndroid,
    installer,
    latest,
    hasUpdate,
    downloading,
    progressPct,
    errorMsg,
    signatureMismatch,
    dismissed,
    dismiss,
    installUpdate,
  } = useNativeAppUpdate();

  if (!nativeAndroid || !hasUpdate || !latest || !installer || dismissed) {
    return null;
  }

  const needsPerm = !installer.canRequestPackageInstalls;

  return (
    <div className="bg-amber-500/15 border-b border-amber-500/30 px-3 py-2 text-xs text-foreground">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Download size={15} className="text-amber-700 dark:text-amber-300 shrink-0" />
          <div className="min-w-0">
            <span className="font-semibold">
              {pl
                ? `Dostępna aktualizacja aplikacji v${latest.versionName}`
                : `App update v${latest.versionName} available`}
            </span>{' '}
            <span className="text-muted-foreground">
              ({pl ? `zainstalowana v${installer.versionName}` : `installed v${installer.versionName}`})
            </span>
            {errorMsg && (
              <p className="text-[11px] text-red-600 dark:text-red-400 mt-0.5">{errorMsg}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {signatureMismatch ? (
            <a
              href={latest.downloadUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 text-white px-3 py-1.5 font-semibold hover:bg-amber-700"
            >
              <ExternalLink size={13} />
              {pl ? 'Pobierz APK ręcznie' : 'Download APK'}
            </a>
          ) : (
            <button
              type="button"
              disabled={downloading}
              onClick={() => void installUpdate()}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary text-primary-foreground px-3 py-1.5 font-semibold hover:opacity-90 disabled:opacity-60"
            >
              {downloading ? (
                <>
                  <RefreshCw size={13} className="animate-spin" />
                  {progressPct !== null && progressPct >= 0
                    ? `${progressPct}%`
                    : pl
                      ? 'Pobieranie…'
                      : 'Downloading…'}
                </>
              ) : needsPerm ? (
                <>
                  <ShieldCheck size={13} />
                  {pl ? 'Zezwól na aktualizacje' : 'Allow App Updates'}
                </>
              ) : (
                <>
                  <Download size={13} />
                  {pl ? 'Aktualizuj teraz' : 'Update Now'}
                </>
              )}
            </button>
          )}

          <button
            type="button"
            aria-label={pl ? 'Ukryj na teraz' : 'Dismiss for now'}
            onClick={dismiss}
            className="p-1 rounded hover:bg-black/10 text-muted-foreground"
          >
            <X size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}
