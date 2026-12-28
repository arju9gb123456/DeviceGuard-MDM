package com.deviceguard.app

import android.Manifest
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.os.UserManager
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/** Needs DeviceGuard to be Device Owner; .github/workflows/device-test.yml prepares that on an emulator. */
@RunWith(AndroidJUnit4::class)
class DeviceOwnerTest {
    private val ctx = InstrumentationRegistry.getInstrumentation().targetContext
    private val dpm = ctx.getSystemService(DevicePolicyManager::class.java)
    private val um = ctx.getSystemService(UserManager::class.java)
    private val admin = ComponentName(ctx, AdminReceiver::class.java)
    private val settingsApp = "com.android.settings"

    private fun policy(version: Int, mode: String, packages: List<String>, strict: Boolean) = JSONObject()
        .put("id", "11111111-1111-1111-1111-111111111111").put("version", version).put("app_mode", mode).put("packages", JSONArray(packages))
        .put("lock_wifi", strict).put("block_installs", strict).put("block_unknown_sources", true).put("block_factory_reset", strict)
        .put("block_usb_transfer", strict).put("block_date_time", strict).put("force_location", true)
        .put("password_complexity", "none").put("keep_wifi_on", strict).put("blocked_sites", JSONArray(if (strict) listOf("youtube.com") else emptyList<String>())).put("max_lock_seconds", if (strict) 60 else 0)

    private fun shell(cmd: String) = InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(cmd).use {
        android.os.ParcelFileDescriptor.AutoCloseInputStream(it).bufferedReader().readText()
    }

    private fun onScreen(pkg: String): Boolean {
        Thread.sleep(6000)
        val top = shell("dumpsys activity activities").lines().filter { "ResumedActivity" in it }.map { it.trim() }.distinct()
        android.util.Log.i("DGTest", "On screen: $top")
        return top.any { (if ("/" in pkg) pkg else "$pkg/") in it }
    }

    /** Small pictures in the build log, so the screens can be reviewed. */
    private fun shot(name: String) {
        val full = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()
        val out = java.io.ByteArrayOutputStream()
        android.graphics.Bitmap.createScaledBitmap(full, 640, 640 * full.height / full.width, true).compress(android.graphics.Bitmap.CompressFormat.JPEG, 60, out)
        java.io.File(ctx.getExternalFilesDir(null), "$name.jpg").writeBytes(out.toByteArray())
    }

    private fun open(pkg: String) = ctx.packageManager.getLaunchIntentForPackage(pkg)!!.component!!.flattenToString().let { shell("am start -n $it") }

