package com.getcapacitor.myapp;

import static org.junit.Assert.*;

import android.content.Context;
import pl.delhidelicious.admin.alarm.NotificationChannels;
import android.app.NotificationManager;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Instrumented test, which will execute on an Android device.
 *
 * @see <a href="http://d.android.com/tools/testing">Testing documentation</a>
 */
@RunWith(AndroidJUnit4.class)
public class ExampleInstrumentedTest {

    @Test
    public void useAppContext() throws Exception {
        // Context of the app under test.
        Context appContext = InstrumentationRegistry.getInstrumentation().getTargetContext();

        assertEquals("pl.delhidelicious.admin", appContext.getPackageName());
        if (android.os.Build.VERSION.SDK_INT >= 26) {
            NotificationChannels.ensureCreated(appContext);
            NotificationManager manager = appContext.getSystemService(NotificationManager.class);
            assertNotNull(manager.getNotificationChannel(NotificationChannels.CHANNEL_ORDERS_URGENT));
            assertNotNull(manager.getNotificationChannel(NotificationChannels.CHANNEL_KDS_TICKETS));
            assertNotNull(manager.getNotificationChannel(NotificationChannels.CHANNEL_ALARM_SERVICE));
        }
    }
}
