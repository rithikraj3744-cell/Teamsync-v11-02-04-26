package in.teamsync.portal;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;

final class PcdpLauncher {
    private static final String PACKAGE = "com.ps_student";
    private static final Uri STORE = Uri.parse("https://play.google.com/store/apps/details?id=com.ps_student");

    static String open(Activity activity) {
        try {
            Intent launch = activity.getPackageManager().getLaunchIntentForPackage(PACKAGE);
            if (launch != null) {
                activity.startActivity(launch);
                return "app";
            }
        } catch (ActivityNotFoundException | SecurityException ignored) {}
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW, STORE).addCategory(Intent.CATEGORY_BROWSABLE));
            return "store";
        } catch (ActivityNotFoundException | SecurityException ignored) {
            return "unavailable";
        }
    }

    private PcdpLauncher() {}
}
