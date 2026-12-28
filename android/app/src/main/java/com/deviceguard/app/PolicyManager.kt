package com.deviceguard.app

import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Bundle
import android.os.UserManager
import android.provider.Settings
import android.provider.Telephony
import android.telecom.TelecomManager
import android.view.inputmethod.InputMethodManager
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest

/** Everything that uses Device Owner powers lives here. */
class PolicyManager(private val ctx: Context) {
    private val store = Store(ctx)
    private val dpm = ctx.getSystemService(DevicePolicyManager::class.java)
    private val admin = ComponentName(ctx, AdminReceiver::class.java)
    val isOwner: Boolean get() = dpm.isDeviceOwnerApp(ctx.packageName)
    /** The tablet's own Wi-Fi address. Only a Device Owner may read it. */
    fun wifiMac(): String? = if (isOwner) runCatching { dpm.getWifiMacAddress(admin) }.getOrNull() else null

    private val managedRestrictions = listOf(
        UserManager.DISALLOW_CONFIG_WIFI, UserManager.DISALLOW_INSTALL_APPS,
        UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES, UserManager.DISALLOW_FACTORY_RESET,
        UserManager.DISALLOW_SAFE_BOOT, UserManager.DISALLOW_USB_FILE_TRANSFER, UserManager.DISALLOW_CONFIG_DATE_TIME, UserManager.DISALLOW_ADD_USER,
        UserManager.DISALLOW_AIRPLANE_MODE, UserManager.DISALLOW_CONFIG_LOCATION,
    ) + if (Build.VERSION.SDK_INT >= 33) listOf(UserManager.DISALLOW_CHANGE_WIFI_STATE) else emptyList()
    private val managedBrowsers = listOf("com.android.chrome", "com.microsoft.emmx")

    /** Applies the saved policy. Each rule is independent: one failure does not stop the others. */
    @Synchronized
    fun apply() {
        val p = store.policy ?: return
        val tag = tagOf(p)
        if (!isOwner) { store.policyState = "not_device_owner"; store.policyErrors = emptyList(); return }
        if (store.pausedPolicy == tag) { store.policyState = "released"; return }
        store.pausedPolicy = null

        val errors = mutableListOf<String>()
        fun rule(name: String, block: () -> Unit) {
            try { block() } catch (e: Exception) { errors.add("$name: ${e.message ?: e.javaClass.simpleName}".take(200)) }
        }

        // Failsafe: a tablet that lost its network must be able to join another Wi-Fi.
        val failsafe = store.settings.optInt("wifi_failsafe_hours", 24) * 3_600_000L
        val stranded = System.currentTimeMillis() - store.lastSync > failsafe
        rule("Wi-Fi lock") { restrict(UserManager.DISALLOW_CONFIG_WIFI, p.optBoolean("lock_wifi") && !stranded) }
        rule("Keep Wi-Fi on") {
            val keep = p.optBoolean("keep_wifi_on")
            if (keep) turnWifiOn()
            restrict(UserManager.DISALLOW_AIRPLANE_MODE, keep)
            if (Build.VERSION.SDK_INT >= 33) restrict(UserManager.DISALLOW_CHANGE_WIFI_STATE, keep)
        }
        rule("App installs") { restrict(UserManager.DISALLOW_INSTALL_APPS, p.optBoolean("block_installs")) }
        rule("Unknown sources") { restrict(UserManager.DISALLOW_INSTALL_UNKNOWN_SOURCES, p.optBoolean("block_unknown_sources")) }
        rule("Factory reset") {
            restrict(UserManager.DISALLOW_FACTORY_RESET, p.optBoolean("block_factory_reset"))
            // Safe mode starts the tablet without DeviceGuard running, so it is always off under device control
            val blocking = p.optString("app_mode") == "allowlist" || p.optJSONArray("packages").toList().isNotEmpty()
            restrict(UserManager.DISALLOW_SAFE_BOOT, true)
            restrict(UserManager.DISALLOW_ADD_USER, blocking)
        }
        rule("USB transfer") { restrict(UserManager.DISALLOW_USB_FILE_TRANSFER, p.optBoolean("block_usb_transfer")) }
        rule("Date and time") { restrict(UserManager.DISALLOW_CONFIG_DATE_TIME, p.optBoolean("block_date_time")) }
        rule("Screen lock") {
            dpm.requiredPasswordComplexity = when (p.optString("password_complexity")) {
                "low" -> DevicePolicyManager.PASSWORD_COMPLEXITY_LOW
                "medium" -> DevicePolicyManager.PASSWORD_COMPLEXITY_MEDIUM
                "high" -> DevicePolicyManager.PASSWORD_COMPLEXITY_HIGH
                else -> DevicePolicyManager.PASSWORD_COMPLEXITY_NONE
            }
            if (!dpm.isActivePasswordSufficient) error("the user still has to set a stronger screen lock")
        }
        rule("Auto lock") { dpm.setMaximumTimeToLock(admin, p.optInt("max_lock_seconds") * 1000L) }
        rule("Protect DeviceGuard") {
            dpm.setUninstallBlocked(admin, ctx.packageName, true)
            dpm.setUserControlDisabledPackages(admin, listOf(ctx.packageName))
            if (Build.VERSION.SDK_INT >= 33) dpm.setPermissionGrantState(admin, ctx.packageName, android.Manifest.permission.POST_NOTIFICATIONS, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED)
        }
        if (store.consent) {
            rule("Location permission") { grantPermissions() }
            rule("Location on") {
                val keep = p.optBoolean("force_location") && store.settings.optBoolean("location_enabled", true)
                if (keep) dpm.setLocationEnabled(admin, true)
                restrict(UserManager.DISALLOW_CONFIG_LOCATION, keep)
            }
        }
        rule("Power off lock") { PowerLock(ctx).apply(p.optBoolean("block_power_off")) }
        rule("Websites") { blockSites(p.optJSONArray("blocked_sites").toList()) }
        rule("App blocking") { applyApps(p, errors) }

        store.policyErrors = errors
        store.policyState = if (errors.isEmpty()) "applied" else "failed"
        store.policyApplied = tag
    }

