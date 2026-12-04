package com.reboot.week;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Re-arms the next reminder after reboot, app update or a clock/time-zone change. */
public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        Context ctx = c.getApplicationContext();
        Scheduler.prefs(ctx).edit().putLong("lastFired", System.currentTimeMillis()).apply();
        Scheduler.scheduleNext(ctx);
    }
}
