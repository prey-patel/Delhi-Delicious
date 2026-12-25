package pl.delhidelicious.admin.alarm;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.core.content.ContextCompat;
import pl.delhidelicious.admin.push.LifecycleReporter;

/**
 * Handles the explicit "Acknowledge" action button inside an Android notification.
 * Simply tapping/opening a notification goes to MainActivity without stopping the alarm;
 * only tapping explicit Acknowledge (or changing status in app) silences that specific order.
 */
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
        String entityId = intent.getStringExtra(EXTRA_ENTITY_ID);
        String kind = intent.getStringExtra(EXTRA_KIND);
        String logId = intent.getStringExtra(EXTRA_LOG_ID);

        if (alertKey != null && !alertKey.isEmpty()) {
            Intent stopIntent = new Intent(context, OrderAlarmService.class);
            stopIntent.setAction(OrderAlarmService.ACTION_ACKNOWLEDGE_KEY);
            stopIntent.putExtra(OrderAlarmService.EXTRA_ALERT_KEY, alertKey);
            ContextCompat.startForegroundService(context, stopIntent);
        }

        if ((entityId != null && !entityId.isEmpty()) || (logId != null && !logId.isEmpty())) {
            LifecycleReporter.reportEventAsync(
                context,
                "acknowledged",
                logId,
                entityId,
                kind,
                true
            );
        }
    }
}
