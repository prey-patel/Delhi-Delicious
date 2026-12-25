import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = (process.env.CAPACITOR_SERVER_URL || 'https://delhi-delicious.vercel.app/admin').trim();
const allowedHost = (() => {
  try {
    return new URL(serverUrl).hostname;
  } catch {
    return 'delhi-delicious.vercel.app';
  }
})();

const config: CapacitorConfig = {
  appId: 'pl.delhidelicious.admin',
  appName: 'Delhi Delicious',
  webDir: 'capacitor-shell',
  server: {
    url: serverUrl,
    cleartext: false,
    errorPath: 'error.html',
    allowNavigation: Array.from(new Set([allowedHost, 'delhi-delicious.vercel.app', 'delhidelicious.pl', 'www.delhidelicious.pl'])),
  },
  android: {
    allowMixedContent: false,
    // Keep Capacitor's simplified BaseInputConnection disabled so Android IME/autofill fires standard WebView input events.
    captureInput: false,
    webContentsDebuggingEnabled: process.env.CAPACITOR_DEBUG === 'true',
    backgroundColor: '#FAF9F5',
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#FAF9F5',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
