package com.deviceguard.app

import android.app.ActivityManager
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** The power menu must open without the rule, not open with it, and everything else must keep working. */
@RunWith(AndroidJUnit4::class)
class PowerTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val am = ctx.getSystemService(ActivityManager::class.java)
    private fun shell(cmd: String) = InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(cmd).use {
        android.os.ParcelFileDescriptor.AutoCloseInputStream(it).bufferedReader().readText()
    }
    private fun log(s: String) { android.util.Log.i("DGTest", s) }
    private fun menu(): Boolean {
        shell("cmd window dismiss-keyguard"); Thread.sleep(500)
        shell("input keyevent --longpress KEYCODE_POWER"); Thread.sleep(2500)
        val w = shell("dumpsys window windows").lines().filter { "Window #" in it }
        val open = w.any { "GlobalActions" in it || "ActionsDialog" in it }
        log("Power menu open=$open, windows=${w.take(5).map { it.trim() }}")
        shell("input keyevent KEYCODE_BACK"); shell("input keyevent KEYCODE_WAKEUP"); shell("cmd window dismiss-keyguard"); Thread.sleep(1000)
        return open
    }
    private fun top() = shell("dumpsys activity activities").lines().first { "ResumedActivity" in it }
    private fun policy(v: Int, on: Boolean) = JSONObject().put("id", "p").put("version", v).put("app_mode", "blocklist").put("packages", JSONArray()).put("block_power_off", on).put("password_complexity", "none")

    @Test
    fun powerMenuIsLocked() {
        val store = Store(ctx); val pm = PolicyManager(ctx)
        try {
            shell("settings put global power_button_long_press 1"); shell("input keyevent KEYCODE_WAKEUP")
            assertTrue("the power menu opens without the rule", menu())

            store.policy = policy(1, true); pm.apply()
            assertEquals(emptyList<String>(), store.policyErrors)
            assertEquals(ActivityManager.LOCK_TASK_MODE_LOCKED, am.lockTaskModeState)
            assertFalse("the power menu must stay closed", menu())

            shell("am start -n com.android.settings/.Settings"); Thread.sleep(3000)
            log("Opened: ${top()}"); assertTrue("other apps still open", "com.android.settings" in top())
            shell("input keyevent KEYCODE_HOME"); Thread.sleep(2500)
            log("Home: ${top()}"); assertFalse("the home button still works", "com.android.settings" in top())
            assertFalse("still closed after using apps", menu())
            shell("input keyevent KEYCODE_SLEEP"); Thread.sleep(1500); shell("input keyevent KEYCODE_WAKEUP"); shell("cmd window dismiss-keyguard"); Thread.sleep(1000)
            assertEquals("survives the screen going off", ActivityManager.LOCK_TASK_MODE_LOCKED, am.lockTaskModeState)

            // Lost mode takes over and gives the rule back afterwards
            store.deviceId = "00000000-0000-0000-0000-000000000000"; store.secret = "test"
            store.settings = JSONObject().put("lost", JSONObject().put("since", "t1").put("message", "Test").put("phone", JSONObject.NULL))
            LostMode(ctx).refresh(); Thread.sleep(6000)
            log("Lost: ${top()}"); assertTrue("lost screen is up", "LostActivity" in top())
            shell("input keyevent KEYCODE_HOME"); Thread.sleep(2000)
            assertTrue("lost screen cannot be left", "LostActivity" in top())
            assertFalse("no power menu in lost mode", menu())
            store.settings = JSONObject(); Thread.sleep(9000)
            log("After lost: ${top()} state=${am.lockTaskModeState}"); assertFalse("LostActivity" in top())
            pm.apply(); assertEquals("the rule is back", ActivityManager.LOCK_TASK_MODE_LOCKED, am.lockTaskModeState)

            store.policy = policy(2, false); pm.apply(); Thread.sleep(3000)
            assertEquals(ActivityManager.LOCK_TASK_MODE_NONE, am.lockTaskModeState)
            assertTrue("the power menu opens again", menu())
            log("POWER LOCK OK")
        } finally {
            store.settings = JSONObject(); store.deviceId = null; store.secret = null
            store.policy = policy(3, false); runCatching { pm.apply() }; store.policy = null
        }
    }
}
