package pl.delhidelicious.admin.push;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Intent;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import pl.delhidelicious.admin.MainActivity;
import pl.delhidelicious.admin.R;
import pl.delhidelicious.admin.alarm.NotificationChannels;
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
                try {
                    ContextCompat.startForegroundService(this, stopIntent);
                } catch (IllegalStateException | SecurityException denied) {
                    OrderAlarmStore.stopForEntityAndKinds(this, entityId, stopKinds);
                }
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

        // One-shot test, reservation, and cancellation pushes stay in the shade without repeating alarm pruning
        if (!isRepeatingAlarmKind(kind)) {
            postOneShotNotification(data, alertKey, kind, entityId, logId);
            return;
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

        try {
            ContextCompat.startForegroundService(this, intent);
        } catch (IllegalStateException | SecurityException denied) {
            // Keep a visible order notification when Android refuses background playback.
            postOneShotNotification(data, alertKey, kind, entityId, logId);
        }
    }

    private static boolean isRepeatingAlarmKind(String kind) {
        return "pending-admin".equals(kind)
            || "approved-kds".equals(kind)
            || "table-service".equals(kind)
            || "delivery-ready".equals(kind);
    }

    private void postOneShotNotification(
        Map<String, String> data,
        String alertKey,
        String kind,
        String entityId,
        String logId
    ) {
        NotificationChannels.ensureCreated(this);
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;

        String title = data.getOrDefault("title", "Delhi Delicious · Notification");
        String body = data.getOrDefault("body", "Tap to open");
        String clickPath = TrustedOriginGuard.sanitizeClickPath(data.get("clickPath"));
        int notifId = "test".equals(kind)
            ? (int) ((System.currentTimeMillis() & 0x7fff) + 900000)
            : (Math.abs(alertKey.hashCode() & 0x7fffffff) + 500000);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra(MainActivity.EXTRA_CLICK_PATH, clickPath);
        openIntent.putExtra(MainActivity.EXTRA_ALERT_KEY, alertKey);

        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, NotificationChannels.channelForKind(kind))
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setOngoing(false)
            .setContentIntent(contentIntent);

        nm.notify(notifId, builder.build());

        if (!logId.isEmpty()) {
            LifecycleReporter.reportEventAsync(this, "displayed", logId, entityId, kind, false);
        }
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
