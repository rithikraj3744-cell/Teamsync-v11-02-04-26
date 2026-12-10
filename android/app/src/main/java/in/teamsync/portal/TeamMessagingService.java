package in.teamsync.portal;

import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public final class TeamMessagingService extends FirebaseMessagingService {
    @Override public void onNewToken(@NonNull String token) { TeamPush.newToken(this, token); }

    @Override public void onDeletedMessages() { SurveyNotifications.scheduleImmediate(this); }

    @Override public void onMessageReceived(@NonNull RemoteMessage message) {
        Map<String, String> data = message.getData();
        String member = data.get("member");
        if (member == null || member.isEmpty()) return;
        SharedPreferences p = TeamNotificationDelivery.prefs(this);
        if (!member.equals(p.getString("member", ""))) return;
        String requested = data.get("screen");
        String type = data.get("type");
        if (requested == null && "message".equals(type)) requested = "announce";
        if (requested == null && "survey".equals(type)) requested = "surveys";
        TeamNotificationDelivery.post(this, member, p.getString("secret", ""), data.get("alertKey"),
            requested, data.get("title"), data.get("body"), 0);
    }
}
