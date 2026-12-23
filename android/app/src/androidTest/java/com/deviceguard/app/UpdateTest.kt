package com.deviceguard.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Run alone and last: the update replaces the app, which ends this process. The script checks the new version. */
@RunWith(AndroidJUnit4::class)
class UpdateTest {
    @Test
    fun installsWithoutAsking() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        assertTrue(PolicyManager(ctx).isOwner)
        val dpm = ctx.getSystemService(android.app.admin.DevicePolicyManager::class.java)
        dpm.addUserRestriction(android.content.ComponentName(ctx, AdminReceiver::class.java), android.os.UserManager.DISALLOW_INSTALL_APPS)
        Updater(ctx).install(File("/data/local/tmp/next.apk"))
        Thread.sleep(60_000)
    }
}
