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
    static final long INTERVAL = 30 * 60 * 1000L;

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
    @PluginMethod public void enable(PluginCall call) {
        String member = call.getString("member", "");
        if (member.isEmpty()) { call.reject("Sign in to enable reminders."); return; }
        Context ctx = getContext();
        if (!member.equals(ctx.getSharedPreferences("survey", 0).getString("member", ""))) clear(ctx);
        ctx.getSharedPreferences("survey", 0).edit().putString("member", member).putString("secret",call.getString("secret","")).apply();
        if (Build.VERSION.SDK_INT >= 33 && getPermissionState("notify") != PermissionState.GRANTED) {
            requestPermissionForAlias("notify", call, "schedule");
        } else schedule(call);
    }
    @PermissionCallback private void schedule(PluginCall call) {
        Context ctx = getContext();
        if (!call.getString("member", "").equals(ctx.getSharedPreferences("survey",0).getString("member",""))) {
            call.reject("Member changed."); return;
        }
        NotificationManager nm = ctx.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CHANNEL,"Daily survey reminders",NotificationManager.IMPORTANCE_DEFAULT));
            if (nm.getNotificationChannel(CHANNEL).getImportance()==NotificationManager.IMPORTANCE_NONE) {
                call.reject("Enable Daily survey reminders in Android notification settings."); return;
            }
        }
        if (!nm.areNotificationsEnabled()) { call.reject("Allow TeamSync notifications in Android settings."); return; }
        JobScheduler jobs = ctx.getSystemService(JobScheduler.class);
        if (jobs.getPendingJob(JOB)==null) {
            JobInfo job = new JobInfo.Builder(JOB,new ComponentName(ctx,SurveyReminderJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPeriodic(INTERVAL).setPersisted(true).build();
            try {
                if (jobs.schedule(job) != JobScheduler.RESULT_SUCCESS) {
                    call.reject("Android could not schedule reminders.");
                    return;
                }
            } catch (SecurityException e) {
                call.reject("Android denied reminder scheduling.", e);
                return;
            }
        }
        call.resolve();
    }
    private static void clear(Context ctx) {
        ctx.getSharedPreferences("survey",0).edit().clear().apply();
        ctx.getSystemService(JobScheduler.class).cancel(JOB);
        ctx.getSystemService(NotificationManager.class).cancelAll();
    }
    @PluginMethod public void consumeTap(PluginCall call) {
        android.content.Intent intent=getActivity().getIntent();
        String screen=intent.getStringExtra("teamScreen");
        boolean opened="in.teamsync.portal.SURVEY".equals(intent.getAction());
        intent.removeExtra("teamScreen");
        if(opened) intent.setAction(android.content.Intent.ACTION_MAIN);
        call.resolve(new JSObject().put("opened",opened).put("screen",screen));
    }
    @PluginMethod public void disable(PluginCall call) { clear(getContext()); call.resolve(); }
    @PluginMethod public void dismiss(PluginCall call) { getContext().getSystemService(NotificationManager.class).cancel(JOB); call.resolve(); }
}
