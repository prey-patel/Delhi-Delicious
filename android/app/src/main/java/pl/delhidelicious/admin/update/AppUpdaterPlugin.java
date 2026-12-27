package pl.delhidelicious.admin.update;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import pl.delhidelicious.admin.security.TrustedOriginGuard;

/**
 * Verifies, downloads, validates (SHA-256 + package ID + signing certificate), and triggers
 * Android's native PackageInstaller prompt for 1-tap self-hosted APK updates.
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private static final long MAX_APK_BYTES = 120L * 1024L * 1024L;
    private static final int MAX_REDIRECTS = 6;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean downloading = new AtomicBoolean(false);

    @PluginMethod
    public void getInstallerStatus(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        Context ctx = getContext();
        JSObject ret = new JSObject();
        long versionCode = 1L;
        String versionName = "1.0.0";
        boolean isDebuggable = false;

        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            versionCode = PackageInfoCompat.getLongVersionCode(pi);
            if (pi.versionName != null) versionName = pi.versionName;
            if (pi.applicationInfo != null) {
                isDebuggable = (pi.applicationInfo.flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
            }
        } catch (Exception ignored) {}

        boolean canInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
            || ctx.getPackageManager().canRequestPackageInstalls();

        ret.put("versionCode", versionCode);
        ret.put("versionName", versionName);
        ret.put("canRequestPackageInstalls", canInstall);
        ret.put("isDebuggable", isDebuggable);
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        Context ctx = getContext();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                intent.setData(Uri.parse("package:" + ctx.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + ctx.getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
                call.resolve();
            } catch (Exception err) {
                call.reject("Unable to open install permission settings");
            }
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        String downloadUrl = call.getString("downloadUrl", "");
        String expectedSha256 = call.getString("sha256", "");
        Integer expectedVersionCodeObj = call.getInt("versionCode", 0);
        long expectedVersionCode = expectedVersionCodeObj != null ? expectedVersionCodeObj.longValue() : 0L;

        if (expectedSha256 == null || !expectedSha256.matches("(?i)[a-f0-9]{64}") || expectedVersionCode <= 0) {
            call.reject("Missing verified release metadata");
            return;
        }
        if (!isAllowedApkUrl(downloadUrl)) {
            call.reject("Blocked untrusted APK download URL");
            return;
        }

        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("status", "needs_permission");
            ret.put("message", "Allow installing updates from Delhi Delicious in Android Settings.");
            call.resolve(ret);
            return;
        }

        if (!downloading.compareAndSet(false, true)) {
            call.reject("An update download is already in progress");
            return;
        }

        executor.execute(() -> {
            File apkFile = null;
            try {
                File updatesDir = new File(ctx.getCacheDir(), "updates");
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    throw new IllegalStateException("Unable to create update cache directory");
                }
                File[] oldFiles = updatesDir.listFiles();
                if (oldFiles != null) {
                    for (File old : oldFiles) {
                        // Clean up prior APKs so cache stays small
                        //noinspection ResultOfMethodCallIgnored
                        old.delete();
                    }
                }

                apkFile = new File(updatesDir, "delhi-delicious-update.apk");
                String actualSha256 = downloadVerifiedHttpsApk(downloadUrl, apkFile);

                if (expectedSha256 != null && !expectedSha256.trim().isEmpty()) {
                    String normalizedExpected = expectedSha256.trim().toLowerCase(Locale.ROOT);
                    if (!normalizedExpected.equals(actualSha256)) {
                        throw new SecurityException("Update checksum verification failed");
                    }
                }

                PackageManager pm = ctx.getPackageManager();
                long currentVersionCode = 1L;
                PackageInfo installedInfo = getPackageInfoWithSigning(pm, ctx.getPackageName(), false);
                if (installedInfo != null) {
                    currentVersionCode = PackageInfoCompat.getLongVersionCode(installedInfo);
                }

                PackageInfo archiveInfo = getPackageInfoWithSigning(pm, apkFile.getAbsolutePath(), true);
                if (archiveInfo == null || archiveInfo.applicationInfo == null ||
                    (archiveInfo.applicationInfo.flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0 || !ctx.getPackageName().equals(archiveInfo.packageName)) {
                    throw new SecurityException("Downloaded APK does not match app package ID");
                }

                long archiveVersionCode = PackageInfoCompat.getLongVersionCode(archiveInfo);
                if (archiveVersionCode <= currentVersionCode) {
                    throw new IllegalStateException("Downloaded APK is not newer than installed version");
                }
                if (expectedVersionCode > 0 && archiveVersionCode != expectedVersionCode) {
                    throw new SecurityException("Downloaded APK version mismatch");
                }

                if (!doSigningCertificatesMatch(installedInfo, archiveInfo)) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                    JSObject mismatch = new JSObject();
                    mismatch.put("started", false);
                    mismatch.put("status", "signature_mismatch");
                    mismatch.put(
                        "message",
                        "This installed APK uses a different signing key (e.g., an older debug build). Uninstall once and install this release manually — all future updates will work in 1 tap."
                    );
                    call.resolve(mismatch);
                    return;
                }

                Uri contentUri = FileProvider.getUriForFile(
                    ctx,
                    ctx.getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(installIntent);

                JSObject ok = new JSObject();
                ok.put("started", true);
                ok.put("status", "installing");
                ok.put("versionCode", archiveVersionCode);
                ok.put("versionName", archiveInfo.versionName != null ? archiveInfo.versionName : "");
                call.resolve(ok);
            } catch (Exception e) {
                if (apkFile != null && apkFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                }
                call.reject(e.getMessage() != null ? e.getMessage() : "APK update download failed");
            } finally {
                downloading.set(false);
            }
        });
    }

    private String downloadVerifiedHttpsApk(String startUrl, File destFile) throws Exception {
        String currentUrl = startUrl;
        HttpURLConnection conn = null;

        for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
            if (!isAllowedApkUrl(currentUrl)) {
                throw new SecurityException("Blocked untrusted redirect host");
            }
            URL url = new URL(currentUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "DelhiDelicious-AndroidUpdater");

            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                if (location == null || location.isEmpty()) {
                    throw new IllegalStateException("Empty redirect location");
                }
                URL resolved = new URL(url, location);
                currentUrl = resolved.toString();
                continue;
            }
            if (code != HttpURLConnection.HTTP_OK) {
                conn.disconnect();
                throw new IllegalStateException("Download failed with HTTP " + code);
            }

            long contentLength = conn.getContentLengthLong();
            if (contentLength > MAX_APK_BYTES) {
                conn.disconnect();
                throw new SecurityException("APK exceeds maximum allowed size");
            }

            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[16384];
            long totalRead = 0L;
            long lastEmitMs = 0L;

            try (
                InputStream in = new BufferedInputStream(conn.getInputStream());
                FileOutputStream out = new FileOutputStream(destFile, false)
            ) {
                int read;
                while ((read = in.read(buf)) != -1) {
                    totalRead += read;
                    if (totalRead > MAX_APK_BYTES) {
                        throw new SecurityException("APK stream exceeded size limit");
                    }
                    digest.update(buf, 0, read);
                    out.write(buf, 0, read);

                    long now = System.currentTimeMillis();
                    if (now - lastEmitMs >= 150L || (contentLength > 0 && totalRead >= contentLength)) {
                        lastEmitMs = now;
                        JSObject progress = new JSObject();
                        progress.put("downloadedBytes", totalRead);
                        progress.put("totalBytes", contentLength);
                        progress.put("percent", contentLength > 0 ? (int) Math.min(100L, (totalRead * 100L) / contentLength) : -1);
                        notifyListeners("updateProgress", progress, false);
                    }
                }
                out.flush();
            } finally {
                conn.disconnect();
            }

            byte[] hash = digest.digest();
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                hex.append(String.format(Locale.ROOT, "%02x", b & 0xff));
            }
            return hex.toString();
        }
        throw new IllegalStateException("Too many redirects while downloading update");
    }

    private static boolean isAllowedApkUrl(String raw) {
        if (raw == null || raw.trim().isEmpty()) return false;
        try {
            Uri uri = Uri.parse(raw.trim());
            if (!"https".equalsIgnoreCase(uri.getScheme())) return false;
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            return host.equals("github.com")
                || host.endsWith(".github.com")
                || host.equals("githubusercontent.com")
                || host.endsWith(".githubusercontent.com")
                || host.equals("delhi-delicious.vercel.app")
                || host.equals("delhidelicious.pl")
                || host.equals("www.delhidelicious.pl");
        } catch (Exception ignored) {
            return false;
        }
    }

    @SuppressWarnings("deprecation")
    private static PackageInfo getPackageInfoWithSigning(PackageManager pm, String target, boolean isArchivePath) {
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? PackageManager.GET_SIGNING_CERTIFICATES
            : PackageManager.GET_SIGNATURES;
        try {
            return isArchivePath
                ? pm.getPackageArchiveInfo(target, flags)
                : pm.getPackageInfo(target, flags);
        } catch (Exception ignored) {
            return null;
        }
    }

    @SuppressWarnings("deprecation")
    private static boolean doSigningCertificatesMatch(PackageInfo installed, PackageInfo archive) {
        Set<String> installedHashes = extractCertSha256Set(installed);
        Set<String> archiveHashes = extractCertSha256Set(archive);
        if (installedHashes.isEmpty() || archiveHashes.isEmpty()) {
            return false;
        }
        for (String h : archiveHashes) {
            if (installedHashes.contains(h)) return true;
        }
        return false;
    }

    @SuppressWarnings("deprecation")
    private static Set<String> extractCertSha256Set(PackageInfo pi) {
        Set<String> set = new HashSet<>();
        if (pi == null) return set;
        try {
            Signature[] sigs = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                SigningInfo si = pi.signingInfo;
                if (si != null) {
                    sigs = si.hasMultipleSigners() ? si.getApkContentsSigners() : si.getSigningCertificateHistory();
                }
            } else {
                sigs = pi.signatures;
            }
            if (sigs == null) return set;
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            for (Signature sig : sigs) {
                if (sig == null) continue;
                byte[] d = md.digest(sig.toByteArray());
                StringBuilder sb = new StringBuilder(d.length * 2);
                for (byte b : d) sb.append(String.format(Locale.ROOT, "%02x", b & 0xff));
                set.add(sb.toString());
            }
        } catch (Exception ignored) {}
        return set;
    }

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
