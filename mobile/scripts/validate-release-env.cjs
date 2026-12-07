// Fail a hosted APK build before it can ship with an emulator-only backend URL.
if (process.env.EAS_BUILD_PROFILE === 'apk') {
  const required = ['EXPO_PUBLIC_API_URL', 'EXPO_PUBLIC_FIREBASE_API_KEY',
    'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN', 'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
    'EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET', 'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
    'EXPO_PUBLIC_FIREBASE_APP_ID'];
  const missing = required.filter(name => !process.env[name]?.trim());
  if (missing.length) throw new Error(`Missing public app configuration: ${missing.join(', ')}`);
  const url = new URL(process.env.EXPO_PUBLIC_API_URL);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.run.app')) {
    throw new Error('The APK profile requires the hosted HTTPS Cloud Run endpoint.');
  }
  if (process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID !== 'uiabo-69497') {
    throw new Error('The APK Firebase project does not match the hosted backend.');
  }
  console.log('Hosted APK environment validated.');
}
