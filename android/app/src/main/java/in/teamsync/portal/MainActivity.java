package in.teamsync.portal;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (bridge != null) bridge.triggerWindowJSEvent("teamSyncNotificationOpened");
    }
    @Override public void onCreate(Bundle state) {
        registerPlugin(SurveyNotifications.class);
        registerPlugin(Downloader.class);
        registerPlugin(AppUpdate.class);
        registerPlugin(PcdpApp.class);
        super.onCreate(state);
    }
}
