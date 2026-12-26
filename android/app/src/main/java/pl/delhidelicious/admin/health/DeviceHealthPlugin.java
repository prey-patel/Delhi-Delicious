package pl.delhidelicious.admin.health;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import pl.delhidelicious.admin.alarm.NotificationChannels;
import pl.delhidelicious.admin.kiosk.KdsKioskPlugin;
import pl.delhidelicious.admin.security.TrustedOriginGuard;

@CapacitorPlugin(
    name = "DeviceHealth",
    permissions = {
        @Permission(
            strings = { "android.permission.POST_NOTIFICATIONS" },
            alias = "notifications"
        )
    }
)
public class DeviceHealthPlugin extends Plugin {

    @PluginMethod
    public void getDiagnostics(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;

        String permStatus = resolveNotificationPermissionStatus();
        boolean channelsOk = NotificationChannels.areChannelsHealthy(getContext());

        Boolean batteryExempt = null;
        PowerManager pm = getContext().getSystemService(PowerManager.class);
        if (pm != null) {
            batteryExempt = pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        }

        Boolean fullScreenIntentOk = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = getContext().getSystemService(NotificationManager.class);
            fullScreenIntentOk = nm != null && nm.canUseFullScreenIntent();
        }

        String appVersion = "1.0.0";
        long appVersionCode = 1L;
        try {
            PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            if (pi.versionName != null) appVersion = pi.versionName;
            appVersionCode = PackageInfoCompat.getLongVersionCode(pi);
        } catch (Exception ignored) {}

        JSObject ret = new JSObject();
        ret.put("platform", "android");
        ret.put("permissionStatus", permStatus);
        ret.put("notificationChannelsOk", channelsOk);
        ret.put("batteryExempt", batteryExempt);
        ret.put("canUseFullScreenIntent", fullScreenIntentOk);
        ret.put("kdsAlwaysOn", KdsKioskPlugin.isKdsModeActive(getContext()));
        ret.put("kioskActive", KdsKioskPlugin.isKdsModeActive(getContext()));
        ret.put("lockTaskActive", KdsKioskPlugin.isLockTaskActive(getContext()));
        ret.put("lockTaskPermitted", KdsKioskPlugin.isLockTaskPermitted(getContext()));
        ret.put("manufacturer", Build.MANUFACTURER != null ? Build.MANUFACTURER : "Android");
        ret.put("model", Build.MODEL != null ? Build.MODEL : "Device");
        ret.put("osVersion", Build.VERSION.RELEASE != null ? Build.VERSION.RELEASE : String.valueOf(Build.VERSION.SDK_INT));
        ret.put("appVersion", appVersion);
        ret.put("appVersionCode", appVersionCode);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            JSObject ret = new JSObject();
            ret.put("status", resolveNotificationPermissionStatus());
            call.resolve(ret);
            return;
        }
        if (getPermissionState("notifications") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("status", "granted");
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationPermCallback");
    }

    @PermissionCallback
    private void notificationPermCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("status", resolveNotificationPermissionStatus());
        call.resolve(ret);
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        try {
            PowerManager pm = getContext().getSystemService(PowerManager.class);
            String pkg = getContext().getPackageName();
            if (pm != null && !pm.isIgnoringBatteryOptimizations(pkg)) {
                Intent req = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                req.setData(Uri.parse("package:" + pkg));
                req.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(req);
            } else {
                Intent settings = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settings);
            }
            call.resolve();
        } catch (Exception e) {
            try {
                Intent appInfo = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                appInfo.setData(Uri.parse("package:" + getContext().getPackageName()));
                appInfo.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(appInfo);
                call.resolve();
            } catch (Exception fallbackErr) {
                call.reject("Unable to open battery settings");
            }
        }
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        try {
            Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Unable to open notification settings");
        }
    }

    private String resolveNotificationPermissionStatus() {
        boolean systemEnabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean granted = ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
            return (granted && systemEnabled) ? "granted" : "denied";
        }
        return systemEnabled ? "granted" : "denied";
    }
}
