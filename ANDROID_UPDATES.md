# Android APK releases
Install v1.10.3 over the prior APK once. Keep the existing package and signing key, and increment versionCode for each future build. Do not uninstall or clear app data.

On the registered Project Owner Android app: My Profile → App Updates → choose a signed APK (up to 12 MiB) → optionally enter release notes → Publish Update. Other Android installs with the update client will see the latest newer build when the app opens or resumes. Android asks each member to confirm installation. Web dashboards have no update UI.

Production uses the existing Firebase Admin account. If planning to rotate credentials, set a dedicated stable secret in ANDROID_RELEASE_SECRET before the first real publish. Changing the storage key after a publish would require migrating encrypted chunks and authenticated release metadata. Never expose either secret to clients. Direct Firebase client access should be denied to the teamSyncApkReleases and teamSyncApkChunks collections. Published downloads are public; do not bundle secrets.

For local test coverage, set TEAMSYNC_TEST_APK to a known-good signed APK and run npm test; the upload and download round trip uses in-memory stubs and does not publish to production.
