package pl.delhidelicious.admin.alarm;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;
import pl.delhidelicious.admin.MainActivity;
import pl.delhidelicious.admin.R;
import pl.delhidelicious.admin.push.LifecycleReporter;
import pl.delhidelicious.admin.security.TrustedOriginGuard;

/**
 * Foreground service driving persistent, per-order repeating audible alarms (30s default),
 * 60s escalation, independent multi-order management, and authoritative backend reconciliation.
 */
public class OrderAlarmService extends Service {

    public static final String ACTION_START_OR_UPDATE = "pl.delhidelicious.admin.ALARM_START_OR_UPDATE";
    public static final String ACTION_ACKNOWLEDGE_KEY = "pl.delhidelicious.admin.ALARM_ACK_KEY";
    public static final String ACTION_STOP_TRANSITION = "pl.delhidelicious.admin.ALARM_STOP_TRANSITION";
    public static final String ACTION_SYNC_SNAPSHOT = "pl.delhidelicious.admin.ALARM_SYNC_SNAPSHOT";
    public static final String ACTION_TEST_START = "pl.delhidelicious.admin.ALARM_TEST_START";
    public static final String ACTION_TEST_STOP = "pl.delhidelicious.admin.ALARM_TEST_STOP";

    public static final String EXTRA_ALERT_KEY = "alertKey";
    public static final String EXTRA_KIND = "kind";
    public static final String EXTRA_ENTITY_ID = "entityId";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";
    public static final String EXTRA_CLICK_PATH = "clickPath";
    public static final String EXTRA_ORDER_NUMBER = "orderNumber";
    public static final String EXTRA_ORDER_TYPE = "orderType";
    public static final String EXTRA_TABLE_NUMBER = "tableNumber";
    public static final String EXTRA_LOG_ID = "logId";
    public static final String EXTRA_SOUND = "sound";
    public static final String EXTRA_CONTINUOUS = "continuous";
    public static final String EXTRA_REPEAT_SEC = "repeatSec";
    public static final String EXTRA_ESCALATE_SEC = "escalateSec";
    public static final String EXTRA_VOLUME = "volume";
    public static final String EXTRA_VIBRATE = "vibrate";
    public static final String EXTRA_ESCALATED = "escalated";
    public static final String EXTRA_STOP_KINDS = "stopKinds";
    public static final String EXTRA_SNAPSHOT_JSON = "snapshotJson";

    private static final int SUMMARY_NOTIFICATION_ID = 1001;
    private static final String TEST_ALERT_KEY = "test:alarm";
    private static final long TICK_INTERVAL_MS = 1000L;
    private static final long SERVER_RECONCILE_INTERVAL_MS = 30000L;
    private static final long TEST_TIMEOUT_MS = 90000L;
    private static final long BURST_DURATION_MS = 10000L;
    private static final long CONTINUOUS_VIBRATE_INTERVAL_MS = 8000L;
    private static final long ESCALATED_VIBRATE_INTERVAL_MS = 4000L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService networkExecutor = Executors.newSingleThreadExecutor();
    private AlarmSoundPlayer soundPlayer;
    private PowerManager.WakeLock wakeLock;
    private final AlertPolicy localPolicy = new AlertPolicy();
    private boolean foregroundStarted = false;
    private long lastServerReconcileMs = 0L;
    private long lastVibrateAtMs = 0L;

    private final Runnable stopBurstRunnable = () -> {
        if (soundPlayer != null) {
            soundPlayer.stop();
        }
    };

