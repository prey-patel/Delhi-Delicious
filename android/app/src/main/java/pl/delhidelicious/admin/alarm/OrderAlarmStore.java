package pl.delhidelicious.admin.alarm;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Thread-safe, persistent store tracking independent alarms per order/request (keyed by alertKey)
 * plus a short-lived recently-acknowledged registry to prevent delayed FCM replays.
 */
public final class OrderAlarmStore {

    private static final String PREFS_NAME = "dd_alarm_store";
    private static final String KEY_ACTIVE = "active_alarms_json";
    private static final String KEY_ACKED = "acked_alarms_json";
    private static final String KEY_SERVER_BASE = "server_base_url";
    private static final String KEY_DEFAULT_SOUND = "default_alarm_sound";
    private static final String KEY_DEFAULT_CONTINUOUS = "default_alarm_continuous";
    private static final long ACK_MEMORY_TTL_MS = 20 * 60 * 1000L;

    public static final class AlarmItem {
        public final String alertKey;
        public final String kind;
        public final String entityId;
        public final String title;
        public final String body;
        public final String clickPath;
        public final String orderNumber;
        public final String orderType;
        public final String tableNumber;
        public final String logId;
        public final long createdAtMs;
        public String sound;
        public boolean continuous;
        public int repeatSec;
        public int escalateSec;
        public int volume;
        public boolean vibrate;
        public boolean escalated;
        public long lastRangAtMs;

        public AlarmItem(
            String alertKey,
            String kind,
            String entityId,
            String title,
            String body,
            String clickPath,
            String orderNumber,
            String orderType,
            String tableNumber,
            String logId,
            long createdAtMs,
            String sound,
            boolean continuous,
            int repeatSec,
            int escalateSec,
            int volume,
            boolean vibrate,
            boolean escalated,
            long lastRangAtMs
        ) {
            this.alertKey = alertKey;
            this.kind = kind;
            this.entityId = entityId;
            this.title = title;
            this.body = body;
            this.clickPath = clickPath;
            this.orderNumber = orderNumber;
            this.orderType = orderType;
            this.tableNumber = tableNumber;
            this.logId = logId;
            this.createdAtMs = createdAtMs;
            this.sound = AlarmSoundPlayer.normalizeSound(sound);
            this.continuous = continuous;
            this.repeatSec = repeatSec <= 0 ? 0 : Math.max(8, repeatSec);
            this.escalateSec = Math.max(30, escalateSec);
            this.volume = Math.max(10, Math.min(100, volume));
            this.vibrate = vibrate;
            this.escalated = escalated;
            this.lastRangAtMs = lastRangAtMs;
        }

        public int notificationId() {
            return Math.abs(alertKey.hashCode() & 0x7fffffff) + 2000;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("alertKey", alertKey);
                obj.put("kind", kind);
                obj.put("entityId", entityId);
                obj.put("title", title);
                obj.put("body", body);
                obj.put("clickPath", clickPath);
                obj.put("orderNumber", orderNumber);
                obj.put("orderType", orderType);
                obj.put("tableNumber", tableNumber);
                obj.put("logId", logId);
                obj.put("createdAtMs", createdAtMs);
                obj.put("sound", sound);
                obj.put("continuous", continuous);
                obj.put("repeatSec", repeatSec);
                obj.put("escalateSec", escalateSec);
                obj.put("volume", volume);
                obj.put("vibrate", vibrate);
                obj.put("escalated", escalated);
                obj.put("lastRangAtMs", lastRangAtMs);
            } catch (Exception ignored) {}
            return obj;
        }

