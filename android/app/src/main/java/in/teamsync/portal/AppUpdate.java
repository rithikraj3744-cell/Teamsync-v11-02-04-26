package in.teamsync.portal;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdate extends Plugin {
    private static final Pattern DOWNLOAD = Pattern.compile(
        "https://teamsyncv11\\.vercel\\.app/api/android-release\\?download=[1-9][0-9]{0,9}"
    );

    @PluginMethod public void getBuildInfo(PluginCall call) {
        try {
            PackageInfo pkg = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            long version = Build.VERSION.SDK_INT >= 28 ? pkg.getLongVersionCode() : pkg.versionCode;
            JSObject result = new JSObject();
            result.put("versionCode", version);
            result.put("versionName", pkg.versionName);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("Could not read the installed TeamSync version.", e);
        }
    }

    @PluginMethod public void openDownload(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !DOWNLOAD.matcher(url).matches()) {
            call.reject("Invalid TeamSync APK download link.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                getActivity().startActivity(intent);
                call.resolve();
            } catch (ActivityNotFoundException e) {
                call.reject("No browser is available to download the TeamSync APK.", e);
            } catch (Exception e) {
                call.reject("Could not open the TeamSync APK download.", e);
            }
        });
    }
}
