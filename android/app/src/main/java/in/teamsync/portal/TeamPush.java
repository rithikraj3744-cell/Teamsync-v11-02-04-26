package in.teamsync.portal;

import android.content.Context;
import android.content.SharedPreferences;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

final class TeamPush {
    private static final String ENDPOINT = "https://teamsyncv11.vercel.app/api/device-access";
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private static final long TOKEN_REFRESH = 12 * 60 * 60 * 1000L;

    static boolean available(Context ctx) { return !FirebaseApp.getApps(ctx).isEmpty(); }

    static void refresh(Context ctx) {
        Context app = ctx.getApplicationContext();
        if (!available(app) || !TeamNotificationDelivery.allowed(app)) return;
        SharedPreferences p = TeamNotificationDelivery.prefs(app);
        String member = p.getString("member", "");
        String secret = p.getString("secret", "");
        if (!TeamNotificationDelivery.matches(app, member, secret)) return;
        try {
            FirebaseMessaging fcm = FirebaseMessaging.getInstance();
            fcm.setAutoInitEnabled(true);
            fcm.getToken().addOnSuccessListener(token -> register(app, member, secret, token));
        } catch (RuntimeException ignored) {
            // A missing or unavailable Firebase environment must not block local polling.
        }
    }

    static void newToken(Context ctx, String token) {
        SharedPreferences p = TeamNotificationDelivery.prefs(ctx);
        register(ctx, p.getString("member", ""), p.getString("secret", ""), token);
    }

    private static void register(Context ctx, String member, String secret, String token) {
        if (token == null || token.isEmpty()) return;
        WORKER.execute(() -> {
            if (!TeamNotificationDelivery.allowed(ctx) || !TeamNotificationDelivery.matches(ctx, member, secret)) return;
            SharedPreferences p = TeamNotificationDelivery.prefs(ctx);
            if (token.equals(p.getString("pushToken", "")) &&
                System.currentTimeMillis() - p.getLong("pushRegistered", 0) < TOKEN_REFRESH) return;
            // Store the attempted token so sign-out can revoke it even during a pending request.
            synchronized (TeamNotificationDelivery.class) {
                if (!TeamNotificationDelivery.matches(ctx, member, secret)) return;
                p.edit().putString("pushAttempt", token).apply();
            }
            if (request("register-notifications", member, secret, token)) {
                synchronized (TeamNotificationDelivery.class) {
                    if (TeamNotificationDelivery.matches(ctx, member, secret)) {
                        p.edit().putString("pushToken", token).putLong("pushRegistered", System.currentTimeMillis()).apply();
                    }
                }
            }
        });
    }

    static void unregister(Context ctx, SharedPreferences p) {
        String member = p.getString("member", "");
        String secret = p.getString("secret", "");
        String attempted = p.getString("pushAttempt", "");
        String registered = p.getString("pushToken", "");
        if (member.isEmpty() || secret.isEmpty()) return;
        try {
            if (available(ctx)) FirebaseMessaging.getInstance().setAutoInitEnabled(false);
        } catch (RuntimeException ignored) { /* Sign-out still clears local delivery state. */ }
        WORKER.execute(() -> {
            if (!registered.isEmpty()) request("unregister-notifications", member, secret, registered);
            if (!attempted.isEmpty() && !attempted.equals(registered)) request("unregister-notifications", member, secret, attempted);
        });
    }

    private static boolean request(String action, String member, String secret, String token) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(ENDPOINT).openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            JSONObject data = new JSONObject().put("action", action).put("member", member)
                .put("platform", "android").put("secret", secret).put("token", token);
            try (OutputStream out = c.getOutputStream()) {
                out.write(data.toString().getBytes(StandardCharsets.UTF_8));
            }
            return c.getResponseCode() == 200;
        } catch (Exception ignored) {
            // No enrollment secrets or FCM tokens in logs. The next launch/poll retries registration.
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