    @Test
    fun applyClearAndRelease() {
        val store = Store(ctx)
        val pm = PolicyManager(ctx)
        assertTrue("must be Device Owner", pm.isOwner)
        val mac = pm.wifiMac(); Log.i("DGTest", "wifi mac $mac")
        assertTrue("the Wi-Fi address can be read: $mac", mac != null && mac.matches(Regex("([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}")) && mac != "02:00:00:00:00:00")

        store.secret = "s3cret"
        assertEquals("s3cret", store.secret)
        store.consent = true
        store.lastSync = System.currentTimeMillis()
        val apps = pm.launchable().map { it.first }
        android.util.Log.i("DGTest", "Launchable: $apps")
        val victim = listOf("com.google.android.deskclock", "com.google.android.calendar", "com.android.camera2", "com.android.chrome").first { it in apps }

        open(victim)
        assertTrue("$victim should open before it is blocked", onScreen(victim))

        // Blocklist, with Settings listed on purpose: it must stay usable
        store.policy = policy(1, "blocklist", listOf(victim, settingsApp, "not.installed.app"), true)
        pm.apply()
        assertEquals("errors: ${store.policyErrors}", "applied", store.policyState)
        assertTrue(dpm.isPackageSuspended(admin, victim))
        assertFalse(dpm.isPackageSuspended(admin, settingsApp))
        assertEquals(listOf(victim), store.suspended)
        assertFalse("the open app must close when it is blocked", onScreen(victim))
        android.util.Log.i("DGTest", "Start while blocked: " + open(victim).replace("\n", " "))
        assertFalse("a blocked app must not open", onScreen(victim))
        assertTrue(dpm.isUninstallBlocked(admin, victim))
        assertTrue(um.hasUserRestriction(UserManager.DISALLOW_ADD_USER))
        assertTrue(dpm.getApplicationRestrictions(admin, "com.android.chrome").getString("URLBlocklist")!!.contains("youtube.com"))
        for (r in listOf(UserManager.DISALLOW_CONFIG_WIFI, UserManager.DISALLOW_INSTALL_APPS, UserManager.DISALLOW_FACTORY_RESET, UserManager.DISALLOW_USB_FILE_TRANSFER))
            assertTrue(r, um.hasUserRestriction(r))
        assertTrue(dpm.isUninstallBlocked(admin, ctx.packageName))

        // Nobody can remove, disable, stop or empty DeviceGuard, not even with commands stronger than the Settings app
        val me = ctx.packageName
        for (cmd in listOf("pm uninstall --user 0 $me", "pm uninstall $me", "pm disable-user --user 0 $me", "pm clear $me"))
            android.util.Log.i("DGTest", "$cmd -> ${shell(cmd).trim()}")
        val info = ctx.packageManager.getApplicationInfo(me, 0)
        assertTrue("still installed and enabled", info.enabled)
        assertEquals("data still there", "s3cret", store.secret)
        assertTrue("force stop and clear data are off in Settings", me in dpm.getUserControlDisabledPackages(admin))
        assertTrue(um.hasUserRestriction(UserManager.DISALLOW_SAFE_BOOT))
        assertEquals("the location permission cannot be taken away", DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED,
            dpm.getPermissionGrantState(admin, me, Manifest.permission.ACCESS_BACKGROUND_LOCATION))

        // Wi-Fi and location: the user cannot switch them off, and if they are off the next sync turns them on
        for (r in listOf(UserManager.DISALLOW_CONFIG_LOCATION, UserManager.DISALLOW_AIRPLANE_MODE, UserManager.DISALLOW_CHANGE_WIFI_STATE)) assertTrue(r, um.hasUserRestriction(r))
        val gps = ctx.getSystemService(android.location.LocationManager::class.java)
        val wifi = ctx.getSystemService(android.net.wifi.WifiManager::class.java)
        dpm.setLocationEnabled(admin, false)
        shell("cmd wifi set-wifi-enabled disabled")
        Thread.sleep(3000)
        assertFalse(gps.isLocationEnabled)
        android.util.Log.i("DGTest", "Wi-Fi still on after a shell command tried to stop it: ${wifi.isWifiEnabled}")
        dpm.clearUserRestriction(admin, UserManager.DISALLOW_CHANGE_WIFI_STATE)
        @Suppress("DEPRECATION") wifi.setWifiEnabled(false)
        Thread.sleep(3000)
        assertFalse("test needs Wi-Fi off", wifi.isWifiEnabled)
        pm.apply()
        Thread.sleep(4000)
        assertTrue("location on again", gps.isLocationEnabled)
        assertTrue("Wi-Fi on again", wifi.isWifiEnabled)

        // A message sent while another app is open covers the screen
        shell("am start -n com.android.settings/.Settings")
        assertTrue(onScreen(settingsApp))
        val engine = SyncEngine(ctx)
        SyncEngine::class.java.getDeclaredMethod("execute", JSONObject::class.java).apply { isAccessible = true }
            .invoke(engine, JSONObject().put("id", "m1").put("type", "message").put("payload", JSONObject().put("text", "Report by 5 pm")))
        assertTrue("message must be on screen", onScreen(ctx.packageName))
        assertTrue(shell("dumpsys activity activities").lines().any { "ResumedActivity" in it && "MessageActivity" in it })
        assertEquals("Shown", Queue.get(ctx).results().second.getJSONObject(0).getString("message"))
        shot("message")
        shell("input keyevent BACK")
        assertTrue("back must not close it", onScreen(ctx.packageName))
        // The button sits at the bottom centre: 32 dp padding, 64 dp high, above the navigation bar
        val metrics = ctx.getSystemService(android.view.WindowManager::class.java).maximumWindowMetrics
        val nav = metrics.windowInsets.getInsetsIgnoringVisibility(android.view.WindowInsets.Type.navigationBars()).bottom
        val dp = ctx.resources.displayMetrics.density
        shell("input tap ${metrics.bounds.width() / 2} ${(metrics.bounds.height() - nav - 64 * dp).toInt()}")
        assertFalse("the button closes it", onScreen(ctx.packageName))
        assertEquals("Read", Queue.get(ctx).results().second.getJSONObject(0).getString("message"))
        assertTrue(SyncEngine.has(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION))

        // No contact with the server for longer than the failsafe: Wi-Fi settings open up, other rules stay
        store.lastSync = System.currentTimeMillis() - 25 * 3_600_000L
        pm.apply()
        assertFalse(um.hasUserRestriction(UserManager.DISALLOW_CONFIG_WIFI))
        assertTrue(um.hasUserRestriction(UserManager.DISALLOW_INSTALL_APPS))
        store.lastSync = System.currentTimeMillis()

        // Lost mode covers the tablet; Home and other apps cannot get past it
        val deviceId = store.deviceId
        store.deviceId = "test"
        store.recovery = JSONObject().put("salt", "cdb0288643a1454ba390b2d68aa59a99").put("hash", "b638e6546f5e789ce91ea1ade63780721965d599a571cfc89d76bdfe4808c965")
        store.deviceName = "Tab 01"
        store.assignedTo = "Ravi Verma"
        store.lastError = null
        shell("am start -n ${ctx.packageName}/.MainActivity")
        assertTrue(onScreen("${ctx.packageName}/.MainActivity"))
        shot("home")
        val lost = JSONObject().put("since", "s1").put("message", "Call us").put("phone", "6260000000")
        store.settings = JSONObject().put("lost", lost)
        val mode = LostMode(ctx)
        mode.refresh()
        assertTrue("lost screen", onScreen("${ctx.packageName}/.LostActivity"))
        shot("lost")
        shell("input keyevent HOME")
        assertTrue("home must not leave it", onScreen("${ctx.packageName}/.LostActivity"))
        shell("am start -n com.android.settings/.Settings")
        assertTrue("other apps must not open over it", onScreen("${ctx.packageName}/.LostActivity"))
        assertEquals("6260000000", mode.phone())
        store.settings = JSONObject().put("lost", JSONObject.NULL)
        assertFalse("ends when the admin switches it off", onScreen("${ctx.packageName}/.LostActivity"))

        // Leaving the area without internet: two clear fixes lock the tablet, coming back unlocks it
        fun fix(lat: Double, acc: Float) = android.location.Location("test").apply { latitude = lat; longitude = 77.41; accuracy = acc; time = System.currentTimeMillis() }
        val zone = JSONObject().put("name", "Office").put("lat", 23.25).put("lng", 77.41).put("radius", 300).put("lock", true)
        store.settings = JSONObject().put("zone", zone).put("contact_phone", "6260000000")
        mode.checkArea(fix(23.2535, 200f)); mode.checkArea(fix(23.2535, 200f))
        assertFalse("a weak signal is not an exit", store.outside)
        mode.checkArea(fix(23.27, 20f))
        assertFalse(store.outside)
        mode.checkArea(fix(23.27, 20f))
        assertTrue(store.outside)
        assertTrue("locked after leaving", onScreen("${ctx.packageName}/.LostActivity"))
        mode.checkArea(fix(23.2501, 20f))
        assertFalse(mode.active)
        assertFalse("unlocked after coming back", onScreen("${ctx.packageName}/.LostActivity"))
        repeat(2) { mode.checkArea(fix(23.27, 20f)) }
        assertTrue(mode.active)
        mode.dismiss() // what the recovery PIN does
        assertFalse(mode.active)
        assertFalse(onScreen("${ctx.packageName}/.LostActivity"))
        mode.checkArea(fix(23.25, 20f))
        store.settings = JSONObject()
        store.deviceId = deviceId

        // Allowlist: only the chosen app and the protected ones stay open
        store.policy = policy(2, "allowlist", listOf(victim), false)
        pm.apply()
        assertEquals("errors: ${store.policyErrors}", "applied", store.policyState)
        assertFalse(dpm.isPackageSuspended(admin, victim))
        assertFalse(dpm.isPackageSuspended(admin, settingsApp))
        assertTrue(store.suspended.isNotEmpty())
        assertFalse(um.hasUserRestriction(UserManager.DISALLOW_INSTALL_APPS))
        assertFalse(um.hasUserRestriction(UserManager.DISALLOW_CHANGE_WIFI_STATE))

        // Clear stays cleared until the admin saves a newer policy
        val blocked = store.suspended
        pm.clearRestrictions()
        pm.apply()
        assertEquals("released", store.policyState)
        blocked.forEach { assertFalse(it, dpm.isPackageSuspended(admin, it)) }
        assertFalse(dpm.isUninstallBlocked(admin, victim))
        open(victim)
        assertTrue("$victim should open again", onScreen(victim))
        store.policy = policy(3, "blocklist", listOf(victim), true)
        pm.apply()
        assertTrue(dpm.isPackageSuspended(admin, victim))

        // Recovery PIN hash produced by set_recovery_pin() in Postgres
        store.recovery = JSONObject().put("salt", "cdb0288643a1454ba390b2d68aa59a99")
            .put("hash", "b638e6546f5e789ce91ea1ade63780721965d599a571cfc89d76bdfe4808c965")
        assertFalse(pm.checkRecoveryPin("wrong-pin"))
        assertTrue(pm.checkRecoveryPin("rescue-2026"))

        pm.releaseOwner()
        assertFalse(pm.isOwner)
        assertFalse(um.hasUserRestriction(UserManager.DISALLOW_CONFIG_WIFI))
        assertFalse(um.hasUserRestriction(UserManager.DISALLOW_FACTORY_RESET))
        assertFalse(um.hasUserRestriction(UserManager.DISALLOW_CONFIG_LOCATION))
    }

