package com.deviceguard.app

import android.Manifest
import android.app.Activity
import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.annotation.SuppressLint
import android.os.Looper
import android.os.Bundle
import android.os.IBinder
import android.os.PowerManager
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import java.util.concurrent.TimeUnit

class AdminReceiver : DeviceAdminReceiver() {
    override fun onProfileProvisioningComplete(context: Context, intent: Intent) {
        context.startActivity(Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}

/** Android 12+ asks these two questions when a new tablet is enrolled by QR. */
class ProvisioningActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val out = Intent()
        if (intent.action == DevicePolicyManager.ACTION_GET_PROVISIONING_MODE)
            out.putExtra(DevicePolicyManager.EXTRA_PROVISIONING_MODE, DevicePolicyManager.PROVISIONING_MODE_FULLY_MANAGED_DEVICE)
        setResult(RESULT_OK, out)
        finish()
    }
}

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            if (Store(context).enrolled) {
                if (intent.action == Intent.ACTION_BOOT_COMPLETED) Queue.get(context).addEvent("boot")
                else {
                    Queue.get(context).addEvent("app_updated", BuildConfig.VERSION_NAME)
                    val store = Store(context)
                    store.updateCommand?.let { Queue.get(context).addResult(it, true, "Now on ${BuildConfig.VERSION_NAME}") }
                    store.updateCommand = null; store.have = null
                }
            }
            LostMode(context).refresh()
            Agent.start(context)
        }
    }
}

object Agent {
    /** Safe to call any time. WorkManager is the backup if Android stops the service. */
    fun start(ctx: Context) {
        val s = Store(ctx)
        if (!s.enrolled || s.revoked) return
        WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(
            "sync", ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).setConstraints(Constraints.NONE).build()
        )
        // Android 14+ refuses a location service without the permission
        if (SyncEngine.has(ctx, Manifest.permission.ACCESS_FINE_LOCATION))
            runCatching { ctx.startForegroundService(Intent(ctx, AgentService::class.java)) }
    }

    /**
     * Android stops timers while the tablet sleeps. This alarm still rings, so a sleeping tablet keeps reporting.
     * Every sync moves it forward, so it only fires after a full interval of silence.
     */
    fun scheduleWake(ctx: Context) {
        val alarms = ctx.getSystemService(AlarmManager::class.java)
        val at = SystemClock.elapsedRealtime() + Store(ctx).settings.optInt("report_minutes", 15).coerceAtLeast(1) * 60_000L
        // Exact alarms are allowed without a permission once battery optimisation is off for the app
        try { alarms.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, wakeIntent(ctx)) }
        catch (e: SecurityException) { alarms.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, wakeIntent(ctx)) }
    }

    private fun wakeIntent(ctx: Context) = PendingIntent.getBroadcast(ctx, 2, Intent(ctx, WakeReceiver::class.java), PendingIntent.FLAG_IMMUTABLE)

    private var lock: PowerManager.WakeLock? = null
    /** Keeps the processor on for one sync. The time limit covers a slow location fix and a slow network. */
    @Synchronized
    fun hold(ctx: Context) {
        val l = lock ?: ctx.applicationContext.getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "deviceguard:sync").apply { setReferenceCounted(false) }.also { lock = it }
        l.acquire(90_000L)
    }
    @Synchronized
    fun letGo() { lock?.let { if (it.isHeld) it.release() } }

    @Volatile var lastWake = 0L

    fun stop(ctx: Context) {
        ctx.getSystemService(AlarmManager::class.java).cancel(wakeIntent(ctx))
        WorkManager.getInstance(ctx).cancelUniqueWork("sync")
        ctx.stopService(Intent(ctx, AgentService::class.java))
    }
}

class WakeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val s = Store(context)
        if (!s.enrolled || s.revoked) return
        Agent.lastWake = System.currentTimeMillis()
        Agent.hold(context) // released by the service after its sync
        Agent.scheduleWake(context)
        Agent.start(context)
    }
}

class SyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val error = SyncEngine(applicationContext).run()
        if (error == "device_revoked") Agent.stop(applicationContext) else Agent.start(applicationContext)
        Result.success() // the periodic schedule itself is the retry
    }
}

