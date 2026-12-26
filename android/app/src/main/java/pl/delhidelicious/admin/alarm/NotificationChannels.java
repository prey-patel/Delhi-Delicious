package pl.delhidelicious.admin.alarm;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import pl.delhidelicious.admin.R;

public final class NotificationChannels {

    public static final String CHANNEL_ORDERS_URGENT = "dd_orders_urgent_v2";
    public static final String CHANNEL_KDS_TICKETS = "dd_kds_tickets_v2";
    public static final String CHANNEL_TABLE_SERVICE = "dd_table_service_v2";
    public static final String CHANNEL_DELIVERY = "dd_delivery_v2";
    public static final String CHANNEL_INFO_ALERTS = "dd_order_updates_v2";
    public static final String CHANNEL_ALARM_SERVICE = "dd_alarm_service";

    private static final String[] LEGACY_CHANNELS = {
        "dd_orders_urgent",
        "dd_kds_tickets",
        "dd_table_service",
        "dd_delivery",
        "dd_order_updates",
    };

    private NotificationChannels() {}

    public static void ensureCreated(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;

        for (String legacyId : LEGACY_CHANNELS) {
            try {
                nm.deleteNotificationChannel(legacyId);
            } catch (Exception ignored) {}
        }

        Uri chimeSound = Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.dd_high_chime);
        AudioAttributes alarmAttr = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

        NotificationChannel ordersUrgent = new NotificationChannel(
            CHANNEL_ORDERS_URGENT,
            "Incoming Restaurant Orders",
            NotificationManager.IMPORTANCE_HIGH
        );
        ordersUrgent.setDescription("High-priority alerts for incoming delivery, takeaway & dine-in orders");
        ordersUrgent.enableVibration(true);
        ordersUrgent.setVibrationPattern(new long[]{0, 450, 200, 450});
        ordersUrgent.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        ordersUrgent.setSound(chimeSound, alarmAttr);
        ordersUrgent.setBypassDnd(true);
        nm.createNotificationChannel(ordersUrgent);

        NotificationChannel kdsTickets = new NotificationChannel(
            CHANNEL_KDS_TICKETS,
            "Kitchen Display Tickets",
            NotificationManager.IMPORTANCE_HIGH
        );
        kdsTickets.setDescription("Kitchen orders ready for preparation");
        kdsTickets.enableVibration(true);
        kdsTickets.setVibrationPattern(new long[]{0, 450, 200, 450});
        kdsTickets.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        kdsTickets.setSound(chimeSound, alarmAttr);
        kdsTickets.setBypassDnd(true);
        nm.createNotificationChannel(kdsTickets);

        NotificationChannel tableService = new NotificationChannel(
            CHANNEL_TABLE_SERVICE,
            "Table Service & Waiter Calls",
            NotificationManager.IMPORTANCE_HIGH
        );
        tableService.setDescription("Guest waiter, water and bill requests from tables");
        tableService.enableVibration(true);
        tableService.setVibrationPattern(new long[]{0, 450, 200, 450});
        tableService.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        tableService.setSound(chimeSound, alarmAttr);
        nm.createNotificationChannel(tableService);

        NotificationChannel delivery = new NotificationChannel(
            CHANNEL_DELIVERY,
            "Driver Delivery Pickups",
            NotificationManager.IMPORTANCE_HIGH
        );
        delivery.setDescription("Orders ready for driver pickup");
        delivery.enableVibration(true);
        delivery.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        delivery.setSound(chimeSound, alarmAttr);
        nm.createNotificationChannel(delivery);

        NotificationChannel infoAlerts = new NotificationChannel(
            CHANNEL_INFO_ALERTS,
            "Order Updates, Reservations & Tests",
            NotificationManager.IMPORTANCE_HIGH
        );
        infoAlerts.setDescription("Test pushes, table reservations and order cancellation notices");
        infoAlerts.enableVibration(true);
        infoAlerts.setVibrationPattern(new long[]{0, 350, 150, 350});
        infoAlerts.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        infoAlerts.setSound(chimeSound, alarmAttr);
        nm.createNotificationChannel(infoAlerts);

        NotificationChannel fgService = new NotificationChannel(
            CHANNEL_ALARM_SERVICE,
            "Active Order Alarm Monitor",
            NotificationManager.IMPORTANCE_LOW
        );
        fgService.setDescription("Keeps repeating audible restaurant alerts running until orders are handled");
        fgService.setSound(null, null);
        fgService.enableVibration(false);
        nm.createNotificationChannel(fgService);
    }

    public static String channelForKind(String kind) {
        if ("approved-kds".equals(kind)) return CHANNEL_KDS_TICKETS;
        if ("table-service".equals(kind)) return CHANNEL_TABLE_SERVICE;
        if ("delivery-ready".equals(kind)) return CHANNEL_DELIVERY;
        if ("test".equals(kind)
            || "reservation".equals(kind)
            || "order-cancelled".equals(kind)
            || "reservation-cancelled".equals(kind)) {
            return CHANNEL_INFO_ALERTS;
        }
        return CHANNEL_ORDERS_URGENT;
    }

    public static boolean areChannelsHealthy(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return false;
        ensureCreated(context);
        NotificationChannel c = nm.getNotificationChannel(CHANNEL_ORDERS_URGENT);
        return c != null && c.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }
}
