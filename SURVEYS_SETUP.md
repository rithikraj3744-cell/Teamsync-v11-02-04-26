# TeamSync daily surveys

## What changed

- Professional light theme by default (saved dark theme is respected), desktop sidebar, and responsive member cards on phones.
- A Surveys tab for everyone, plus a dashboard shortcut.
- Only the **Team Manager** can publish a survey or mark a date **No college survey today**.
- Members mark only their own survey completion and separately confirm PS Close Day (or undo either). The roster and status are visible to all logged-in members and sync through Firestore.
- Daily history, name/roll search, status filters, completion time, late/overdue labels and CSV export for Team Manager, Captain, Vice Captain, and Team Leader. Android saves via the system file picker.
- A frozen member roster per published day keeps historical totals consistent.
- Status is explicitly self-reported. This app does not log in to or verify submissions on the college portal.

## Reminder behavior

Signed-in members can open the notification bell on any page to see today’s survey. A visible portal tab reminds pending members immediately and then every 30 minutes. This works with the existing Firestore connection, without browser push permission or a scheduler. The bell clears when the member completes the survey or the Team Manager marks the day **No survey**.

For reminders while the app is closed, the server job checks the current date in Asia/Kolkata. For an active survey, it sends a push to each registered, pending member at most once per 30 minutes. Completed members are excluded. Overdue members continue receiving reminders until they mark complete. A Team Manager marking **No survey** stops subsequent sends. Unpublished dates send nothing. Previous days are not reminded after midnight IST.

The scheduler runs at :00 and :30. First delivery is at the next run. A transactional per-member ledger suppresses repeated invocations within 30 minutes. Failed sends are retried at the next eligible interval. Push delivery is best effort; a notification already in flight when status changes cannot be recalled. Web push stores one browser token per member. The Android survey job is independent of that token, so enabling Android reminders does not replace the browser registration.

## Activate push reminders on the deployed portal

The local implementation and tests are complete; **no deployment, live scheduler, live push delivery or production database writes were performed**.

1. Deploy this folder as the existing site's project root. Install dependencies with `npm ci`.
2. Set server-only environment variables:
   - `FIREBASE_SERVICE_ACCOUNT`: service-account JSON for the existing Firebase project (already used by the notification endpoint).
   - `CRON_SECRET`: a strong random secret. The reminder endpoint requires `Authorization: Bearer <CRON_SECRET>`.
   - `PORTAL_URL`: the HTTPS address of the TeamSync portal, for notification clicks.
3. `vercel.json` schedules `/api/survey-reminders` every 30 minutes. This schedule requires a Vercel plan supporting sub-daily Cron jobs. Hobby permits only daily Cron jobs. On Hobby, remove the `crons` entry and use an external scheduler that calls the same endpoint every 30 minutes with the authorization header. Never put the secret in a URL or frontend file.
4. In Firebase Console > Project settings > Cloud Messaging > Web Push certificates, obtain the public VAPID key. Put that public key in `notifications-config.js` as `TEAMSYNC_WEB_PUSH_KEY`. Serve `firebase-messaging-sw.js` from the site root over HTTPS. Members click **Enable notifications** and grant permission. The TeamSync APK uses the Android background job described below.
5. Verify Firestore access to `dailySurveys`, `surveyCompletions`, and the existing `fcmTokens` collection. The Admin SDK alone should access `surveyReminderLedger`.
6. Publish a test survey as Team Manager; enable notifications on a test member device; verify a pending reminder, mark complete and confirm the next run excludes that member. Mark another test day **No survey** and confirm zero sends. Review the endpoint's `sent`, `failed`, and `missingTokens` counters.

### Existing authentication limitation

Updated clients use the enrolled-device API for survey writes and CSV export. This release does not change legacy direct Firestore access or database rules. Retire legacy writes separately after members have upgraded.

## Local checks

- `npm test`: isolated reminder tests; no Firebase connection or notifications.
- `npm run test:browser`: isolated Chrome browser checks with mocked Firebase; no real college/member data. Set `CHROME_PATH` if Chrome is elsewhere.
- Screenshots: `artifacts/surveys-desktop.png` and `artifacts/surveys-mobile.png` use fictional test members.

References: [Vercel Cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing), [Firebase web messaging](https://firebase.google.com/docs/cloud-messaging/web/receive-messages).

## Android APK

Install `artifacts/TeamSync-Android.apk` on an Android 7.0 or newer phone. Sign in with the same TeamSync profile used on the website and allow notifications. The APK reads and writes the same Firebase project as the portal. It needs an internet connection. Tapping a reminder opens today’s survey after sign-in.

Android schedules a network-connected check every 30 minutes. Each check reads the current IST date’s survey, its published roster, and the signed-in member’s completion record from Firestore. Unpublished days, no-survey days, completed members, and failed reads do not produce a reminder. Android can defer the check under battery saving or while offline. Force-stopping the app pauses background work until it is reopened. Signing out cancels the job. Browser notifications while the website is closed still use the web push setup above.

To rebuild on Windows, install Node.js 22+, JDK 21, and Android SDK 36. Set `JAVA_HOME` and `ANDROID_HOME`, run `npm ci` and `npm run android:apk`, then find the signed debug build at `android/app/build/outputs/apk/debug/app-debug.apk`. The debug build is for direct installation. Updates installed over this APK must use the same signing key. Play Store publishing requires your release signing setup.
