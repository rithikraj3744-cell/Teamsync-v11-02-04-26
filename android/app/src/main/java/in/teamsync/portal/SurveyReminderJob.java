package in.teamsync.portal;

import android.app.NotificationManager;
import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONArray;
import org.json.JSONObject;

public class SurveyReminderJob extends JobService {
    private static final String ENDPOINT = "https://teamsyncv11.vercel.app/api/device-access";
    private final ConcurrentHashMap<Integer, Thread> running = new ConcurrentHashMap<>();

    @Override public boolean onStartJob(JobParameters params) {
        Thread worker = new Thread(() -> {
            try { check(params); }
            catch (Exception e) {
                if (!Thread.currentThread().isInterrupted()) Log.w("TeamSync", "Team activity check unavailable");
            } finally {
                Thread finished = Thread.currentThread();
                new Handler(Looper.getMainLooper()).post(() -> {
                    if (running.remove(params.getJobId(), finished)) jobFinished(params, false);
                });
            }
        });
        running.put(params.getJobId(), worker);
        worker.start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        Thread previous = running.remove(params.getJobId());
        if (previous != null) previous.interrupt();
        return !TeamNotificationDelivery.prefs(this).getString("member", "").isEmpty();
    }

    private boolean active(JobParameters params, String member, String secret) {
        return running.get(params.getJobId()) == Thread.currentThread() &&
            TeamNotificationDelivery.matches(this, member, secret);
    }

    private JSONObject activity(String member, String secret) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(ENDPOINT).openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10000);
            c.setReadTimeout(10000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type", "application/json");
            JSONObject payload = new JSONObject().put("action", "activity").put("member", member)
                .put("platform", "android").put("secret", secret);
            try (OutputStream out = c.getOutputStream()) {
                out.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }
            int status = c.getResponseCode();
            if (status == 401 || status == 403) return null;
            if (status != 200) throw new IOException("Team activity unavailable");
            try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                StringBuilder data = new StringBuilder();
                String line;
                while ((line = r.readLine()) != null) {
                    data.append(line);
                    if (data.length() > 262144) throw new IOException("Team activity response too large");
                }
                return new JSONObject(data.toString());
            }
        } finally { c.disconnect(); }
    }

    private void check(JobParameters params) throws Exception {
        SharedPreferences p = TeamNotificationDelivery.prefs(this);
        String member = p.getString("member", "");
        String secret = p.getString("secret", "");
        if (!active(params, member, secret) || !TeamNotificationDelivery.allowed(this)) return;
        TeamPush.refresh(this);
        JSONObject result = activity(member, secret);
        if (!active(params, member, secret) || result == null) return;
        JSONArray alerts = result.optJSONArray("alerts");
        for (int i = 0; alerts != null && i < alerts.length(); i++) {
            if (!active(params, member, secret)) return;
            JSONObject a = alerts.optJSONObject(i);
            if (a == null) continue;
            TeamNotificationDelivery.post(this, member, secret, a.optString("key"), a.optString("screen"),
                a.optString("title"), a.optString("body"), 0);
        }
        if (!active(params, member, secret) || !result.has("survey")) return;
        JSONObject survey = result.optJSONObject("survey");
        if (survey == null) {
            getSystemService(NotificationManager.class).cancel(SurveyNotifications.JOB);
            return;
        }
        String day = survey.optString("date", "");
        if (!day.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) return;
        TeamNotificationDelivery.post(this, member, secret, "survey-" + day, "surveys",
            "Daily survey reminder", survey.optString("title", "Your survey") +
            " is pending. Open TeamSync to check in.", SurveyNotifications.INTERVAL);
    }
}
