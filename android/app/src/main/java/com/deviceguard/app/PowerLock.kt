package com.deviceguard.app

import android.app.Activity
import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.PowerManager

/**
 * Rule "switching the tablet off": all apps keep working, but inside Android's managed (lock task) mode without the power menu.
 * Android also hides the quick settings in this mode. Holding the hardware keys for a forced restart cannot be blocked by any app.
 */
class PowerLock(private val ctx: Context) {
    private val dpm = ctx.getSystemService(DevicePolicyManager::class.java)
    private val admin = ComponentName(ctx, AdminReceiver::class.java)
    private val am = ctx.getSystemService(ActivityManager::class.java)
    private val on get() = am.lockTaskModeState == ActivityManager.LOCK_TASK_MODE_LOCKED
    private val features = DevicePolicyManager.LOCK_TASK_FEATURE_HOME or DevicePolicyManager.LOCK_TASK_FEATURE_OVERVIEW or
        DevicePolicyManager.LOCK_TASK_FEATURE_NOTIFICATIONS or DevicePolicyManager.LOCK_TASK_FEATURE_SYSTEM_INFO or DevicePolicyManager.LOCK_TASK_FEATURE_KEYGUARD

    /** Call from a background thread. Throws when Android did not switch the mode on. */
    @Synchronized
    fun apply(wanted: Boolean) {
        if (LostMode(ctx).active) return // lost mode pins its own screen, which has no power menu either
        if (!wanted) { off(); return }
        val apps = ctx.packageManager.getInstalledPackages(0).map { it.packageName }.toSet()
        if (dpm.getLockTaskPackages(admin).toSet() != apps) dpm.setLockTaskPackages(admin, apps.toTypedArray())
        if (dpm.getLockTaskFeatures(admin) != features) dpm.setLockTaskFeatures(admin, features)
        if (on) return
        // It starts on the home screen, so wait until somebody has unlocked the tablet
        if (!ctx.getSystemService(PowerManager::class.java).isInteractive || ctx.getSystemService(KeyguardManager::class.java).isKeyguardLocked) return
        ctx.startActivity(Intent(ctx, PowerLockActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION))
        repeat(20) { if (on) return; Thread.sleep(250) }
        error("Android did not lock the power menu")
    }

    fun off() {
        if (dpm.getLockTaskPackages(admin).isNotEmpty()) dpm.setLockTaskPackages(admin, emptyArray()) // Android leaves the mode by itself
    }
}

/** Invisible. Android starts the managed mode only from an own screen; this one starts it, opens the home screen and stays behind it. */
class PowerLockActivity : Activity() {
    override fun onResume() {
        super.onResume()
        val on = getSystemService(ActivityManager::class.java).lockTaskModeState == ActivityManager.LOCK_TASK_MODE_LOCKED
        if (!on) runCatching { startLockTask() }
        startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
