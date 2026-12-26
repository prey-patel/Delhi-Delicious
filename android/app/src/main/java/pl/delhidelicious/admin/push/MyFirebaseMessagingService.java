package pl.delhidelicious.admin.push;

import android.content.Intent;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import pl.delhidelicious.admin.alarm.OrderAlarmService;
import pl.delhidelicious.admin.alarm.OrderAlarmStore;
import pl.delhidelicious.admin.security.TrustedOriginGuard;

/**
 * Custom FirebaseMessagingService replacing Capacitor's default service.
 * Processes high-priority data-only FCM messages across foreground, background, and locked states,
 * verifies freshness, handles cross-device STOP_ALARM cancellations, and reports lifecycle telemetry.
 */
public class MyFirebaseMessagingService extends MessagingService {

    private static final long MAX_ALERT_AGE_MS = 15 * 60 * 1000L;

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Map<String, String> data = remoteMessage.getData();
        if (data == null || data.isEmpty()) return;

        String action = data.getOrDefault("action", "ALERT");
        String entityId = data.getOrDefault("entityId", "");
        String kind = data.getOrDefault("kind", "pending-admin");
        String alertKey = data.getOrDefault("alertKey", kind + ":" + entityId);
        String logId = data.getOrDefault("logId", "");

        if (!logId.isEmpty() && !"STOP_ALARM".equals(action)) {
            LifecycleReporter.reportEventAsync(this, "received", logId, entityId, kind, false);
        }

        if ("STOP_ALARM".equals(action) || "order-acknowledged".equals(kind)) {
            String stopKindsRaw = data.getOrDefault("stopKinds", "");
            ArrayList<String> stopKinds = new ArrayList<>();
            if (!stopKindsRaw.isEmpty()) {
                stopKinds.addAll(Arrays.asList(stopKindsRaw.split(",")));
            }
            if (!OrderAlarmStore.listActive(this).isEmpty()) {
                Intent stopIntent = new Intent(this, OrderAlarmService.class);
                stopIntent.setAction(OrderAlarmService.ACTION_STOP_TRANSITION);
                stopIntent.putExtra(OrderAlarmService.EXTRA_ENTITY_ID, entityId);
                stopIntent.putStringArrayListExtra(OrderAlarmService.EXTRA_STOP_KINDS, stopKinds);
                ContextCompat.startForegroundService(this, stopIntent);
            } else {
                List<String> fallbackKinds = stopKinds.isEmpty()
                    ? List.of("pending-admin", "approved-kds", "delivery-ready", "table-service")
                    : stopKinds;
                OrderAlarmStore.stopForEntityAndKinds(this, entityId, fallbackKinds);
            }
            return;
        }

        // Prevent delayed/stale FCM notifications from ringing for already processed orders
        String sentAtStr = data.get("sentAt");
        if (sentAtStr != null && !sentAtStr.isEmpty()) {
            try {
                long sentMs = Instant.parse(sentAtStr).toEpochMilli();
                if (System.currentTimeMillis() - sentMs > MAX_ALERT_AGE_MS) {
                    return;
                }
            } catch (Exception ignored) {}
        }

        if (OrderAlarmStore.wasRecentlyAcknowledged(this, alertKey)) {
            return;
        }

        Intent intent = new Intent(this, OrderAlarmService.class);
        intent.setAction(OrderAlarmService.ACTION_START_OR_UPDATE);
        intent.putExtra(OrderAlarmService.EXTRA_ALERT_KEY, alertKey);
        intent.putExtra(OrderAlarmService.EXTRA_KIND, kind);
        intent.putExtra(OrderAlarmService.EXTRA_ENTITY_ID, entityId);
        intent.putExtra(OrderAlarmService.EXTRA_TITLE, data.getOrDefault("title", "Delhi Delicious · Order Alert"));
        intent.putExtra(OrderAlarmService.EXTRA_BODY, data.getOrDefault("body", "Tap to open"));
        intent.putExtra(OrderAlarmService.EXTRA_CLICK_PATH, TrustedOriginGuard.sanitizeClickPath(data.get("clickPath")));
        intent.putExtra(OrderAlarmService.EXTRA_ORDER_NUMBER, data.getOrDefault("orderNumber", ""));
        intent.putExtra(OrderAlarmService.EXTRA_ORDER_TYPE, data.getOrDefault("orderType", ""));
        intent.putExtra(OrderAlarmService.EXTRA_TABLE_NUMBER, data.getOrDefault("tableNumber", ""));
        intent.putExtra(OrderAlarmService.EXTRA_LOG_ID, logId);
        intent.putExtra(
            OrderAlarmService.EXTRA_SOUND,
            data.getOrDefault("sound", OrderAlarmStore.getDefaultSound(this))
        );
        intent.putExtra(
            OrderAlarmService.EXTRA_CONTINUOUS,
            !"false".equalsIgnoreCase(data.getOrDefault("continuous", String.valueOf(OrderAlarmStore.getDefaultContinuous(this))))
        );
        intent.putExtra(OrderAlarmService.EXTRA_REPEAT_SEC, parseIntSafe(data.get("repeatSec"), 30));
        intent.putExtra(OrderAlarmService.EXTRA_ESCALATE_SEC, parseIntSafe(data.get("escalateSec"), 60));
        intent.putExtra(OrderAlarmService.EXTRA_VOLUME, parseIntSafe(data.get("volume"), 95));
        intent.putExtra(OrderAlarmService.EXTRA_VIBRATE, !"false".equalsIgnoreCase(data.get("vibrate")));
        intent.putExtra(OrderAlarmService.EXTRA_ESCALATED, "true".equalsIgnoreCase(data.get("escalated")));

        ContextCompat.startForegroundService(this, intent);
    }

    private static int parseIntSafe(String raw, int fallback) {
        if (raw == null || raw.isEmpty()) return fallback;
        try {
            return Integer.parseInt(raw);
        } catch (NumberFormatException ignored) {
            return fallback;
        }
    }
}
