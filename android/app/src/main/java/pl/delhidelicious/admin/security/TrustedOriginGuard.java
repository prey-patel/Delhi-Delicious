package pl.delhidelicious.admin.security;

import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import com.getcapacitor.Bridge;
import com.getcapacitor.PluginCall;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Enforces strict origin validation between the WebView page and native Android plugins.
 */
public final class TrustedOriginGuard {

    public static final String DEFAULT_SERVER_URL = "https://delhi-delicious.vercel.app/admin";

    private TrustedOriginGuard() {}

    public static String getTrustedOrigin(Bridge bridge) {
        String configured = bridge != null ? bridge.getServerUrl() : DEFAULT_SERVER_URL;
        if (configured == null || configured.isEmpty()) {
            configured = DEFAULT_SERVER_URL;
        }
        Uri uri = Uri.parse(configured);
        String scheme = uri.getScheme() != null ? uri.getScheme() : "https";
        String host = uri.getHost() != null ? uri.getHost() : "delhi-delicious.vercel.app";
        int port = uri.getPort();
        return port > 0 ? (scheme + "://" + host + ":" + port) : (scheme + "://" + host);
    }

    public static String sanitizeClickPath(String rawPath) {
        if (rawPath == null) return "/admin/orders";
        String trimmed = rawPath.trim();
        if (trimmed.equals("/admin") || trimmed.matches("^/admin/[a-zA-Z0-9/_-]+$")) {
            return trimmed;
        }
        return "/admin/orders";
    }

    public static boolean ensureTrusted(Bridge bridge, PluginCall call) {
        if (bridge == null) {
            if (call != null) call.reject("Bridge unavailable");
            return false;
        }
        String currentUrl = readCurrentWebViewUrl(bridge);
        if (currentUrl == null || currentUrl.isEmpty()) {
            if (call != null) call.reject("Untrusted or uninitialized WebView origin");
            return false;
        }
        Uri current = Uri.parse(currentUrl);
        Uri trusted = Uri.parse(getTrustedOrigin(bridge));

        boolean schemeOk = "https".equalsIgnoreCase(current.getScheme()) &&
            trusted.getScheme() != null && trusted.getScheme().equalsIgnoreCase(current.getScheme());
        String currentHost = current.getHost() != null ? current.getHost().toLowerCase(java.util.Locale.ROOT) : "";
        String trustedHost = trusted.getHost() != null ? trusted.getHost().toLowerCase(java.util.Locale.ROOT) : "";
        boolean hostOk = currentHost.equals(trustedHost)
            || currentHost.equals("delhi-delicious.vercel.app")
            || currentHost.equals("delhidelicious.pl")
            || currentHost.equals("www.delhidelicious.pl");
        int expectedPort = trusted.getPort();
        int actualPort = current.getPort();
        boolean portOk = hostOk && (currentHost.equals(trustedHost) ? (expectedPort == actualPort) : (actualPort == -1 || actualPort == 443));

        if (!schemeOk || !hostOk || !portOk) {
            if (call != null) {
                call.reject("Blocked native bridge call from untrusted origin");
            }
            return false;
        }
        return true;
    }

    private static String readCurrentWebViewUrl(Bridge bridge) {
        WebView webView = bridge.getWebView();
        if (webView == null) return null;
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return webView.getUrl();
        }
        AtomicReference<String> ref = new AtomicReference<>(null);
        CountDownLatch latch = new CountDownLatch(1);
        new Handler(Looper.getMainLooper()).post(() -> {
            try {
                ref.set(webView.getUrl());
            } finally {
                latch.countDown();
            }
        });
        try {
            latch.await(1500, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
        return ref.get();
    }
}
