# My Bot for Android

Version 1.1.0 (versionCode 3). Same package (`app.mybot.android`) and the same signing setup as 1.0.1, so it installs over 1.0.1 and keeps the Tailscale pairing.

## Sign in (My Bot Cloud)

First launch shows **Sign in**: cloud address, email and password, **Continue with Google**, and **Create account**. Sign-in uses Supabase Auth directly (the Supabase URL and public anon key come from `GET /api/config` on the cloud). Google uses PKCE and returns to `app.mybot.android://auth-callback`. The session is kept in the encrypted `SecureStore`. After sign-in the phone registers itself with `POST /api/devices`.

The cloud address is typed on the sign-in screen for now. After the cloud is deployed, put its https address in `res/values/strings.xml` (`mybot_cloud_url`) so it is filled in.

## Links

The phone tries **the cloud first**. If the cloud cannot be reached and a Tailscale pairing exists, it uses the laptop's companion server on port 18791. Settings shows the active link: **Cloud** or **Laptop (Tailscale)**. The status pill only ever reads **Connected** or **Not connected**.

Bots that need the laptop show dimmed with **Laptop offline** when the laptop is off. Messages to them wait in the offline queue and are resent with the same `clientId`, so a resend is not doubled.

Settings: account email, Sign out, **Link my laptop** (shows a one-time code to type on the laptop in My Bot, Settings, Mobile, Cloud), Tailscale pairing controls, and the cloud's connector list (Connected / Not connected).

## Tailscale pairing (secondary)

"Pair with laptop over Tailscale" on the sign-in screen opens the existing pairing screen: scan the QR code or type the short code from Settings, Mobile on the laptop. The phone and the laptop both need Tailscale, signed in with the same account, and the laptop must be on.

## Build

CI builds the signed release APK as the `MyBot-android` artifact. Locally: `gradlew assembleDebug` and `gradlew testDebugUnitTest`.
