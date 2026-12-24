package com.deviceguard.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** A tablet in deep sleep must still report. Runs with the network off, so the real server is never contacted. */
@RunWith(AndroidJUnit4::class)
class WakeTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private fun shell(cmd: String) = InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(cmd).use {
        android.os.ParcelFileDescriptor.AutoCloseInputStream(it).bufferedReader().readText()
    }

    @Test
    fun reportsInDeepSleep() {
        val store = Store(ctx)
        try {
            store.settings = JSONObject().put("report_minutes", 1)
            store.secret = "test"; store.deviceId = "00000000-0000-0000-0000-000000000000"
            Agent.start(ctx)
            Thread.sleep(8_000)
            shell("dumpsys battery unplug"); shell("input keyevent 223")
            android.util.Log.i("DGTest", "Deep sleep: ${shell("dumpsys deviceidle force-idle").trim()}")
            val asleep = System.currentTimeMillis()
            var waited = 0
            while (Agent.lastWake < asleep && waited++ < 60) Thread.sleep(5_000)
            android.util.Log.i("DGTest", "State ${shell("dumpsys deviceidle get deep").trim()}, woke after ${(Agent.lastWake - asleep) / 1000} s, last result ${store.lastError}")
            assertTrue("the alarm must ring in deep sleep", Agent.lastWake >= asleep)
        } finally {
            shell("dumpsys deviceidle unforce"); shell("dumpsys battery reset"); shell("input keyevent 224")
            Agent.stop(ctx); store.deviceId = null; store.secret = null
        }
    }
}
