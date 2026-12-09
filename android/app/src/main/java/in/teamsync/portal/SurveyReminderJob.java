package in.teamsync.portal;

import android.app.*;
import android.app.job.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import java.io.*;
import java.net.*;
import java.text.SimpleDateFormat;
import java.util.*;
import org.json.*;

/** Reads the same two Firestore documents as the signed-in portal's inbox. */
public class SurveyReminderJob extends JobService {
    private static final String ROOT = "https://firestore.googleapis.com/v1/projects/teamsync03-3d5fc/databases/(default)/documents/";
    private volatile Thread worker;
    private static JSONObject read(String collection, String id) throws Exception {
        HttpURLConnection c = (HttpURLConnection)new URL(ROOT+collection+"/"+Uri.encode(id)).openConnection();
        try {
            c.setConnectTimeout(10000); c.setReadTimeout(10000); c.setUseCaches(false);
            int status = c.getResponseCode();
            if (status==404) return null;
            if (status!=200) throw new IOException("Firestore HTTP "+status);
            try (BufferedReader reader=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))) {
                StringBuilder result=new StringBuilder(); String line;
                while ((line=reader.readLine())!=null) result.append(line);
                return new JSONObject(result.toString()).getJSONObject("fields");
            }
        } finally { c.disconnect(); }
    }
    @Override public boolean onStartJob(JobParameters params) {
        worker = new Thread(() -> {
            try { check(); } catch(Exception e) { Log.w("TeamSync","Survey check unavailable",e); }
            new Handler(Looper.getMainLooper()).post(()->{ if (worker!=null && currentParams==params) {worker=null; jobFinished(params,false);} });
        });
        currentParams=params; worker.start(); return true;
    }
    private JobParameters currentParams;
    @Override public boolean onStopJob(JobParameters params) {
        Thread previous=worker; worker=null; currentParams=null;
        if(previous!=null) previous.interrupt(); return true;
    }
    private boolean deviceAuthorized(String member, String secret) throws Exception {
        if (secret.isEmpty()) return false;
        HttpURLConnection c=(HttpURLConnection)new URL("https://teamsyncv11.vercel.app/api/device-access").openConnection();
        try {
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(10000); c.setReadTimeout(10000);
            c.setRequestMethod("POST"); c.setDoOutput(true);
            c.setRequestProperty("Content-Type","application/json");
            JSONObject payload=new JSONObject().put("action","resume").put("member",member).put("platform","android").put("secret",secret);
            try(OutputStream out=c.getOutputStream()){out.write(payload.toString().getBytes("UTF-8"));}
            return c.getResponseCode()==200;
        } finally {c.disconnect();}
    }
    private void check() throws Exception {
        SharedPreferences prefs=getSharedPreferences("survey",0);
        String member=prefs.getString("member", ""); if(member.isEmpty()) return;
        if(!deviceAuthorized(member,prefs.getString("secret",""))) return;
        SimpleDateFormat date=new SimpleDateFormat("yyyy-MM-dd",Locale.ROOT);
        date.setTimeZone(TimeZone.getTimeZone("Asia/Kolkata")); String day=date.format(new Date());
        JSONObject survey=read("dailySurveys",day);
        boolean pending=false;
        if (survey!=null && "active".equals(survey.getJSONObject("state").optString("stringValue"))) {
            JSONArray roster=survey.getJSONObject("roster").getJSONObject("arrayValue").optJSONArray("values");
            for(int i=0; roster!=null && i<roster.length();i++) {
                JSONObject id=roster.getJSONObject(i).getJSONObject("mapValue").getJSONObject("fields").getJSONObject("id");
                if(member.equals(id.optString("stringValue",id.optString("integerValue")))) {
                    JSONObject record=read("surveyCompletions",day+"_"+member);
                    pending=record==null || !record.getJSONObject("completed").getBoolean("booleanValue"); break;
                }
            }
        }
        if(Thread.currentThread()!=worker || !member.equals(prefs.getString("member",""))) return;
        NotificationManager nm=getSystemService(NotificationManager.class);
        if(!pending) { nm.cancel(SurveyNotifications.JOB); return; }
        if(!nm.areNotificationsEnabled()) return;
        long now=System.currentTimeMillis();
        if(day.equals(prefs.getString("day","")) && now-prefs.getLong("sent",0)<SurveyNotifications.INTERVAL) return;
        Intent open=new Intent(this,MainActivity.class).setAction("in.teamsync.portal.SURVEY").addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent tap=PendingIntent.getActivity(this,0,open,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification n=new NotificationCompat.Builder(this,SurveyNotifications.CHANNEL).setSmallIcon(android.R.drawable.ic_popup_reminder)
            .setContentTitle("Daily survey reminder").setContentText("Your survey is pending. Open TeamSync to check in.")
            .setContentIntent(tap).setAutoCancel(true).build();
        nm.notify(SurveyNotifications.JOB,n);
        prefs.edit().putString("day",day).putLong("sent",now).apply();
    }
}