    private fun applyApps(p: JSONObject, errors: MutableList<String>) {
        val listed = p.optJSONArray("packages").toList().toSet()
        val safe = protectedPackages()
        val installed = launchable().map { it.first }.toSet() + listed.filter(::isInstalled)
        val target = (if (p.optString("app_mode") == "allowlist") installed - listed else installed.intersect(listed)) - safe
        val release = store.suspended.filter { it !in target && isInstalled(it) }
        if (release.isNotEmpty()) dpm.setPackagesSuspended(admin, release.toTypedArray(), false)
        release.forEach { dpm.setUninstallBlocked(admin, it, false) }
        // Save before suspending, so a crash midway can never leave an app blocked without a record.
        store.suspended = (target + release).toList()
        val failed = if (target.isEmpty()) emptyList() else dpm.setPackagesSuspended(admin, target.toTypedArray(), true).toList()
        store.suspended = (target - failed.toSet()).toList()
        // Removing and reinstalling a blocked app must not bring it back unblocked
        store.suspended.forEach { dpm.setUninstallBlocked(admin, it, true) }
        if (failed.isNotEmpty()) errors.add("Android refused to block: ${failed.joinToString()}")
    }

    /** Chrome and Edge read this list themselves; other browsers have to be blocked as apps. */
    private fun blockSites(sites: List<String>) = managedBrowsers.forEach { b ->
        dpm.setApplicationRestrictions(admin, b, if (sites.isEmpty()) Bundle.EMPTY else Bundle().apply { putString("URLBlocklist", JSONArray(sites).toString()) })
    }

    /** Never blocked, whatever the policy says: without these the tablet could become unusable. */
    private fun protectedPackages(): Set<String> {
        val out = mutableSetOf(ctx.packageName, "android", "com.android.systemui", "com.android.vending", "com.google.android.gms")
        fun handler(i: Intent) = ctx.packageManager.resolveActivity(i, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName
        handler(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME))?.let(out::add)
        handler(Intent(Settings.ACTION_SETTINGS))?.let(out::add)
        ctx.getSystemService(TelecomManager::class.java)?.defaultDialerPackage?.let(out::add)
        Telephony.Sms.getDefaultSmsPackage(ctx)?.let(out::add)
        ctx.getSystemService(InputMethodManager::class.java)?.enabledInputMethodList?.forEach { out.add(it.packageName) }
        return out
    }

    fun launchable(): List<Pair<String, String>> {
        val pm = ctx.packageManager
        return pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
            .map { it.activityInfo.packageName to it.loadLabel(pm).toString() }
            .distinctBy { it.first }.filter { it.first != ctx.packageName }.sortedBy { it.second.lowercase() }
    }

    fun appLabel(pkg: String): String =
        runCatching { ctx.packageManager.let { it.getApplicationLabel(it.getApplicationInfo(pkg, 0)).toString() } }.getOrDefault(pkg)

    private fun isInstalled(pkg: String) = runCatching { ctx.packageManager.getPackageInfo(pkg, 0) }.isSuccess

