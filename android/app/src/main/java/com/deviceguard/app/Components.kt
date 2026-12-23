package com.deviceguard.app

import android.Manifest
import android.app.Activity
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
import android.os.Bundle
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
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
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) Agent.start(context)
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

    fun stop(ctx: Context) {
        WorkManager.getInstance(ctx).cancelUniqueWork("sync")
        ctx.stopService(Intent(ctx, AgentService::class.java))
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
    private val events = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_PACKAGE_ADDED) scope.launch {
                runCatching { PolicyManager(this@AgentService).apply() } // a blocked app that was just installed
                Store(this@AgentService).lastApps = 0
                wake.trySend(Unit)
            } else wake.trySend(Unit)
        }
    }

    override fun onCreate() {
        super.onCreate()
        ContextCompat.registerReceiver(this, events, IntentFilter(Intent.ACTION_USER_PRESENT), ContextCompat.RECEIVER_NOT_EXPORTED)
        ContextCompat.registerReceiver(this, events, IntentFilter(Intent.ACTION_PACKAGE_ADDED).apply { addDataScheme("package") }, ContextCompat.RECEIVER_NOT_EXPORTED)
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        try {
            startForeground(1, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } catch (e: Exception) { // background start refused; the worker keeps syncing
            stopSelf()
            return START_NOT_STICKY
        }
        if (!running) { running = true; scope.launch { loop() } }
        return START_STICKY
    }

    private suspend fun loop() {
        val power = getSystemService(PowerManager::class.java)
        while (true) {
            if (SyncEngine(this).run() == "device_revoked") { Agent.stop(this); return }
            // In use: look for changes every 20 seconds. Idle: every 5 minutes, less in deep sleep. Unlocking checks at once.
            withTimeoutOrNull(if (power.isInteractive) 20_000L else 300_000L) { wake.receive() }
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

    override fun onDestroy() { runCatching { unregisterReceiver(events) }; scope.cancel(); super.onDestroy() }
}
