package pl.delhidelicious.admin;

import android.content.Intent;
import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import pl.delhidelicious.admin.alarm.NotificationChannels;
import pl.delhidelicious.admin.alarm.OrderAlarmPlugin;
import pl.delhidelicious.admin.alarm.OrderAlarmStore;
import pl.delhidelicious.admin.health.DeviceHealthPlugin;
import pl.delhidelicious.admin.kiosk.KdsKioskPlugin;
import pl.delhidelicious.admin.security.TrustedOriginGuard;
import pl.delhidelicious.admin.update.AppUpdaterPlugin;

public class MainActivity extends BridgeActivity {

    public static final String EXTRA_CLICK_PATH = "dd_click_path";
    public static final String EXTRA_ALERT_KEY = "dd_alert_key";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AttendancePlugin.class);
        registerPlugin(KdsKioskPlugin.class);
        registerPlugin(OrderAlarmPlugin.class);
        registerPlugin(DeviceHealthPlugin.class);
        registerPlugin(AppUpdaterPlugin.class);

        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        NotificationChannels.ensureCreated(this);
        OrderAlarmStore.saveServerBaseUrl(this, TrustedOriginGuard.getTrustedOrigin(getBridge()));

        configureSecureWebView();
        registerKioskBackHandler();
        handleLaunchIntent(getIntent());
    }

    private void configureSecureWebView() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        WebView webView = getBridge().getWebView();
        WebSettings settings = webView.getSettings();
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);
    }

    private void registerKioskBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (KdsKioskPlugin.isKdsModeActive(MainActivity.this)) {
                    // Block accidental exits while KDS Kiosk Mode is active; exit requires PIN/Password unlock modal
                    return;
                }
                if (getBridge() != null && getBridge().getWebView() != null && getBridge().getWebView().canGoBack()) {
                    getBridge().getWebView().goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleLaunchIntent(intent);
    }

    private void handleLaunchIntent(Intent intent) {
        if (intent == null) return;
        String clickPath = intent.getStringExtra(EXTRA_CLICK_PATH);
        if (clickPath != null && !clickPath.isEmpty()) {
            OrderAlarmPlugin.deliverDeepLink(clickPath);
        } else if (KdsKioskPlugin.isKdsModeActive(this)) {
            OrderAlarmPlugin.deliverDeepLink("/admin/kds");
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        KdsKioskPlugin.restoreIfEnabled(this);
    }

    @Override
    public void onPause() {
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    public void onStop() {
        CookieManager.getInstance().flush();
        super.onStop();
    }
}
