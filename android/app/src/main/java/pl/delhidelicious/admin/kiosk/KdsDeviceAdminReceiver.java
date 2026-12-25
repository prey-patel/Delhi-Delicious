package pl.delhidelicious.admin.kiosk;

import android.app.admin.DeviceAdminReceiver;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import androidx.annotation.NonNull;

/**
 * Optional Device Admin receiver enabling dedicated managed-device Android Lock Task Mode
 * when provisioned via ADB or MDM (`dpm set-device-owner pl.delhidelicious.admin/.kiosk.KdsDeviceAdminReceiver`).
 */
public class KdsDeviceAdminReceiver extends DeviceAdminReceiver {

    @Override
    public void onEnabled(@NonNull Context context, @NonNull Intent intent) {
        super.onEnabled(context, intent);
        DevicePolicyManager dpm = (DevicePolicyManager) context.getSystemService(Context.DEVICE_POLICY_SERVICE);
        if (dpm != null && dpm.isDeviceOwnerApp(context.getPackageName())) {
            ComponentName admin = new ComponentName(context, KdsDeviceAdminReceiver.class);
            dpm.setLockTaskPackages(admin, new String[]{context.getPackageName()});
        }
    }
}
