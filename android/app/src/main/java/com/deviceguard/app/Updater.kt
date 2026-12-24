package com.deviceguard.app

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageInstaller
import android.os.BatteryManager
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Installs the app version published with the admin panel. A Device Owner can do this without asking the user. */
class Updater(private val ctx: Context) {
    private val store = Store(ctx)

    /** Looks for a new version every 6 hours and installs it, when the admin allows it in Settings. */
    fun automatic() {
        val now = System.currentTimeMillis()
        if (!store.settings.optBoolean("auto_update", false) || !PolicyManager(ctx).isOwner || LostMode(ctx).active) return
        if (now - store.updateChecked < 6 * 3_600_000L || store.updateCommand != null) return
        val b = ctx.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        val charging = (b?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
        if (!charging && (b?.getIntExtra(BatteryManager.EXTRA_LEVEL, 100) ?: 100) < 5) return
        store.updateChecked = now // also after a failure: the next try is in 6 hours
        update(null)
    }

    /** Returns a message when there is nothing to do, or null when the install has started. No command: the tablet decided itself. */
    fun update(command: String?): String? {
        val v = JSONObject(open("version.json").use { it.inputStream.bufferedReader().readText() })
        if (v.getInt("code") <= BuildConfig.VERSION_CODE) return "Already on the newest version"
        val file = File(ctx.cacheDir, "update.apk")
        val sha = MessageDigest.getInstance("SHA-256")
        open("deviceguard.apk").use { c ->
            file.outputStream().use { out ->
                val buf = ByteArray(65_536)
                while (true) { val n = c.inputStream.read(buf); if (n < 0) break; sha.update(buf, 0, n); out.write(buf, 0, n) }
            }
        }
        val got = sha.digest().joinToString("") { "%02x".format(it) }
        if (got != v.getString("sha256")) error("The download was damaged. Try again.")
        store.updateCommand = command
        store.updateStarted = System.currentTimeMillis()
        install(file)
        return null
    }

    /** Android itself refuses a file that is not signed with the same key as this app. */
    fun install(file: File) {
        PolicyManager(ctx).allowOwnUpdate()
        val installer = ctx.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(ctx.packageName)
            setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { s ->
            s.openWrite("app", 0, file.length()).use { out -> file.inputStream().use { it.copyTo(out) }; s.fsync(out) }
            val done = PendingIntent.getBroadcast(ctx, id, Intent(ctx, UpdateReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE)
            s.commit(done.intentSender)
        }
    }

    private class Connection(val c: HttpURLConnection) : java.io.Closeable { val inputStream get() = c.inputStream; override fun close() = c.disconnect() }
    private fun open(name: String): Connection {
        val c = URL("${BuildConfig.UPDATE_URL}$name?t=${System.currentTimeMillis()}").openConnection() as HttpURLConnection
        c.connectTimeout = 15_000; c.readTimeout = 60_000
        if (c.responseCode != 200) { c.disconnect(); error("Could not download the update (${c.responseCode})") }
        return Connection(c)
    }
}

/** Hears about a failed install. After a successful one Android restarts the app, and BootReceiver reports it. */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        if (status == PackageInstaller.STATUS_SUCCESS) return
        val store = Store(context)
        val why = if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) "Android asked for approval on the tablet, so device control is off"
            else intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE) ?: "Android refused the update ($status)"
        store.updateCommand?.let { Queue.get(context).addResult(it, false, why.take(300)) }
        store.updateCommand = null
        Agent.start(context) // the next sync puts the app-install rule back
    }
}
