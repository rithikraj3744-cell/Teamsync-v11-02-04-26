package in.teamsync.portal;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import java.util.Map;

final class TeamNotificationDelivery {
    private static final String CHAT = "team_chat";
    private static final String PRIORITY = "team_priority";
    private static final String DIGEST = "team_digest";
    private static final long SEEN_AGE = 3 * 86400000L;

    static SharedPreferences prefs(Context ctx) { return ctx.getSharedPreferences("survey", 0); }

    static void channels(Context ctx) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(SurveyNotifications.CHANNEL, "Daily survey reminders", NotificationManager.IMPORTANCE_DEFAULT));
        nm.createNotificationChannel(new NotificationChannel(CHAT, "Team chat and mentions", NotificationManager.IMPORTANCE_HIGH));
        nm.createNotificationChannel(new NotificationChannel(PRIORITY, "Assignments and team activity", NotificationManager.IMPORTANCE_DEFAULT));
        nm.createNotificationChannel(new NotificationChannel(DIGEST, "Daily team digest", NotificationManager.IMPORTANCE_LOW));
    }

    static boolean allowed(Context ctx) {
        return ctx.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    static boolean matches(Context ctx, String member, String secret) {
        SharedPreferences p = prefs(ctx);
        return !member.isEmpty() && !secret.isEmpty() &&
            member.equals(p.getString("member", "")) && secret.equals(p.getString("secret", ""));
    }

    static String screen(String requested) {
        if ("announce".equals(requested) || "tasks".equals(requested) ||
            "surveys".equals(requested) || "roadmap".equals(requested)) return requested;
        return "";
    }

    static synchronized void post(Context ctx, String member, String secret, String key,
                                  String requestedScreen, String title, String body) {
        key = TeamNotificationKey.canonical(key);
        if (!matches(ctx, member, secret) || !allowed(ctx) || key == null ||
            title == null || title.trim().isEmpty()) return;
        SharedPreferences p = prefs(ctx);
        long now = System.currentTimeMillis();
        boolean survey = TeamNotificationKey.isSurvey(key);
        long seen = p.getLong("seen:" + key, 0);
        if (survey) {
            // Upgrades must remember a survey already delivered with the old publish key.
            String date = key.substring("survey-".length());
            seen = Math.max(seen, p.getLong("seen:survey-published-" + date, 0));
        }
        if (!TeamNotificationKey.shouldAlert(key, seen, now)) return;
        boolean digest = key.startsWith("digest-");
        String channel = survey ? SurveyNotifications.CHANNEL : digest ? DIGEST :
            key.startsWith("message-") ? CHAT : PRIORITY;
        channels(ctx);
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26 &&
            nm.getNotificationChannel(channel).getImportance() == NotificationManager.IMPORTANCE_NONE) return;
        String route = screen(requestedScreen);
        Intent open = new Intent(ctx, MainActivity.class)
            .setAction(survey ? "in.teamsync.portal.SURVEY" : "in.teamsync.portal.TEAM_NOTIFICATION")
            .setData(Uri.parse("teamsync://notification/" + Uri.encode(key)))
            .putExtra("teamScreen", route)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String text = body == null ? "" : limit(body, 400);
        NotificationCompat.Builder n = new NotificationCompat.Builder(ctx, channel)
            .setSmallIcon(R.drawable.ic_teamsync_notification)
            .setLargeIcon(Icon.createWithResource(ctx, R.mipmap.ic_launcher_round))
            .setContentTitle(limit(title, 120)).setContentText(text).setStyle(new NotificationCompat.BigTextStyle().bigText(text))
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setContentIntent(tap).setAutoCancel(true)
            .setOnlyAlertOnce(!survey)
            .setPriority(digest ? NotificationCompat.PRIORITY_LOW : channel.equals(CHAT) ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT);
        try {
            if (survey) nm.notify(SurveyNotifications.JOB, n.build());
            else nm.notify(key, 1, n.build());
            p.edit().putLong("seen:" + key, now).apply();
        } catch (SecurityException ignored) {
            // The user may revoke permission between allowed() and notify().
        }
        SharedPreferences.Editor edit = p.edit();
        for (Map.Entry<String, ?> entry : p.getAll().entrySet()) {
            if (entry.getKey().startsWith("seen:") && entry.getValue() instanceof Long &&
                now - (Long) entry.getValue() > SEEN_AGE) edit.remove(entry.getKey());
        }
        edit.apply();
    }

    private static String limit(String value, int maximum) {
        return value.length() <= maximum ? value : value.substring(0, maximum);
    }
}
