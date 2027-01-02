# Handyman on the Go for Android

The Android package opens HGO as a Trusted Web Activity. It uses the HGO account route for both customers and handymen. Android App Links open HGO booking and account URLs in the app once the domain verifies the signing certificate.

## Build and test

Build with JDK 17, Gradle 8.13 and the Android 16 SDK.

```sh
gradle -p android :app:lintDebug :app:assembleDebug :app:bundleRelease
```

The Android beta workflow produces an installable debug APK and an unsigned release app bundle. The package name is `za.co.handymanonthego.app`. Use the same package name in Google Play Console.

For Google Play internal testing, sign the release bundle with the authorised upload key and upload it to HGO’s organisation account. Set `HGO_ANDROID_APP_LINK_SHA256` in the web service to the **app signing certificate** fingerprint shown in Play Console. Deploy and check the association URL before testing deep links or notifications. [HGO Android association](https://handymanonthego.co.za/.well-known/assetlinks.json)

Test with customer and handyman demo accounts on a real Android phone. Check sign-in, required job photos, location, offers with a R0 wallet, return from Paystack, and opening the right booking from a notification received while the phone was locked. A debug APK opens in a browser tab until the test site verifies its debug certificate.
