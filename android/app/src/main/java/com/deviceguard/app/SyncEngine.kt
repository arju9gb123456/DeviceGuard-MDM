package com.deviceguard.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.os.BatteryManager
import android.os.Build
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.StatFs
import androidx.core.app.NotificationCompat
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.tasks.CancellationTokenSource
import com.google.android.gms.tasks.Tasks
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit

/** One sync = collect location if due, send everything waiting, receive policy and commands, act on them. */
class SyncEngine(private val ctx: Context) {
    private val store = Store(ctx)
    private val queue = Queue.get(ctx)
    private val policy = PolicyManager(ctx)

    /** Returns null on success, otherwise an error code. Call from a background thread. */
    fun run(forceLocation: Boolean = false): String? = synchronized(LOCK) {
        if (!store.enrolled) return@synchronized "not_enrolled"
        if (store.revoked) return@synchronized "device_revoked"
        try {
            val fresh = latest?.takeIf { live() && System.currentTimeMillis() - it.time < maxOf(30_000, pace() * 3 / 2) }
            if (fresh != null) record(fresh)
            else if (locationDue(forceLocation) || live() && System.currentTimeMillis() - store.lastLocation > maxOf(60_000, pace() - 5_000)) runCatching { captureLocation() }
            // A second pass reports command results and a changed policy straight away.
            var again = exchange()
            var passes = 0
            while (again && passes++ < 5) again = exchange()
            store.lastError = null
            null
        } catch (e: Exception) {
            val code = (e as? ApiError)?.code ?: "offline"
            store.lastError = code
            if (code == "device_revoked") { store.revoked = true; queue.wipe() }
            runCatching { policy.apply() } // keeps the Wi-Fi failsafe working with no network
            code
        }
    }

    private fun exchange(): Boolean {
        val id = store.deviceId ?: throw ApiError("not_enrolled")
        val secret = store.secret ?: throw ApiError("invalid_credentials")
        val (lastLoc, locs) = queue.locations()
        val (resIds, results) = queue.results()
        val (lastEv, events) = queue.events()
        val sendApps = System.currentTimeMillis() - store.lastApps > 12 * 3_600_000L
        val before = Triple(store.policyApplied, store.policyState, store.policyErrors)
        val args = JSONObject().put("p_device", id).put("p_secret", secret).put("p_status", status().put("events", events))
            .put("p_locations", locs).put("p_results", results)
        if (sendApps) args.put("p_apps", JSONArray(policy.launchable().map { JSONObject().put("p", it.first).put("n", it.second) }))
        val r = JSONObject(Api.rpc("device_sync", args))

        if (locs.length() > 0) queue.removeLocations(lastLoc)
        if (events.length() > 0) queue.removeEvents(lastEv)
        queue.markSent(resIds)
        if (sendApps) store.lastApps = System.currentTimeMillis()
        store.lastSync = System.currentTimeMillis()
        if (!r.optBoolean("same")) { // "same": nothing changed since the last full answer
            store.policy = r.optJSONObject("policy")
            store.settings = r.getJSONObject("settings")
            store.recovery = r.optJSONObject("recovery")
            store.deviceName = r.text("device_name")
            store.assignedTo = r.text("assigned_to")
            store.signedIn = r.text("signed_in")
            store.have = r.text("have"); store.haveAt = System.currentTimeMillis()
        }
        LostMode(ctx).refresh()
        policy.apply()

        var acted = false
        val cmds = r.getJSONArray("commands")
        for (i in 0 until cmds.length()) {
            val c = cmds.getJSONObject(i)
            acted = true
            if (queue.handled(c.getString("id"))) queue.resend(c.getString("id")) else execute(c)
        }
        if (r.optBoolean("rotate")) {
            store.secret = JSONArray("[${Api.rpc("device_rotate_secret", JSONObject().put("p_device", id).put("p_secret", secret))}]").getString(0)
        }
        return acted || queue.pendingCount() > 0 || before != Triple(store.policyApplied, store.policyState, store.policyErrors)
    }

    private fun execute(c: JSONObject) {
        val id = c.getString("id")
        val type = c.getString("type")
        try {
            when (type) {
                "sync" -> { store.lastApps = 0; captureIfAllowed() }
                "lock" -> { requireOwner(); policy.lock() }
                "ring" -> ring()
                "message" -> {
                    message(id, c.getJSONObject("payload").getString("text"))
                    queue.addResult(id, true, "Shown") // becomes "Read" when the employee confirms it
                    return
                }
                "update" -> {
                    if (store.updateCommand == id && System.currentTimeMillis() - store.updateStarted < 600_000) return // still installing
                    requireOwner()
                    val nothing = Updater(ctx).update(id) ?: return // reported after the restart
                    queue.addResult(id, true, nothing)
                    return
                }
                "clear_restrictions" -> { requireOwner(); policy.clearRestrictions() }
                "reboot" -> {
                    requireOwner()
                    queue.addResult(id, true, "Restarting") // saved first: the restart ends this process
                    Handler(Looper.getMainLooper()).postDelayed({ runCatching { policy.reboot() } }, 15_000)
                    return
                }
                "release" -> { requireOwner(); policy.releaseOwner() }
                else -> error("Unknown command")
            }
            queue.addResult(id, true, "Done")
        } catch (e: Exception) {
            queue.addResult(id, false, (e.message ?: e.javaClass.simpleName).take(300))
        }
    }

