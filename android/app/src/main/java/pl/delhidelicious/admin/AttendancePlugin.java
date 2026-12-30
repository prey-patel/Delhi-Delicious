package pl.delhidelicious.admin;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.location.LocationManager;
import android.os.CancellationSignal;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.concurrent.atomic.AtomicBoolean;
import pl.delhidelicious.admin.security.TrustedOriginGuard;

@CapacitorPlugin(name="Attendance", permissions={
    @Permission(alias="site",strings={Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION})
})
public class AttendancePlugin extends Plugin {
    @PluginMethod
    public void locate(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(),call)) return;
        if (getPermissionState("site") != PermissionState.GRANTED) {
            requestPermissionForAlias("site",call,"onLocationPermission");
        } else onLocationPermission(call);
    }

    @SuppressLint("MissingPermission")
    @PermissionCallback
    private void onLocationPermission(PluginCall call) {
        if (!TrustedOriginGuard.ensureTrusted(getBridge(),call)) return;
        if (getPermissionState("site") != PermissionState.GRANTED) {
            call.reject("Location permission required");
            return;
        }
        LocationManager manager=(LocationManager)getContext().getSystemService(Context.LOCATION_SERVICE);
        CancellationSignal cancel=new CancellationSignal();
        AtomicBoolean done=new AtomicBoolean();
        Handler handler=new Handler(Looper.getMainLooper());
        Runnable timeout=()->{
            if(done.compareAndSet(false,true)){
                cancel.cancel();
                call.reject("No recent fix");
            }
        };
        handler.postDelayed(timeout,15000);
        try {
            LocationManagerCompat.getCurrentLocation(manager, LocationManager.GPS_PROVIDER,cancel,
                ContextCompat.getMainExecutor(getContext()),location->{
                    if(!done.compareAndSet(false,true)) return;
                    handler.removeCallbacks(timeout);
                    if(!TrustedOriginGuard.ensureTrusted(getBridge(),call)) return;
                    if(location==null || !location.hasAccuracy() || LocationCompat.isMock(location)
                        || SystemClock.elapsedRealtimeNanos()-location.getElapsedRealtimeNanos()>20000000000L) {
                        call.reject("Location unavailable");
                        return;
                    }
                    JSObject point=new JSObject();
                    point.put("lat",location.getLatitude());
                    point.put("lon",location.getLongitude());
                    point.put("accuracy",(double)location.getAccuracy());
                    call.resolve(point);
                });
        } catch(RuntimeException e) {
            handler.removeCallbacks(timeout);
            if(done.compareAndSet(false,true)) call.reject("Location unavailable");
        }
    }
}
