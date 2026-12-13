import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'in.mmkenterprises.app',
  appName: 'MMK Enterprises',
  webDir: 'dist',
  loggingBehavior: 'none',
  server: {
    url: 'https://mmkenterprises.in',
    cleartext: false,
    androidScheme: 'https',
    errorPath: 'offline.html',
    allowNavigation: ['mmkenterprises.in', 'www.mmkenterprises.in'],
  },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
  ios: { webContentsDebuggingEnabled: false },
  plugins: {
    SystemBars: { insetsHandling: 'disable' },
    SplashScreen: {
      launchAutoHide: true,
      backgroundColor: '#1B2138',
      showSpinner: false,
    },
  },
};

export default config;