    @Suppress("DEPRECATION") // still allowed for a Device Owner
    private fun turnWifiOn() {
        val wifi = ctx.getSystemService(WifiManager::class.java)
        if (!wifi.isWifiEnabled && !wifi.setWifiEnabled(true)) error("Android did not turn Wi-Fi on")
    }

    private fun restrict(key: String, on: Boolean) =
        if (on) dpm.addUserRestriction(admin, key) else dpm.clearUserRestriction(admin, key)

    /** Only called after the location disclosure was accepted on the tablet. */
    private fun grantPermissions() {
        if (!dpm.canAdminGrantSensorsPermissions()) return
        for (perm in listOf(
            android.Manifest.permission.ACCESS_COARSE_LOCATION, android.Manifest.permission.ACCESS_FINE_LOCATION,
            android.Manifest.permission.ACCESS_BACKGROUND_LOCATION
        )) dpm.setPermissionGrantState(admin, ctx.packageName, perm, DevicePolicyManager.PERMISSION_GRANT_STATE_GRANTED)
    }

    /** "Block new app installs" also stops DeviceGuard itself; the next policy pass switches it on again. */
    fun allowOwnUpdate() { if (isOwner) dpm.clearUserRestriction(admin, UserManager.DISALLOW_INSTALL_APPS) else error("DeviceGuard is not Device Owner on this tablet") }

    /** Lost mode may pin its own screen: no home, no recent apps, no notifications. */
    fun allowPinning() { if (isOwner) { dpm.setLockTaskPackages(admin, arrayOf(ctx.packageName)); dpm.setLockTaskFeatures(admin, DevicePolicyManager.LOCK_TASK_FEATURE_NONE) } }

    fun lock() = dpm.lockNow()
    fun reboot() = dpm.reboot(admin)

    /** Turns every rule off but stays Device Owner. Rules return when the admin saves the policy again. */
    @Synchronized
    fun clearRestrictions() {
        if (!isOwner) return
        val failed = mutableListOf<String>()
        fun step(name: String, block: () -> Unit) { runCatching(block).onFailure { failed.add(name) } }
        val blocked = store.suspended.filter(::isInstalled)
        step("apps") {
            val left = if (blocked.isEmpty()) emptyList() else dpm.setPackagesSuspended(admin, blocked.toTypedArray(), false).toList()
            store.suspended = left
            blocked.forEach { dpm.setUninstallBlocked(admin, it, false) }
            if (left.isNotEmpty()) error("still blocked")
        }
        managedRestrictions.forEach { r -> step(r) { dpm.clearUserRestriction(admin, r) } }
        step("power off lock") { if (!LostMode(ctx).active) PowerLock(ctx).off() }
        step("screen lock") { dpm.requiredPasswordComplexity = DevicePolicyManager.PASSWORD_COMPLEXITY_NONE }
        step("websites") { blockSites(emptyList()) }
        step("auto lock") { dpm.setMaximumTimeToLock(admin, 0) }
        step("app control") { dpm.setUserControlDisabledPackages(admin, emptyList()) }
        step("uninstall") { dpm.setUninstallBlocked(admin, ctx.packageName, false) }
        if (failed.isNotEmpty()) error("Could not clear: ${failed.joinToString()}")
        store.pausedPolicy = store.policy?.let(::tagOf)
        LostMode(ctx).dismiss()
        store.policyState = "released"
        store.policyErrors = emptyList()
    }

    /** Gives up Device Owner completely, without a factory reset. */
    @Suppress("DEPRECATION")
    fun releaseOwner() {
        if (!isOwner) return
        clearRestrictions() // throws if something is still locked, so we never leave locks with no owner
        dpm.clearDeviceOwnerApp(ctx.packageName)
        store.pausedPolicy = null // if device control is set up again, the rules come back by themselves
    }

    /** Works offline: the admin's recovery PIN is checked against a salted hash saved at the last sync. */
    fun checkRecoveryPin(pin: String): Boolean {
        val r = store.recovery ?: return !store.enrolled // before enrollment nothing needs protecting
        var h = r.getString("salt") + pin
        val md = MessageDigest.getInstance("SHA-256")
        repeat(10_000) { h = md.digest(h.toByteArray()).joinToString("") { b -> "%02x".format(b) } }
        return MessageDigest.isEqual(h.toByteArray(), r.getString("hash").toByteArray())
    }

    private fun tagOf(p: JSONObject) = "${p.optString("id")}:${p.optInt("version")}"
}

fun JSONArray?.toList(): List<String> = if (this == null) emptyList() else List(length()) { getString(it) }
