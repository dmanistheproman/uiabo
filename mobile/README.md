# UIABO Android app

The Expo and React Native app provides all five checks described in the [project README](../README.md). It also supports verified accounts, saved results, result sharing, incorrect-result reports and account deletion.

## Run from source

Use a Node.js version compatible with Expo SDK 57, such as Node.js 24. In PowerShell, from the repository root:

```powershell
cd mobile
Copy-Item .env.example .env
npm.cmd ci
npx.cmd expo start
```

Fill in the public Firebase web settings in `.env`. Point `EXPO_PUBLIC_API_URL` to the hosted HTTPS API, or use `http://10.0.2.2:8000` in an Android Studio emulator with a [local backend](../backend/README.md). A physical phone using a local backend needs the computer's LAN address and access to the same network.

Press **a** to launch an available Android emulator, or use a compatible Expo client. Restart Expo after changing environment variables.

Run `node --test tests/*.test.mjs` from this folder. The timeout tests need access to a local loopback server. See [APK build documentation](../docs/setup/APK_BUILD.md) for the EAS profile and hosted build settings.