    private fun requireOwner() { if (!policy.isOwner) error("DeviceGuard is not Device Owner on this tablet") }

    // ---- Location ----
    /** Live tracking: always on or on demand, in lost mode, or while outside the area. Work hours still apply unless the tablet is lost. */
    fun live(): Boolean = (store.settings.optBoolean("live") || store.settings.optBoolean("steady") || urgent()) && allowedNow()

    private fun urgent() = store.outside || store.settings.optBoolean("urgent") || !store.settings.isNull("lost")

    /** How often live tracking reports: 10 seconds when it matters or the tablet moves, a minute when it lies still, 5 minutes when the battery is nearly empty. */
    fun pace(): Long {
        val b = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val level = (b?.getIntExtra(BatteryManager.EXTRA_LEVEL, 100) ?: 100) * 100 / (b?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100).coerceAtLeast(1)
        return paceFor(urgent(), level, (b?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0, System.currentTimeMillis() - movedAt)
    }

    private fun allowedNow(): Boolean {
        val s = store.settings
        if (store.consent && !s.isNull("lost")) return true
        // A tablet that locked itself outside must notice when it is back, also after work hours (the server does not store these)
        if (store.consent && store.outside && s.optJSONObject("zone")?.optBoolean("lock") == true) return true
        if (!store.consent || !s.optBoolean("location_enabled", false)) return false
        if (!s.optBoolean("work_hours_only", true)) return true
        val now = ZonedDateTime.now(runCatching { ZoneId.of(s.optString("timezone")) }.getOrDefault(ZoneId.of("Asia/Kolkata")))
        val days = s.optJSONArray("work_days") ?: return false
        if ((0 until days.length()).none { days.getInt(it) == now.dayOfWeek.value }) return false
        val t = now.toLocalTime()
        return !t.isBefore(LocalTime.parse(s.getString("work_start"))) && !t.isAfter(LocalTime.parse(s.getString("work_end")))
    }

    private fun locationDue(force: Boolean): Boolean {
        val every = store.settings.optInt("report_minutes", 15) * 60_000L
        return allowedNow() && (force || System.currentTimeMillis() - store.lastLocation >= every - 30_000)
    }

    private fun captureIfAllowed() { if (allowedNow()) captureLocation() }

    @SuppressLint("MissingPermission")
    private fun captureLocation() {
        if (!has(ctx, Manifest.permission.ACCESS_FINE_LOCATION) && !has(ctx, Manifest.permission.ACCESS_COARSE_LOCATION)) return
        val cancel = CancellationTokenSource()
        val task = LocationServices.getFusedLocationProviderClient(ctx).getCurrentLocation(Priority.PRIORITY_HIGH_ACCURACY, cancel.token)
        val l = try { Tasks.await(task, 40, TimeUnit.SECONDS) } catch (e: Exception) { cancel.cancel(); null } ?: return
        record(l)
    }

    private fun record(l: Location) {
        LostMode(ctx).checkArea(l)
        store.lastLocation = System.currentTimeMillis()
        current = l
        // Movement counts only when it is more than the two readings could be wrong
        val from = anchor
        val moved = from == null || l.distanceTo(from) > maxOf(25f, l.accuracy + from.accuracy)
        if (moved) { if (from != null) movedAt = System.currentTimeMillis(); anchor = l }
        // The history keeps every move, and one point in 10 minutes while the tablet lies still. The panel still gets each reading as "here".
        val last = lastQueued
        if (last != null && live() && !moved && l.time - last.time < 600_000) return
        lastQueued = l
        queue.addLocation(
            JSONObject().put("lat", l.latitude).put("lng", l.longitude).put("accuracy", l.accuracy.toDouble())
                .put("recorded_at", Instant.ofEpochMilli(l.time).toString())
        )
    }

    // ---- Status ----
    private fun status(): JSONObject {
        val b = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val scale = b?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
        val level = (b?.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) ?: 0) * 100 / scale.coerceAtLeast(1)
        val o = JSONObject()
            .put("battery", level).put("charging", (b?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0)
            .put("network", network())
            .put("free_storage_mb", StatFs(Environment.getDataDirectory().path).availableBytes / 1_048_576)
            .put("app_version", BuildConfig.VERSION_NAME).put("is_device_owner", policy.isOwner)
            .put("location_permission", has(ctx, Manifest.permission.ACCESS_FINE_LOCATION) && has(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION))
            .put("location_enabled", ctx.getSystemService(LocationManager::class.java).isLocationEnabled)
            .put("policy_state", if (policy.isOwner) store.policyState else "not_device_owner")
            .put("policy_errors", JSONArray(store.policyErrors))
            .put("have", store.have?.takeIf { System.currentTimeMillis() - store.haveAt < 3_600_000 }) // everything once an hour, to be safe
            .put("wifi_mac", policy.wifiMac()).put("wifi_mac_used", usedMac())
        current?.takeIf { live() && System.currentTimeMillis() - it.time < 600_000 }?.let {
            o.put("here", JSONObject().put("lat", it.latitude).put("lng", it.longitude).put("accuracy", it.accuracy.toDouble()).put("at", Instant.ofEpochMilli(it.time).toString()))
        }
        store.policyApplied?.split(":")?.takeIf { it.size == 2 && policy.isOwner }?.let { o.put("policy_id", it[0]).put("policy_version", it[1].toInt()) }
        return o
    }

    /** The address the current Wi-Fi network sees. Android often uses a made-up one for each network. */
    @Suppress("DEPRECATION")
    private fun usedMac(): String? = runCatching { ctx.getSystemService(android.net.wifi.WifiManager::class.java).connectionInfo?.macAddress }.getOrNull()?.takeIf { it != "02:00:00:00:00:00" && network() == "wifi" }

    private fun network(): String {
        val cm = ctx.getSystemService(ConnectivityManager::class.java)
        val n = cm.getNetworkCapabilities(cm.activeNetwork) ?: return "offline"
        return when {
            n.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            n.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile"
            else -> "other"
        }
    }

    // ---- Find and notify ----
    fun ring(ms: Long = 30_000) {
        val audio = ctx.getSystemService(AudioManager::class.java)
        runCatching { audio.setStreamVolume(AudioManager.STREAM_ALARM, audio.getStreamMaxVolume(AudioManager.STREAM_ALARM), 0) }
        val player = MediaPlayer().apply {
            setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build())
            setDataSource(ctx, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
            isLooping = true; prepare(); start()
        }
        Handler(Looper.getMainLooper()).postDelayed({ runCatching { player.stop() }; player.release() }, ms)
    }

    private fun message(id: String, text: String) {
        val nm = ctx.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel("admin", "Messages from admin", NotificationManager.IMPORTANCE_HIGH))
        store.unread = store.unread.put(JSONObject().put("id", id).put("text", text))
        val open = PendingIntent.getActivity(ctx, 1, MessageActivity.intent(ctx), PendingIntent.FLAG_IMMUTABLE)
        // A Device Owner may open a screen from the background; without it the notification is the fallback
        val full = policy.isOwner && runCatching { ctx.startActivity(MessageActivity.intent(ctx)) }.isSuccess
        if (!full && !nm.areNotificationsEnabled()) error("Notifications are turned off on this tablet")
        runCatching { ring(5_000) }
        nm.notify(id.hashCode(), NotificationCompat.Builder(ctx, "admin").setSmallIcon(R.drawable.ic_stat)
            .setContentTitle("Message from admin").setContentText(text).setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH).setContentIntent(open).setFullScreenIntent(open, true).setAutoCancel(true).build())
    }

    companion object {
        private val LOCK = Any()
        @Volatile var latest: Location? = null
        @Volatile private var lastQueued: Location? = null
        @Volatile private var current: Location? = null
        @Volatile private var anchor: Location? = null
        @Volatile private var movedAt = 0L

        fun paceFor(urgent: Boolean, battery: Int, charging: Boolean, sinceMoved: Long): Long = when {
            urgent -> 10_000L
            battery <= 15 && !charging -> 300_000L
            sinceMoved < 180_000L -> 10_000L
            else -> 60_000L
        }

        fun has(ctx: Context, perm: String) = ctx.checkSelfPermission(perm) == PackageManager.PERMISSION_GRANTED

        fun enroll(ctx: Context, code: String) {
            val info = JSONObject().put("manufacturer", Build.MANUFACTURER).put("model", Build.MODEL).put("android_version", Build.VERSION.RELEASE)
            val r = JSONObject(Api.rpc("enroll_device", JSONObject().put("p_code", code).put("p_info", info)))
            synchronized(LOCK) {
                val s = Store(ctx)
                Queue.get(ctx).wipe()
                s.outside = false; s.lostDismissed = null
                s.secret = r.getString("secret"); s.deviceId = r.getString("device_id")
                s.consent = true; s.revoked = false; s.lastError = null; s.lastApps = 0; s.lastSync = System.currentTimeMillis()
                s.updateChecked = System.currentTimeMillis() - 6 * 3_600_000L + 120_000 // first look for a new version two minutes from now
            }
        }

        fun login(ctx: Context, code: String, pin: String): String? {
            val s = Store(ctx)
            val r = JSONObject(Api.rpc("device_employee_login", auth(s).put("p_code", code).put("p_pin", pin)))
            if (!r.getBoolean("ok")) return r.getString("error")
            s.signedIn = r.getString("name")
            return null
        }

        fun logout(ctx: Context) { val s = Store(ctx); Api.rpc("device_employee_logout", auth(s)); s.signedIn = null }

        private fun auth(s: Store) = JSONObject().put("p_device", s.deviceId).put("p_secret", s.secret)
    }
}

private fun JSONObject.text(k: String): String? = if (isNull(k)) null else optString(k)
