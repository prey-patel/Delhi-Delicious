package pl.delhidelicious.admin.push;

import android.content.Context;
import android.webkit.CookieManager;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;
import pl.delhidelicious.admin.alarm.OrderAlarmStore;

/**
 * Reports native notification lifecycle events (received, displayed, acknowledged)
 * and polls /api/notifications/active-alerts as a background fallback using WebView session cookies.
 */
public final class LifecycleReporter {

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();

    private LifecycleReporter() {}

    public static void reportEventAsync(
        Context ctx,
        String event,
        String logId,
        String entityId,
        String kind,
        boolean broadcastAck
    ) {
        final Context appCtx = ctx.getApplicationContext();
        EXECUTOR.execute(() -> {
            try {
                String baseUrl = OrderAlarmStore.getServerBaseUrl(appCtx);
                String cookies = CookieManager.getInstance().getCookie(baseUrl);
                if (cookies == null || cookies.isEmpty()) return;

                URL url = new URL(baseUrl + "/api/notifications/lifecycle");
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(5000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json");
                conn.setRequestProperty("Cookie", cookies);

                JSONObject body = new JSONObject();
                body.put("event", event);
                if (logId != null && !logId.isEmpty()) body.put("logId", logId);
                if (entityId != null && !entityId.isEmpty()) body.put("entityId", entityId);
                if (kind != null && !kind.isEmpty()) body.put("kind", kind);
                body.put("broadcastAck", broadcastAck);

                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(bytes);
                }
                conn.getResponseCode();
                conn.disconnect();
            } catch (Exception ignored) {
                // Best-effort telemetry; never block alarm delivery
            }
        });
    }

    public static JSONObject fetchActiveAlertsSync(Context ctx, String scope) {
        try {
            String baseUrl = OrderAlarmStore.getServerBaseUrl(ctx);
            String cookies = CookieManager.getInstance().getCookie(baseUrl);
            if (cookies == null || cookies.isEmpty()) return null;

            String query = (scope != null && !scope.isEmpty()) ? ("?scope=" + scope) : "";
            URL url = new URL(baseUrl + "/api/notifications/active-alerts" + query);
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(5000);
            conn.setRequestProperty("Cookie", cookies);

            int code = conn.getResponseCode();
            if (code != 200) {
                conn.disconnect();
                return null;
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
            conn.disconnect();
            return new JSONObject(sb.toString());
        } catch (Exception ignored) {
            return null;
        }
    }
}
