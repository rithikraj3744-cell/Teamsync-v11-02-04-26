# TeamSync Android notification delivery

Use the Firebase Android app entry for `in.teamsync.portal` in the existing `teamsync03-3d5fc` Firebase project. Download its `google-services.json` and place it at `android/app/google-services.json`. Keep it out of version control. Never use the web SDK app ID or a Firebase service account key in the APK. Confirm the existing Android signing certificate is retained.

Use `npm ci`, `npm run android:sync`, then in `android` run `gradlew.bat :app:assembleDebug -PteamsyncRequireFcm=true`. The Gradle flag prevents accidentally delivering a polling-only APK. Builds without it may run without Firebase config and fall back to polling.

The Android notification permission is requested after TeamSync enrollment. Foreground and background Firebase data messages share local deduplication with a best-effort, network-constrained polling job. The backend authenticates token updates using the enrolled device credential. For native delivery use data fields `member`, `alertKey`, `type`, `screen`, `title`, and `body`; the received member must match the local enrollment. Web push uses its own token. Test delivery on an approved Android test device before reporting end-to-end live push; an installed app force-stopped through Android Settings cannot receive updates until opened again.