    @Test
    fun livePace() {
        assertEquals("lost or outside", 10_000L, SyncEngine.paceFor(true, 3, false, Long.MAX_VALUE))
        assertEquals("moving", 10_000L, SyncEngine.paceFor(false, 60, false, 5_000))
        assertEquals("lying still", 60_000L, SyncEngine.paceFor(false, 60, false, 600_000))
        assertEquals("nearly empty", 300_000L, SyncEngine.paceFor(false, 15, false, 5_000))
        assertEquals("nearly empty, on the charger", 60_000L, SyncEngine.paceFor(false, 5, true, 600_000))
        val store = Store(ctx); val old = store.settings; val consent = store.consent
        try {
            store.consent = true; store.outside = false
            store.settings = JSONObject("{\"location_enabled\":true,\"work_hours_only\":false,\"lost\":null}"); assertFalse(SyncEngine(ctx).live())
            store.settings = JSONObject("{\"location_enabled\":true,\"work_hours_only\":false,\"lost\":null,\"steady\":true}"); assertTrue("always on", SyncEngine(ctx).live())
        } finally { store.settings = old; store.consent = consent }
    }

    @Test
    fun offlineQueue() {
        val q = Queue.get(ctx)
        q.wipe()
        repeat(3) { q.addLocation(JSONObject().put("lat", it)) }
        val (last, rows) = q.locations(2)
        assertEquals(2, rows.length())
        q.removeLocations(last)
        assertEquals(1, q.pendingCount())
        q.addResult("a", true, "ok")
        assertTrue(q.handled("a"))
        q.markSent(q.results().first)
        assertEquals(0, q.results().second.length())
        q.resend("a")
        assertEquals(1, q.results().second.length())
        q.addEvent("boot")
        q.addEvent("app_added", "Game")
        val (lastEvent, events) = q.events()
        assertEquals("Game", events.getJSONObject(1).getString("d"))
        q.removeEvents(lastEvent)
        assertEquals(0, q.events().second.length())
        q.wipe()
    }
}
