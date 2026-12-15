package in.teamsync.portal;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;

@CapacitorPlugin(name="SurveyNotifications", permissions={@Permission(alias="notify", strings={Manifest.permission.POST_NOTIFICATIONS})})
public class SurveyNotifications extends Plugin {
    static final String CHANNEL = "daily_surveys";
    static final int JOB = 3010;
    private static final int IMMEDIATE_JOB = 3011;
    private static final long POLL_INTERVAL = 15 * 60 * 1000L;

    @PluginMethod public void setAppearance(PluginCall call) {
        boolean light=Boolean.TRUE.equals(call.getBoolean("light"));
        getActivity().runOnUiThread(()->{
            android.view.Window window=getActivity().getWindow();
            androidx.core.view.WindowInsetsControllerCompat bars=androidx.core.view.WindowCompat.getInsetsController(window,window.getDecorView());
            bars.setAppearanceLightStatusBars(light);
            bars.setAppearanceLightNavigationBars(light);
            window.setStatusBarColor(android.graphics.Color.parseColor(light?"#FFFFFF":"#1A1928"));
            call.resolve();
        });
    }
    @PluginMethod public void permissionStatus(PluginCall call) {
        boolean allowed = TeamNotificationDelivery.allowed(getContext()) &&
            (Build.VERSION.SDK_INT < 33 || getPermissionState("notify") == PermissionState.GRANTED);
        call.resolve(new JSObject().put("granted", allowed));
    }
    @PluginMethod public void enable(PluginCall call) {
        String member = call.getString("member", "");
        String secret = call.getString("secret", "");
        if (!member.matches("[0-9]{1,20}") || !secret.matches("\\w{64}")) {
            call.reject("Sign in to enable TeamSync notifications.");
            return;
        }
        Context ctx = getContext();
        synchronized (TeamNotificationDelivery.class) {
            android.content.SharedPreferences p = TeamNotificationDelivery.prefs(ctx);
            if (!member.equals(p.getString("member", "")) || !secret.equals(p.getString("secret", ""))) clear(ctx);
            p.edit().putString("member", member).putString("secret", secret).apply();
        }
        TeamNotificationDelivery.channels(ctx);
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notify") != PermissionState.GRANTED) {
            requestPermissionForAlias("notify", call, "schedule");
        } else schedule(call);
    }

    @PermissionCallback private void schedule(PluginCall call) {
        Context ctx = getContext();
        if (!TeamNotificationDelivery.matches(ctx, call.getString("member", ""), call.getString("secret", ""))) {
            call.reject("Member changed.");
            return;
        }
        if (!TeamNotificationDelivery.allowed(ctx) ||
            (Build.VERSION.SDK_INT >= 33 && getPermissionState("notify") != PermissionState.GRANTED)) {
            call.reject("Allow TeamSync notifications in Android settings.");
            return;
        }
        TeamPush.refresh(ctx);
        JobScheduler jobs = ctx.getSystemService(JobScheduler.class);
        JobInfo pending = jobs.getPendingJob(JOB);
        boolean fallback = pending != null && pending.getIntervalMillis() == POLL_INTERVAL;
        if (!fallback) {
            JobInfo job = new JobInfo.Builder(JOB, new ComponentName(ctx, SurveyReminderJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(POLL_INTERVAL).setPersisted(true).build();
            try { fallback = jobs.schedule(job) == JobScheduler.RESULT_SUCCESS; }
            catch (SecurityException ignored) { /* FCM can still operate independently. */ }
        }
        scheduleImmediate(ctx);
        if (!fallback && !TeamPush.available(ctx)) {
            call.reject("Android could not enable TeamSync notifications.");
            return;
        }
        call.resolve(new JSObject().put("pollingScheduled", fallback).put("nativePushConfigured", TeamPush.available(ctx)));
    }

    static void scheduleImmediate(Context ctx) {
        android.content.SharedPreferences p = TeamNotificationDelivery.prefs(ctx);
        if (p.getString("member", "").isEmpty() || !TeamNotificationDelivery.allowed(ctx)) return;
        JobScheduler jobs = ctx.getSystemService(JobScheduler.class);
        long now = System.currentTimeMillis();
        synchronized (TeamNotificationDelivery.class) {
            if (now - p.getLong("lastImmediatePoll", 0) < 60000 ||
                jobs.getPendingJob(IMMEDIATE_JOB) != null || p.getString("member", "").isEmpty()) return;
            JobInfo job = new JobInfo.Builder(IMMEDIATE_JOB, new ComponentName(ctx, SurveyReminderJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setMinimumLatency(0).build();
            try {
                if (jobs.schedule(job) == JobScheduler.RESULT_SUCCESS) p.edit().putLong("lastImmediatePoll", now).apply();
            } catch (RuntimeException ignored) { /* Periodic fallback and FCM remain active. */ }
        }
    }

    @Override protected void handleOnResume() {
        super.handleOnResume();
        TeamPush.refresh(getContext());
        scheduleImmediate(getContext());
    }

    private static void clear(Context ctx) {
        synchronized (TeamNotificationDelivery.class) {
            android.content.SharedPreferences p = TeamNotificationDelivery.prefs(ctx);
            TeamPush.unregister(ctx, p);
            p.edit().clear().apply();
            JobScheduler jobs = ctx.getSystemService(JobScheduler.class);
            jobs.cancel(JOB);
            jobs.cancel(IMMEDIATE_JOB);
            ctx.getSystemService(NotificationManager.class).cancelAll();
        }
    }

    @PluginMethod public void consumeTap(PluginCall call) {
        android.content.Intent intent = getActivity().getIntent();
        String action = intent.getAction();
        String screen = TeamNotificationDelivery.screen(intent.getStringExtra("teamScreen"));
        boolean opened = "in.teamsync.portal.SURVEY".equals(action);
        intent.removeExtra("teamScreen");
        if (opened || "in.teamsync.portal.TEAM_NOTIFICATION".equals(action)) {
            intent.setAction(android.content.Intent.ACTION_MAIN);
            intent.setData(null);
        }
        call.resolve(new JSObject().put("opened", opened).put("screen", screen));
    }

    @PluginMethod public void disable(PluginCall call) { clear(getContext()); call.resolve(); }
    @PluginMethod public void dismiss(PluginCall call) {
        getContext().getSystemService(NotificationManager.class).cancel(JOB);
        call.resolve();
    }
}
