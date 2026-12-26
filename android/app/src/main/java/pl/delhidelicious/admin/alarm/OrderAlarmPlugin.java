package pl.delhidelicious.admin.alarm;

import android.content.Intent;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;
import org.json.JSONArray;
import org.json.JSONObject;
import pl.delhidelicious.admin.security.TrustedOriginGuard;

@CapacitorPlugin(name = "OrderAlarm")
public class OrderAlarmPlugin extends Plugin {

    private static volatile OrderAlarmPlugin activeInstance;
    private static volatile String pendingDeepLinkPath = null;

    @Override
    public void load() {
        activeInstance = this;
        NotificationChannels.ensureCreated(getContext());
        OrderAlarmStore.saveServerBaseUrl(
            getContext(),
            TrustedOriginGuard.getTrustedOrigin(getBridge())
        );
    }

    public static void deliverDeepLink(String clickPath) {
        String safe = TrustedOriginGuard.sanitizeClickPath(clickPath);
        pendingDeepLinkPath = safe;
        OrderAlarmPlugin instance = activeInstance;
        if (instance != null) {
            JSObject payload = new JSObject();
            payload.put("clickPath", safe);
            instance.notifyListeners("notificationOpened", payload, true);
        }
    }

    @PluginMethod
    public void getPendingDeepLink(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        JSObject ret = new JSObject();
        if (pendingDeepLinkPath != null) {
            ret.put("clickPath", pendingDeepLinkPath);
            pendingDeepLinkPath = null;
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void syncActiveAlerts(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        JSArray alerts = call.getArray("alerts");
        JSObject config = call.getObject("config");

        JSONObject root = new JSONObject();
        try {
            root.put("alerts", alerts != null ? alerts : new JSONArray());
            root.put("config", config != null ? config : new JSONObject());
        } catch (Exception ignored) {}

        // Only start foreground service if there are active alerts or currently running alarms to sync down
        boolean hasAlerts = alerts != null && alerts.length() > 0;
        boolean hasExisting = !OrderAlarmStore.listActive(getContext()).isEmpty();
        if (hasAlerts || hasExisting) {
            Intent intent = new Intent(getContext(), OrderAlarmService.class);
            intent.setAction(OrderAlarmService.ACTION_SYNC_SNAPSHOT);
            intent.putExtra(OrderAlarmService.EXTRA_SNAPSHOT_JSON, root.toString());
            ContextCompat.startForegroundService(getContext(), intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void acknowledgeAlarm(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        String alertKey = call.getString("alertKey", "");
        if (alertKey == null || alertKey.isEmpty()) {
            call.reject("Missing alertKey");
            return;
        }
        if (!OrderAlarmStore.listActive(getContext()).isEmpty()) {
            Intent intent = new Intent(getContext(), OrderAlarmService.class);
            intent.setAction(OrderAlarmService.ACTION_ACKNOWLEDGE_KEY);
            intent.putExtra(OrderAlarmService.EXTRA_ALERT_KEY, alertKey);
            ContextCompat.startForegroundService(getContext(), intent);
        } else {
            OrderAlarmStore.acknowledgeAlarm(getContext(), alertKey);
        }
        call.resolve();
    }

    @PluginMethod
    public void startTestAlarm(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        int volume = call.getInt("volume", 95);
        boolean vibrate = call.getBoolean("vibrate", true);
        String sound = call.getString("sound", OrderAlarmStore.getDefaultSound(getContext()));
        boolean continuous = call.getBoolean("continuous", OrderAlarmStore.getDefaultContinuous(getContext()));
        OrderAlarmStore.saveDefaults(getContext(), sound, continuous);
        Intent intent = new Intent(getContext(), OrderAlarmService.class);
        intent.setAction(OrderAlarmService.ACTION_TEST_START);
        intent.putExtra(OrderAlarmService.EXTRA_VOLUME, volume);
        intent.putExtra(OrderAlarmService.EXTRA_VIBRATE, vibrate);
        intent.putExtra(OrderAlarmService.EXTRA_SOUND, sound);
        intent.putExtra(OrderAlarmService.EXTRA_CONTINUOUS, continuous);
        ContextCompat.startForegroundService(getContext(), intent);
        call.resolve();
    }

    @PluginMethod
    public void stopTestAlarm(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        if (!OrderAlarmStore.listActive(getContext()).isEmpty()) {
            Intent intent = new Intent(getContext(), OrderAlarmService.class);
            intent.setAction(OrderAlarmService.ACTION_TEST_STOP);
            ContextCompat.startForegroundService(getContext(), intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void getActiveAlarms(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        List<OrderAlarmStore.AlarmItem> items = OrderAlarmStore.listActive(getContext());
        JSArray arr = new JSArray();
        for (OrderAlarmStore.AlarmItem item : items) {
            arr.put(item.toJson());
        }
        JSObject ret = new JSObject();
        ret.put("alarms", arr);
        call.resolve(ret);
    }
}
