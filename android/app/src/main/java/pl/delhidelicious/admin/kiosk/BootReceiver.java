package pl.delhidelicious.admin.kiosk;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import pl.delhidelicious.admin.MainActivity;

/**
 * Restores KDS mode automatically after device reboot or app update when KDS Always-On was active.
 */
public class BootReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_BOOT_COMPLETED.equals(action)
            && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            return;
        }

        if (KdsKioskPlugin.isKdsModeActive(context)) {
            try {
                Intent launch = new Intent(context, MainActivity.class);
                launch.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                launch.putExtra(MainActivity.EXTRA_CLICK_PATH, "/admin/kds");
                context.startActivity(launch);
            } catch (Exception ignored) {
                // On Android 10+ non-device-owner devices, background activity launch may be restricted by OEM policy
            }
        }
    }
}