/** Visible service: the permanent notification tells the employee that management is active. */
class AgentService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var running = false
    private val wake = Channel<Unit>(Channel.CONFLATED)
    private val queue by lazy { Queue.get(this) }
    private val events = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val pkg = intent.data?.schemeSpecificPart.orEmpty()
            val update = intent.getBooleanExtra(Intent.EXTRA_REPLACING, false)
            when (intent.action) {
                Intent.ACTION_PACKAGE_ADDED -> scope.launch {
                    val policy = PolicyManager(this@AgentService)
                    runCatching { policy.apply() } // a blocked app that was just installed
                    if (!update) queue.addEvent("app_added", policy.appLabel(pkg))
                    Store(this@AgentService).lastApps = 0
                    wake.trySend(Unit)
                }
                Intent.ACTION_PACKAGE_REMOVED -> if (!update) { queue.addEvent("app_removed", pkg); Store(context).lastApps = 0 }
                Intent.ACTION_POWER_CONNECTED -> queue.addEvent("charge_on")
                Intent.ACTION_POWER_DISCONNECTED -> queue.addEvent("charge_off")
                Intent.ACTION_SHUTDOWN -> queue.addEvent("shutdown")
                LocationManager.MODE_CHANGED_ACTION -> queue.addEvent(if (getSystemService(LocationManager::class.java).isLocationEnabled) "gps_on" else "gps_off")
                Intent.ACTION_USER_PRESENT -> { MessageActivity.showIfUnread(context); LostMode(context).refresh(); scope.launch { runCatching { PolicyManager(applicationContext).apply() } } }
            }
            if (intent.action != Intent.ACTION_PACKAGE_ADDED) wake.trySend(Unit)
        }
    }
    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) { queue.addEvent("net_on"); wake.trySend(Unit) }
        override fun onLost(network: Network) { queue.addEvent("net_off") }
    }

    override fun onCreate() {
        super.onCreate()
        val general = IntentFilter().apply {
            listOf(Intent.ACTION_USER_PRESENT, Intent.ACTION_POWER_CONNECTED, Intent.ACTION_POWER_DISCONNECTED, Intent.ACTION_SHUTDOWN, LocationManager.MODE_CHANGED_ACTION).forEach(::addAction)
        }
        val packages = IntentFilter().apply { addAction(Intent.ACTION_PACKAGE_ADDED); addAction(Intent.ACTION_PACKAGE_REMOVED); addDataScheme("package") }
        ContextCompat.registerReceiver(this, events, general, ContextCompat.RECEIVER_NOT_EXPORTED)
        ContextCompat.registerReceiver(this, events, packages, ContextCompat.RECEIVER_NOT_EXPORTED)
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } catch (e: Exception) { // background start refused; the worker keeps syncing
            stopSelf()
            return START_NOT_STICKY
        }
        if (!running) { running = true; scope.launch { loop() } } else wake.trySend(Unit)
        return START_STICKY
    }

    private var following = 0L
    private val fixes = object : LocationCallback() {
        override fun onLocationResult(r: LocationResult) { r.lastLocation?.let { SyncEngine.latest = it } }
    }
    private val awake by lazy { getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "deviceguard:live").apply { setReferenceCounted(false) } }

    /** Keeps GPS warm and the processor awake while live tracking is on. `every` is the time between readings, 0 for off. */
    @SuppressLint("MissingPermission")
    private fun follow(every: Long) {
        if (every > 0) awake.acquire(150_000L) // renewed on every pass
        if (every == following) return
        val gps = LocationServices.getFusedLocationProviderClient(this)
        following = if (SyncEngine.has(this, Manifest.permission.ACCESS_FINE_LOCATION)) every else 0
        if (following > 0) gps.requestLocationUpdates(LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, every).setMinUpdateIntervalMillis(every / 2).build(), fixes, Looper.getMainLooper())
        else { gps.removeLocationUpdates(fixes); SyncEngine.latest = null; if (awake.isHeld) awake.release() }
    }

    private suspend fun loop() {
        val power = getSystemService(PowerManager::class.java)
        while (true) {
            Agent.hold(this)
            val result = try { SyncEngine(this).run().also { if (it == null) runCatching { Updater(this).automatic() } } } finally { Agent.letGo() }
            if (result == "device_revoked") { Agent.stop(this); return }
            Agent.scheduleWake(this)
            val engine = SyncEngine(this)
            val pace = if (engine.live()) engine.pace() else 300_000L
            follow(if (pace <= 60_000L) pace else 0)
            // Live: see pace(). In use: look for changes every 30 seconds. Idle: every 5 minutes, less in deep sleep. Unlocking checks at once.
            withTimeoutOrNull(if (power.isInteractive) minOf(pace, 30_000L) else pace) { wake.receive() }
        }
    }

    private fun notification(): Notification {
        getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel("agent", "Device management", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, "agent").setSmallIcon(R.drawable.ic_stat)
            .setContentTitle("Managed by your company").setContentText("Location and device status are shared. Tap for details.")
            .setOngoing(true).setContentIntent(open).build()
    }

    override fun onDestroy() { runCatching { follow(0) }; runCatching { unregisterReceiver(events) }; runCatching { getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network) }; scope.cancel(); super.onDestroy() }
}