    private final Runnable tickRunnable = new Runnable() {
        @Override
        public void run() {
            onAlarmTick();
            if (!OrderAlarmStore.listActive(OrderAlarmService.this).isEmpty()) {
                handler.postDelayed(this, TICK_INTERVAL_MS);
            }
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationChannels.ensureCreated(this);
        OrderAlarmStore.ensureLoaded(this);
        soundPlayer = new AlarmSoundPlayer(this);
        // Delay first background reconciliation tick so fresh FCM arrivals are never wiped mid-flight
        lastServerReconcileMs = System.currentTimeMillis();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        NotificationChannels.ensureCreated(this);
        ensureForegroundSummary();

        if (intent != null && intent.getAction() != null) {
            String action = intent.getAction();
            switch (action) {
                case ACTION_START_OR_UPDATE:
                    handleStartOrUpdate(intent);
                    break;
                case ACTION_ACKNOWLEDGE_KEY:
                    String key = intent.getStringExtra(EXTRA_ALERT_KEY);
                if (TEST_ALERT_KEY.equals(key)) handleAcknowledgeKey(key);
                else if (key != null) {
                    localPolicy.snooze(key, android.os.SystemClock.elapsedRealtime());
                    if (soundPlayer != null) soundPlayer.stop();
                }
                    break;
                case ACTION_STOP_TRANSITION:
                    handleStopTransition(
                        intent.getStringExtra(EXTRA_ENTITY_ID),
                        intent.getStringArrayListExtra(EXTRA_STOP_KINDS)
                    );
                    break;
                case ACTION_SYNC_SNAPSHOT:
                    handleSyncSnapshot(intent.getStringExtra(EXTRA_SNAPSHOT_JSON));
                    break;
                case ACTION_TEST_START:
                    handleStartTestAlarm(intent);
                    break;
                case ACTION_TEST_STOP:
                    handleAcknowledgeKey(TEST_ALERT_KEY);
                    break;
            }
        }

        List<OrderAlarmStore.AlarmItem> remaining = OrderAlarmStore.listActive(this);
        if (remaining.isEmpty()) {
            shutdownServiceCleanly();
            return START_NOT_STICKY;
        }

        updateSummaryNotification(remaining.size());
        handler.removeCallbacks(tickRunnable);
        handler.post(tickRunnable);
        return START_STICKY;
    }

    private void ensureForegroundSummary() {
        Notification summary = buildSummaryNotification(Math.max(1, OrderAlarmStore.listActive(this).size()));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(SUMMARY_NOTIFICATION_ID, summary, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        } else {
            startForeground(SUMMARY_NOTIFICATION_ID, summary);
        }
        foregroundStarted = true;
    }

    private void updateSummaryNotification(int count) {
        if (!foregroundStarted) return;
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            nm.notify(SUMMARY_NOTIFICATION_ID, buildSummaryNotification(count));
        }
    }

    private Notification buildSummaryNotification(int count) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra(MainActivity.EXTRA_CLICK_PATH, "/admin/orders");
        PendingIntent pi = PendingIntent.getActivity(
            this,
            SUMMARY_NOTIFICATION_ID,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        return new NotificationCompat.Builder(this, NotificationChannels.CHANNEL_ALARM_SERVICE)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Delhi Delicious · Active Alerts (" + count + ")")
            .setContentText("Alarms remain active until orders are accepted, rejected or resolved")
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(pi)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build();
    }