        public static AlarmItem fromJson(JSONObject obj) {
            if (obj == null) return null;
            String alertKey = obj.optString("alertKey", "");
            if (alertKey.isEmpty()) return null;
            return new AlarmItem(
                alertKey,
                obj.optString("kind", "pending-admin"),
                obj.optString("entityId", ""),
                obj.optString("title", "Delhi Delicious · Order Alert"),
                obj.optString("body", ""),
                obj.optString("clickPath", "/admin/orders"),
                obj.optString("orderNumber", ""),
                obj.optString("orderType", ""),
                obj.optString("tableNumber", ""),
                obj.optString("logId", ""),
                obj.optLong("createdAtMs", System.currentTimeMillis()),
                obj.optString("sound", AlarmSoundPlayer.ONLY_SOUND),
                obj.optBoolean("continuous", true),
                obj.optInt("repeatSec", 30),
                obj.optInt("escalateSec", 60),
                obj.optInt("volume", 95),
                obj.optBoolean("vibrate", true),
                obj.optBoolean("escalated", false),
                obj.optLong("lastRangAtMs", 0L)
            );
        }
    }

    private static final ConcurrentHashMap<String, AlarmItem> ACTIVE = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, Long> ACKED = new ConcurrentHashMap<>();
    private static volatile boolean loaded = false;

    private OrderAlarmStore() {}

    public static synchronized void ensureLoaded(Context ctx) {
        if (loaded) return;
        SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        try {
            JSONArray arr = new JSONArray(prefs.getString(KEY_ACTIVE, "[]"));
            for (int i = 0; i < arr.length(); i++) {
                AlarmItem item = AlarmItem.fromJson(arr.optJSONObject(i));
                if (item != null) {
                    ACTIVE.put(item.alertKey, item);
                }
            }
        } catch (Exception ignored) {}
        try {
            JSONObject ackObj = new JSONObject(prefs.getString(KEY_ACKED, "{}"));
            long now = System.currentTimeMillis();
            Iterator<String> keys = ackObj.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                long ts = ackObj.optLong(k, 0L);
                if (now - ts < ACK_MEMORY_TTL_MS) {
                    ACKED.put(k, ts);
                }
            }
        } catch (Exception ignored) {}
        loaded = true;
    }

    private static void persist(Context ctx) {
        SharedPreferences prefs = ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        JSONArray activeArr = new JSONArray();
        for (AlarmItem item : ACTIVE.values()) {
            activeArr.put(item.toJson());
        }
        long now = System.currentTimeMillis();
        JSONObject ackObj = new JSONObject();
        for (Map.Entry<String, Long> entry : ACKED.entrySet()) {
            if (now - entry.getValue() < ACK_MEMORY_TTL_MS) {
                try {
                    ackObj.put(entry.getKey(), entry.getValue());
                } catch (Exception ignored) {}
            } else {
                ACKED.remove(entry.getKey());
            }
        }
        prefs.edit()
            .putString(KEY_ACTIVE, activeArr.toString())
            .putString(KEY_ACKED, ackObj.toString())
            .apply();
    }

    public static void saveServerBaseUrl(Context ctx, String baseUrl) {
        if (baseUrl == null || baseUrl.isEmpty()) return;
        ctx.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_BASE, baseUrl)
            .apply();
    }

    public static String getServerBaseUrl(Context ctx) {
        return ctx.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_SERVER_BASE, "https://delhi-delicious.vercel.app");
    }

    public static void saveDefaults(Context ctx, String sound, boolean continuous) {
        ctx.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_DEFAULT_SOUND, AlarmSoundPlayer.normalizeSound(sound))
            .putBoolean(KEY_DEFAULT_CONTINUOUS, continuous)
            .apply();
    }

    public static String getDefaultSound(Context ctx) {
        return AlarmSoundPlayer.ONLY_SOUND;
    }

    public static boolean getDefaultContinuous(Context ctx) {
        return ctx.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_DEFAULT_CONTINUOUS, true);
    }

    public static synchronized boolean wasRecentlyAcknowledged(Context ctx, String alertKey) {
        ensureLoaded(ctx);
        Long ts = ACKED.get(alertKey);
        if (ts == null) return false;
        if (System.currentTimeMillis() - ts > ACK_MEMORY_TTL_MS) {
            ACKED.remove(alertKey);
            return false;
        }
        return true;
    }

    public static synchronized boolean upsertAlarm(Context ctx, AlarmItem incoming) {
        ensureLoaded(ctx);
        if (wasRecentlyAcknowledged(ctx, incoming.alertKey)) {
            return false;
        }
        AlarmItem existing = ACTIVE.get(incoming.alertKey);
        if (existing != null) {
            existing.sound = incoming.sound;
            existing.continuous = incoming.continuous;
            existing.repeatSec = incoming.repeatSec;
            existing.escalateSec = incoming.escalateSec;
            existing.volume = incoming.volume;
            existing.vibrate = incoming.vibrate;
            existing.escalated = existing.escalated || incoming.escalated;
        } else {
            ACTIVE.put(incoming.alertKey, incoming);
        }
        persist(ctx);
        return true;
    }

    public static synchronized AlarmItem acknowledgeAlarm(Context ctx, String alertKey) {
        ensureLoaded(ctx);
        ACKED.put(alertKey, System.currentTimeMillis());
        AlarmItem removed = ACTIVE.remove(alertKey);
        persist(ctx);
        return removed;
    }

    public static synchronized List<AlarmItem> stopForEntityAndKinds(
        Context ctx,
        String entityId,
        List<String> kinds
    ) {
        ensureLoaded(ctx);
        List<AlarmItem> removedList = new ArrayList<>();
        long now = System.currentTimeMillis();
        for (String kind : kinds) {
            String k = kind + ":" + entityId;
            ACKED.put(k, now);
            AlarmItem removed = ACTIVE.remove(k);
            if (removed != null) {
                removedList.add(removed);
            }
        }
        persist(ctx);
        return removedList;
    }

    public static synchronized void acceptConfirmedActive(Context ctx, String key, long requestStarted) {
        ensureLoaded(ctx);
        Long stopped = ACKED.get(key);
        if (stopped != null && stopped < requestStarted) ACKED.remove(key);
    }

    public static synchronized void clearAcknowledgementMemory(Context ctx, String alertKey) {
        ensureLoaded(ctx);
        ACKED.remove(alertKey);
        persist(ctx);
    }

    public static synchronized List<AlarmItem> listActive(Context ctx) {
        ensureLoaded(ctx);
        return new ArrayList<>(ACTIVE.values());
    }

    public static synchronized void markRang(Context ctx, String alertKey, long atMs, boolean escalated) {
        ensureLoaded(ctx);
        AlarmItem item = ACTIVE.get(alertKey);
        if (item != null) {
            item.lastRangAtMs = atMs;
            item.escalated = escalated;
            persist(ctx);
        }
    }
}
