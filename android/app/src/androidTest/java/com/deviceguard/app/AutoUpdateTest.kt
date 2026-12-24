package com.deviceguard.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith

/** Downloads and installs the version that is really published, without any command. The script checks the new version. */
@RunWith(AndroidJUnit4::class)
class AutoUpdateTest {
    @Test
    fun updatesItself() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val store = Store(ctx)
        store.updateChecked = 0; store.updateCommand = null
        store.settings = JSONObject().put("auto_update", false)
        Updater(ctx).automatic(); assertEquals("switched off in Settings", 0L, store.updateChecked)
        store.settings = JSONObject().put("auto_update", true)
        Updater(ctx).automatic()
        Thread.sleep(60_000)
    }
}