    private void handleStartOrUpdate(Intent intent) {
        String alertKey = intent.getStringExtra(EXTRA_ALERT_KEY);
        if (alertKey == null || alertKey.isEmpty()) return;

        String sound = nonNull(intent.getStringExtra(EXTRA_SOUND), OrderAlarmStore.getDefaultSound(this));
        boolean continuous = intent.getBooleanExtra(EXTRA_CONTINUOUS, OrderAlarmStore.getDefaultContinuous(this));

        OrderAlarmStore.AlarmItem item = new OrderAlarmStore.AlarmItem(
            alertKey,
            nonNull(intent.getStringExtra(EXTRA_KIND), "pending-admin"),
            nonNull(intent.getStringExtra(EXTRA_ENTITY_ID), ""),
            nonNull(intent.getStringExtra(EXTRA_TITLE), "Delhi Delicious · New Order"),
            nonNull(intent.getStringExtra(EXTRA_BODY), "Tap to open order"),
            TrustedOriginGuard.sanitizeClickPath(intent.getStringExtra(EXTRA_CLICK_PATH)),
            nonNull(intent.getStringExtra(EXTRA_ORDER_NUMBER), ""),
            nonNull(intent.getStringExtra(EXTRA_ORDER_TYPE), ""),
            nonNull(intent.getStringExtra(EXTRA_TABLE_NUMBER), ""),
            nonNull(intent.getStringExtra(EXTRA_LOG_ID), ""),
            System.currentTimeMillis(),
            sound,
            continuous,
            intent.getIntExtra(EXTRA_REPEAT_SEC, 30),
            intent.getIntExtra(EXTRA_ESCALATE_SEC, 60),
            intent.getIntExtra(EXTRA_VOLUME, 95),
            intent.getBooleanExtra(EXTRA_VIBRATE, true),
            intent.getBooleanExtra(EXTRA_ESCALATED, false),
            0L
        );

        boolean insertedOrUpdated = OrderAlarmStore.upsertAlarm(this, item);
        if (!insertedOrUpdated) return;

        postOrderNotification(item);
        if (!item.logId.isEmpty()) {
            LifecycleReporter.reportEventAsync(this, "displayed", item.logId, item.entityId, item.kind, false);
        }
    }

