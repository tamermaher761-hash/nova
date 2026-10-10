package app.nova.assistant;

import android.Manifest;
import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * NOVA's own tiny motion plugin (Android).
 *
 * The phone's hardware step counter (TYPE_STEP_COUNTER) counts every step since the last reboot — also while NOVA is closed.
 * So the app only needs to read it now and then and subtract the previous reading: no background service, no battery cost,
 * and no steps lost while the app wasn't running.
 */
@CapacitorPlugin(
    name = "NovaMotion",
    permissions = {
        @Permission(alias = "activity", strings = { Manifest.permission.ACTIVITY_RECOGNITION }),
        @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
    }
)
public class NovaMotionPlugin extends Plugin {

    private boolean activityGranted() {
        // ACTIVITY_RECOGNITION only became a runtime permission with Android 10.
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.Q || getPermissionState("activity") == PermissionState.GRANTED;
    }

    /** Asks for step counting (Android 10+) and for the notification the location service shows (Android 13+). */
    @PluginMethod
    public void askPermissions(PluginCall call) {
        if (activityGranted() && (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || getPermissionState("notifications") == PermissionState.GRANTED)) {
            JSObject r = new JSObject();
            r.put("granted", true);
            call.resolve(r);
            return;
        }
        requestAllPermissions(call, "permissionsDone");
    }

    @PermissionCallback
    private void permissionsDone(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", activityGranted());
        call.resolve(r);
    }

    /** { counter, at } — steps since the last reboot, as of now. */
    @PluginMethod
    public void getStepCounter(final PluginCall call) {
        if (!activityGranted()) {
            call.reject("NOT_AUTHORIZED");
            return;
        }
        final SensorManager sm = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        final Sensor sensor = sm == null ? null : sm.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        if (sensor == null) {
            call.reject("NO_SENSOR");
            return;
        }
        final boolean[] done = { false };
        final Handler handler = new Handler(Looper.getMainLooper());
        final SensorEventListener listener = new SensorEventListener() {
            @Override
            public void onSensorChanged(SensorEvent event) {
                if (done[0]) return;
                done[0] = true;
                sm.unregisterListener(this);
                JSObject r = new JSObject();
                r.put("counter", (double) event.values[0]);
                r.put("at", (double) System.currentTimeMillis());
                call.resolve(r);
            }

            @Override
            public void onAccuracyChanged(Sensor s, int accuracy) {}
        };
        sm.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_NORMAL);
        handler.postDelayed(
            () -> {
                if (done[0]) return;
                done[0] = true;
                sm.unregisterListener(listener);
                call.reject("TIMEOUT");
            },
            5000
        );
    }
}
