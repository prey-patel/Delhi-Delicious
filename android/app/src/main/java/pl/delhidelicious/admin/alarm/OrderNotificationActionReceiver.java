package pl.delhidelicious.admin.alarm;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;

/** Snooze on this device only. */
public class OrderNotificationActionReceiver extends BroadcastReceiver {

    public static final String ACTION_ACKNOWLEDGE = "pl.delhidelicious.admin.ACTION_ACKNOWLEDGE_ALARM";
    public static final String EXTRA_ALERT_KEY = "alertKey";
    public static final String EXTRA_ENTITY_ID = "entityId";
    public static final String EXTRA_KIND = "kind";
    public static final String EXTRA_LOG_ID = "logId";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !ACTION_ACKNOWLEDGE.equals(intent.getAction())) return;

        String alertKey = intent.getStringExtra(EXTRA_ALERT_KEY);
        if (alertKey != null && !alertKey.isEmpty()) {
            Intent stopIntent = new Intent(context, OrderAlarmService.class);
            stopIntent.setAction(OrderAlarmService.ACTION_ACKNOWLEDGE_KEY);
            stopIntent.putExtra(OrderAlarmService.EXTRA_ALERT_KEY, alertKey);
            ContextCompat.startForegroundService(context, stopIntent);
        }

    }
}