    private void handleAcknowledgeKey(String alertKey) {
        if (alertKey == null || alertKey.isEmpty()) return;
        OrderAlarmStore.AlarmItem removed = OrderAlarmStore.acknowledgeAlarm(this, alertKey);
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            int notifId = removed != null
                ? removed.notificationId()
                : (Math.abs(alertKey.hashCode() & 0x7fffffff) + 2000);
            nm.cancel(notifId);
        }
    }

    private void handleStopTransition(String entityId, List<String> stopKinds) {
        if (entityId == null || entityId.isEmpty()) return;
        List<String> kinds = (stopKinds != null && !stopKinds.isEmpty())
            ? stopKinds
            : List.of("pending-admin", "approved-kds", "delivery-ready", "table-service");
        List<OrderAlarmStore.AlarmItem> removed = OrderAlarmStore.stopForEntityAndKinds(this, entityId, kinds);
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm != null) {
            for (String k : kinds) {
                int notifId = Math.abs((k + ":" + entityId).hashCode() & 0x7fffffff) + 2000;
                nm.cancel(notifId);
            }
            for (OrderAlarmStore.AlarmItem item : removed) {
                nm.cancel(item.notificationId());
            }
        }
    }

    private void handleSyncSnapshot(String snapshotJson) {
        if (snapshotJson == null || snapshotJson.isEmpty()) return;
        try {
            JSONObject root = new JSONObject(snapshotJson);
            JSONArray alerts = root.optJSONArray("alerts");
            JSONObject cfg = root.optJSONObject("config");
            int repeatSec = cfg != null ? cfg.optInt("repeatSec", 30) : 30;
            int escalateSec = cfg != null ? cfg.optInt("escalateSec", 60) : 60;
            int volume = cfg != null ? cfg.optInt("volume", 95) : 95;
            boolean vibrate = cfg == null || cfg.optBoolean("vibrate", true);
            String sound = cfg != null
                ? cfg.optString("sound", OrderAlarmStore.getDefaultSound(this))
                : OrderAlarmStore.getDefaultSound(this);
            boolean continuous = cfg != null
                ? cfg.optBoolean("continuous", OrderAlarmStore.getDefaultContinuous(this))
                : OrderAlarmStore.getDefaultContinuous(this);
            boolean complete = cfg != null && cfg.optBoolean("complete", false);
            boolean pruneMissing = complete && alerts != null && cfg.optBoolean("pruneMissing", false);
            long requestStarted = cfg == null ? 0L : cfg.optLong("requestStarted", 0L);
            List<String> managedKinds = new ArrayList<>();
            if (cfg != null) {
                JSONArray mk = cfg.optJSONArray("managedKinds");
                if (mk != null) {
                    for (int i = 0; i < mk.length(); i++) {
                        String val = mk.optString(i, "");
                        if (!val.isEmpty()) managedKinds.add(val);
                    }
                }
            }
            OrderAlarmStore.saveDefaults(this, sound, continuous);

            List<String> activeKeysFromServer = new ArrayList<>();
            if (alerts != null) {
                for (int i = 0; i < alerts.length(); i++) {
                    JSONObject obj = alerts.optJSONObject(i);
                    if (obj == null) return;
                    String alertKey = obj.optString("alertKey", "");
                    if (alertKey.isEmpty()) return;
                    activeKeysFromServer.add(alertKey);
                    if (complete) OrderAlarmStore.acceptConfirmedActive(this, alertKey, requestStarted);
                    OrderAlarmStore.AlarmItem item = new OrderAlarmStore.AlarmItem(
                        alertKey,
                        obj.optString("kind", "pending-admin"),
                        obj.optString("entityId", ""),
                        obj.optString("title", "Delhi Delicious · Order"),
                        obj.optString("body", ""),
                        TrustedOriginGuard.sanitizeClickPath(obj.optString("clickPath", "/admin/orders")),
                        obj.optString("orderNumber", ""),
                        obj.optString("orderType", ""),
                        obj.optString("tableNumber", ""),
                        "",
                        System.currentTimeMillis(),
                        obj.optString("sound", sound),
                        obj.optBoolean("continuous", continuous),
                        obj.optInt("repeatSec", repeatSec),
                        obj.optInt("escalateSec", escalateSec),
                        obj.optInt("volume", volume),
                        obj.optBoolean("vibrate", vibrate),
                        obj.optBoolean("escalated", false),
                        0L
                    );
                    if (OrderAlarmStore.upsertAlarm(this, item)) {
                        postOrderNotification(item);
                    }
                }
            }

            // Only prune alarms within the explicit managedKinds scope that are no longer active on server
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (pruneMissing && !managedKinds.isEmpty()) {
                for (OrderAlarmStore.AlarmItem current : OrderAlarmStore.listActive(this)) {
                    if (TEST_ALERT_KEY.equals(current.alertKey) || "test".equals(current.kind)) continue;
                    if (!managedKinds.contains(current.kind)) continue;
                    if (AlertPolicy.canRetire(complete, true, activeKeysFromServer.contains(current.alertKey),
                            current.createdAtMs, requestStarted)) {
                        localPolicy.clear(current.alertKey);
                        OrderAlarmStore.acknowledgeAlarm(this, current.alertKey);
                        if (nm != null) nm.cancel(current.notificationId());
                    }
                }
            }
            if (OrderAlarmStore.listActive(this).isEmpty()) {
                shutdownServiceCleanly();
            }
        } catch (Exception ignored) {}
    }

    private void handleStartTestAlarm(Intent intent) {
        OrderAlarmStore.clearAcknowledgementMemory(this, TEST_ALERT_KEY);
        String sound = nonNull(intent.getStringExtra(EXTRA_SOUND), OrderAlarmStore.getDefaultSound(this));
        boolean continuous = intent.getBooleanExtra(EXTRA_CONTINUOUS, OrderAlarmStore.getDefaultContinuous(this));
        OrderAlarmStore.AlarmItem item = new OrderAlarmStore.AlarmItem(
            TEST_ALERT_KEY,
            "test",
            "test",
            "Delhi Delicious · Test Loud Alarm",
            "Tap Acknowledge to stop test alarm",
            "/admin/settings#notifications",
            "TEST",
            "test",
            "",
            "",
            System.currentTimeMillis(),
            sound,
            continuous,
            continuous ? 0 : 15,
            30,
            intent.getIntExtra(EXTRA_VOLUME, 95),
            intent.getBooleanExtra(EXTRA_VIBRATE, true),
            false,
            0L
        );
        OrderAlarmStore.upsertAlarm(this, item);
        postOrderNotification(item);
    }

    private void postOrderNotification(OrderAlarmStore.AlarmItem item) {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (nm == null) return;

        // Tapping notification opens the exact order/KDS screen WITHOUT stopping the alarm (Requirement 3)
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openIntent.putExtra(MainActivity.EXTRA_CLICK_PATH, item.clickPath);
        openIntent.putExtra(MainActivity.EXTRA_ALERT_KEY, item.alertKey);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            item.notificationId(),
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        // Explicit "Acknowledge" button stops only this order's alarm
        Intent ackIntent = new Intent(this, OrderNotificationActionReceiver.class);
        ackIntent.setAction(OrderNotificationActionReceiver.ACTION_ACKNOWLEDGE);
        ackIntent.putExtra(OrderNotificationActionReceiver.EXTRA_ALERT_KEY, item.alertKey);
        ackIntent.putExtra(OrderNotificationActionReceiver.EXTRA_ENTITY_ID, item.entityId);
        ackIntent.putExtra(OrderNotificationActionReceiver.EXTRA_KIND, item.kind);
        ackIntent.putExtra(OrderNotificationActionReceiver.EXTRA_LOG_ID, item.logId);
        PendingIntent ackPending = PendingIntent.getBroadcast(
            this,
            item.notificationId() + 50000,
            ackIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String title = item.escalated ? ("[URGENT] " + item.title) : item.title;
        String channelId = NotificationChannels.channelForKind(item.kind);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(item.body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(item.body))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(false)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(contentIntent)
            .addAction(0, "Snooze 30s", ackPending);

        if (TEST_ALERT_KEY.equals(item.alertKey) || localPolicy.muted(item.alertKey, android.os.SystemClock.elapsedRealtime())) {
            builder.setSilent(true);
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE || nm.canUseFullScreenIntent()) {
            builder.setFullScreenIntent(contentIntent, true);
        }

        nm.notify(item.notificationId(), builder.build());
    }

    private void onAlarmTick() {
        List<OrderAlarmStore.AlarmItem> items = OrderAlarmStore.listActive(this);
        if (items.isEmpty()) {
            shutdownServiceCleanly();
            return;
        }

        acquireShortWakeLock();

        long now = System.currentTimeMillis();
        boolean audible = false;
        boolean anyContinuous = false;
        boolean shouldRingBurst = false;
        boolean anyEscalated = false;
        boolean waitForInitialChannelChime = !items.isEmpty();
        int maxVolume = 15;
        boolean anyVibrate = false;
        String activeSound = AlarmSoundPlayer.ONLY_SOUND;

        for (OrderAlarmStore.AlarmItem item : items) {
            if (TEST_ALERT_KEY.equals(item.alertKey) && now - item.createdAtMs > TEST_TIMEOUT_MS) {
                handleAcknowledgeKey(TEST_ALERT_KEY);
                continue;
            }
            if (localPolicy.muted(item.alertKey, android.os.SystemClock.elapsedRealtime())) {
                item.lastRangAtMs = 0L;
                continue;
            }
            audible = true;
            if (TEST_ALERT_KEY.equals(item.alertKey) || (now - item.createdAtMs) >= 1000L) {
                waitForInitialChannelChime = false;
            }

            long ageSec = Math.max(0L, (now - item.createdAtMs) / 1000L);
            boolean escalatedNow = item.escalated || ageSec >= item.escalateSec;
            anyEscalated = anyEscalated || escalatedNow;
            maxVolume = Math.max(maxVolume, item.volume);
            anyVibrate = anyVibrate || item.vibrate;

            boolean isContinuous = item.continuous || item.repeatSec <= 0;
            if (isContinuous) {
                anyContinuous = true;
                if (item.lastRangAtMs == 0L || (escalatedNow && !item.escalated)) {
                    OrderAlarmStore.markRang(this, item.alertKey, now, escalatedNow);
                }
            } else {
                long repeatMs = item.repeatSec * 1000L;
                if (item.lastRangAtMs == 0L && ageSec >= 1L || item.lastRangAtMs != 0L && (now - item.lastRangAtMs) >= repeatMs) {
                    shouldRingBurst = true;
                    OrderAlarmStore.markRang(this, item.alertKey, now, escalatedNow);
                }
            }

            if (escalatedNow && !item.escalated) {
                item.escalated = true;
                postOrderNotification(item);
            }
        }

        if (OrderAlarmStore.listActive(this).isEmpty()) {
            shutdownServiceCleanly();
            return;
        }

        int effectiveVolume = anyEscalated ? 100 : maxVolume;

        if (!audible) {
            if (soundPlayer != null) soundPlayer.stop();
        } else if (anyContinuous) {
            handler.removeCallbacks(stopBurstRunnable);
            if (!waitForInitialChannelChime && soundPlayer != null) {
                soundPlayer.startContinuous(activeSound, effectiveVolume, anyEscalated);
            }
            long vibInterval = anyEscalated ? ESCALATED_VIBRATE_INTERVAL_MS : CONTINUOUS_VIBRATE_INTERVAL_MS;
            if (anyVibrate && (lastVibrateAtMs == 0L || now - lastVibrateAtMs >= vibInterval)) {
                lastVibrateAtMs = now;
                triggerVibration(anyEscalated);
            }
        } else if (shouldRingBurst && !waitForInitialChannelChime) {
            handler.removeCallbacks(stopBurstRunnable);
            if (!waitForInitialChannelChime && soundPlayer != null) {
                soundPlayer.startContinuous(activeSound, effectiveVolume, anyEscalated);
            }
            handler.postDelayed(stopBurstRunnable, BURST_DURATION_MS);
            if (anyVibrate) {
                lastVibrateAtMs = now;
                triggerVibration(anyEscalated);
            }
        }

        if (now - lastServerReconcileMs >= SERVER_RECONCILE_INTERVAL_MS) {
            lastServerReconcileMs = now;
            reconcileWithServerAsync();
        }
    }

    private void reconcileWithServerAsync() {
        networkExecutor.execute(() -> {
            long requestStarted = System.currentTimeMillis();
            JSONObject resp = LifecycleReporter.fetchActiveAlertsSync(this, "");
            if (resp != null && resp.optBoolean("ok", false)) {
                try {
                    if (!resp.optBoolean("complete", false)) return;
                    resp.getJSONObject("config").put("requestStarted", requestStarted);
                    handler.post(() -> handleSyncSnapshot(resp.toString()));
                } catch (org.json.JSONException ignored) { /* retain active alarms */ }
            }
        });
    }

    private void triggerVibration(boolean escalated) {
        try {
            Vibrator vib = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vib != null && vib.hasVibrator()) {
                long[] pattern = escalated
                    ? new long[]{0, 600, 150, 600, 150, 600}
                    : new long[]{0, 450, 200, 450};
                vib.vibrate(VibrationEffect.createWaveform(pattern, -1));
            }
        } catch (Exception ignored) {}
    }

    private void acquireShortWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                if (wakeLock == null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DelhiDelicious:AlarmRing");
                    wakeLock.setReferenceCounted(false);
                }
                wakeLock.acquire(10000L);
            }
        } catch (Exception ignored) {}
    }

    private void shutdownServiceCleanly() {
        handler.removeCallbacks(tickRunnable);
        handler.removeCallbacks(stopBurstRunnable);
        lastVibrateAtMs = 0L;
        if (soundPlayer != null) {
            soundPlayer.stop();
        }
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {}
        if (foregroundStarted) {
            stopForeground(STOP_FOREGROUND_REMOVE);
            foregroundStarted = false;
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(tickRunnable);
        handler.removeCallbacks(stopBurstRunnable);
        if (soundPlayer != null) {
            soundPlayer.stop();
        }
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {}
        networkExecutor.shutdownNow();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private static String nonNull(String value, String fallback) {
        return value != null ? value : fallback;
    }
}
