package com.reboot.week;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

/** Stores the reminder list from the web UI and keeps exactly one alarm armed for the next one. */
public final class Scheduler {
    static final String CHANNEL = "reboot_reminders";
    private static final String PREFS = "reminders";

    private Scheduler() {}

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static void ensureChannel(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        NotificationChannel ch = new NotificationChannel(CHANNEL, "Напоминания плана", NotificationManager.IMPORTANCE_HIGH);
        ch.setDescription("Подъём, еда, вода, прогулки, практики Зеланда, дневник");
        ch.enableVibration(true);
        ch.enableLights(true);
        ch.setLightColor(Color.parseColor("#7c5cff"));
        nm.createNotificationChannel(ch);
    }

    static void save(Context c, String json) {
        prefs(c).edit().putString("list", json).putLong("last", System.currentTimeMillis()).apply();
    }

    static JSONArray list(Context c) {
        try {
            return new JSONArray(prefs(c).getString("list", "[]"));
        } catch (Exception e) {
            return new JSONArray();
        }
    }

    static long nextTime(Context c) {
        JSONArray a = list(c);
        long now = System.currentTimeMillis();
        long best = 0;
        for (int i = 0; i < a.length(); i++) {
            long t = a.optJSONObject(i).optLong("t");
            if (t > now && (best == 0 || t < best)) best = t;
        }
        return best;
    }

    static PendingIntent alarmIntent(Context c) {
        Intent i = new Intent(c, AlarmReceiver.class);
        return PendingIntent.getBroadcast(c, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static void scheduleNext(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent pi = alarmIntent(c);
        am.cancel(pi);
        long t = nextTime(c);
        if (t == 0) return;
        try {
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
            } else {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
            }
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, t, pi);
        }
    }

    /** Posts every reminder that became due since the last fire (at most the 3 latest), then re-arms. */
    static void fireDue(Context c) {
        SharedPreferences p = prefs(c);
        long lastFired = p.getLong("lastFired", p.getLong("last", 0));
        long now = System.currentTimeMillis() + 30_000;
        JSONArray a = list(c);
        int posted = 0;
        long newest = lastFired;
        for (int i = a.length() - 1; i >= 0 && posted < 3; i--) {
            JSONObject o = a.optJSONObject(i);
            long t = o.optLong("t");
            if (t > lastFired && t <= now && now - t < 6 * 3600_000L) {
                notify(c, (int) ((t / 60000) % 100000), o.optString("title"), o.optString("text"));
                posted++;
            }
            if (t <= now && t > newest) newest = t;
        }
        p.edit().putLong("lastFired", newest).apply();
        scheduleNext(c);
    }

    @SuppressWarnings("deprecation")
    static void notify(Context c, int id, String title, String text) {
        ensureChannel(c);
        Intent open = new Intent(c, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(c, id, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(c, CHANNEL) : new Notification.Builder(c);
        b.setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle(title)
                .setContentText(text)
                .setStyle(new Notification.BigTextStyle().bigText(text))
                .setColor(Color.parseColor("#7c5cff"))
                .setAutoCancel(true)
                .setContentIntent(pi);
        if (Build.VERSION.SDK_INT < 26) {
            b.setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        }
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        try {
            nm.notify(id, b.build());
        } catch (SecurityException ignored) {
            // notification permission not granted
        }
    }
}
