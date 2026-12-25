package pl.delhidelicious.admin.kiosk;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.admin.DevicePolicyManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import pl.delhidelicious.admin.security.TrustedOriginGuard;

@CapacitorPlugin(name = "KdsKiosk")
public class KdsKioskPlugin extends Plugin {

    private static final String PREFS = "dd_kds_kiosk";
    private static final String KEY_ACTIVE = "kds_mode_active";
    private static final String KEY_KEEP_ON = "kds_keep_screen_on";
    private static final String KEY_LOCK_TASK = "kds_lock_task";

    public static boolean isKdsModeActive(Context ctx) {
        return ctx.getApplicationContext()
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getBoolean(KEY_ACTIVE, false);
    }

    public static boolean isLockTaskPermitted(Context ctx) {
        try {
            DevicePolicyManager dpm = (DevicePolicyManager) ctx.getSystemService(Context.DEVICE_POLICY_SERVICE);
            if (dpm == null) return false;
            if (dpm.isDeviceOwnerApp(ctx.getPackageName())) {
                ComponentName admin = new ComponentName(ctx, KdsDeviceAdminReceiver.class);
                try {
                    dpm.setLockTaskPackages(admin, new String[]{ctx.getPackageName()});
                } catch (Exception ignored) {}
            }
            return dpm.isLockTaskPermitted(ctx.getPackageName());
        } catch (Exception ignored) {
            return false;
        }
    }

    public static boolean isLockTaskActive(Context ctx) {
        try {
            ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
            return am != null && am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static void applyKdsWindowState(Activity activity, boolean active, boolean keepScreenOn, boolean lockTask) {
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            Window window = activity.getWindow();
            if (window == null) return;

            if (active && keepScreenOn) {
                window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            } else {
                window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }

            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
            if (controller != null) {
                if (active) {
                    controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                    controller.hide(WindowInsetsCompat.Type.systemBars());
                } else {
                    controller.show(WindowInsetsCompat.Type.systemBars());
                }
            }

            if (active && lockTask && isLockTaskPermitted(activity)) {
                try {
                    if (!isLockTaskActive(activity)) {
                        activity.startLockTask();
                    }
                } catch (Exception ignored) {}
            } else if (!active && isLockTaskActive(activity)) {
                try {
                    activity.stopLockTask();
                } catch (Exception ignored) {}
            }
        });
    }

    public static void restoreIfEnabled(Activity activity) {
        if (activity == null) return;
        SharedPreferences prefs = activity.getApplicationContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        if (prefs.getBoolean(KEY_ACTIVE, false)) {
            applyKdsWindowState(
                activity,
                true,
                prefs.getBoolean(KEY_KEEP_ON, true),
                prefs.getBoolean(KEY_LOCK_TASK, true)
            );
        }
    }

    @PluginMethod
    public void enableKdsMode(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        boolean keepScreenOn = call.getBoolean("keepScreenOn", true);
        boolean lockTask = call.getBoolean("lockTask", true);

        getContext().getApplicationContext()
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_ACTIVE, true)
            .putBoolean(KEY_KEEP_ON, keepScreenOn)
            .putBoolean(KEY_LOCK_TASK, lockTask)
            .apply();

        applyKdsWindowState(getActivity(), true, keepScreenOn, lockTask);

        JSObject ret = new JSObject();
        ret.put("active", true);
        ret.put("lockTaskPermitted", isLockTaskPermitted(getContext()));
        ret.put("lockTaskActive", isLockTaskActive(getContext()));
        call.resolve(ret);
    }

    @PluginMethod
    public void disableKdsMode(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        getContext().getApplicationContext()
            .getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_ACTIVE, false)
            .apply();

        applyKdsWindowState(getActivity(), false, false, false);

        JSObject ret = new JSObject();
        ret.put("active", false);
        ret.put("lockTaskActive", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(), call)) return;
        JSObject ret = new JSObject();
        ret.put("active", isKdsModeActive(getContext()));
        ret.put("lockTaskPermitted", isLockTaskPermitted(getContext()));
        ret.put("lockTaskActive", isLockTaskActive(getContext()));
        call.resolve(ret);
    }
}
