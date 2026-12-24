package com.deviceguard.app

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.location.Location
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Lost mode comes from the admin, or from the tablet itself when it leaves an area that asks for it. */
class LostMode(private val ctx: Context) {
    private val store = Store(ctx)
    private val order get() = store.settings.optJSONObject("lost")

    val active: Boolean
        get() {
            if (!store.enrolled || store.revoked) return false
            val since = order?.optString("since")
            return since != null && since != store.lostDismissed || store.outside && lockOnExit && store.lostDismissed != EXIT
        }
    private val lockOnExit get() = store.settings.optJSONObject("zone")?.optBoolean("lock") == true

    fun title() = if (order != null) "This tablet is lost" else "This tablet has left its area"
    fun message() = order?.let { if (it.isNull("message")) null else it.getString("message") }
        ?: if (order != null) "Please return it to its owner." else "Take it back to ${store.settings.optJSONObject("zone")?.optString("name")} to unlock it."
    fun phone() = (order?.optString("phone") ?: store.settings.optString("contact_phone")).takeIf { it.isNotBlank() && it != "null" }

    /** Shows the lost screen when it should be up. The screen closes itself when lost mode ends. */
    fun refresh() {
        val zone = store.settings.optJSONObject("zone")
        if (zone == null && store.outside) store.outside = false
        if (!active) return
        runCatching { PolicyManager(ctx).allowPinning() }
        runCatching { ctx.startActivity(Intent(ctx, LostActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    }

    /** Runs on every fix, with or without internet. Outside needs two clear fixes in a row; one inside ends it. */
    fun checkArea(l: Location) {
        val z = store.settings.optJSONObject("zone") ?: return
        val d = FloatArray(1).also { Location.distanceBetween(l.latitude, l.longitude, z.getDouble("lat"), z.getDouble("lng"), it) }[0]
        val radius = z.getInt("radius")
        if (d <= radius) {
            strikes = 0
            if (store.outside) { store.outside = false; if (store.lostDismissed == EXIT) store.lostDismissed = null; Queue.get(ctx).addEvent("area_in", z.optString("name")) }
        } else if (d - l.accuracy > radius && ++strikes >= 2) {
            if (!store.outside) { store.outside = true; lastAlarm = 0; Queue.get(ctx).addEvent("area_out", z.optString("name")) }
            if (active && System.currentTimeMillis() - lastAlarm > 120_000) {
                lastAlarm = System.currentTimeMillis()
                refresh()
                runCatching { SyncEngine(ctx).ring(60_000) }
            }
        }
    }

    /** Ends lost mode on this tablet until the admin switches it on again, or it leaves the area again. */
    fun dismiss() { store.lostDismissed = order?.optString("since") ?: if (store.outside) EXIT else store.lostDismissed }

    companion object {
        private const val EXIT = "exit"
        @Volatile private var strikes = 0
        @Volatile private var lastAlarm = 0L
    }
}

class LostActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            BackHandler { }
            GuardTheme { Surface(Modifier.fillMaxSize(), color = Color(0xFF7A2413), contentColor = Color.White) { Screen() } }
        }
    }

    override fun onResume() {
        super.onResume()
        if (!LostMode(this).active) { end(); return }
        pin()
    }

    /** Repeated while the screen is up: leaving the power off lock takes Android a moment. */
    private fun pin() {
        val pinned = getSystemService(ActivityManager::class.java).lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
        if (PolicyManager(this).isOwner && !pinned) runCatching { startLockTask() }
    }

    private fun end() {
        runCatching { stopLockTask() }; finish()
        Thread { runCatching { PolicyManager(applicationContext).apply() } }.start() // the power off lock comes back
    }

    @Composable
    private fun Screen() {
        val ctx = LocalContext.current
        val mode = remember { LostMode(ctx) }
        var tick by remember { mutableIntStateOf(0) }
        LaunchedEffect(Unit) { while (true) { delay(1500); if (!mode.active) { end(); break }; pin(); tick++ } }
        val texts = remember(tick) { Triple(mode.title(), mode.message(), mode.phone()) }
        var asking by remember { mutableStateOf(false) }
        var code by remember { mutableStateOf("") }
        var error by remember { mutableStateOf("") }
        var wrong by remember { mutableIntStateOf(0) }
        val scope = rememberCoroutineScope()
        Column(Modifier.fillMaxSize().safeDrawingPadding().verticalScroll(rememberScrollState()).padding(32.dp),
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(20.dp, Alignment.CenterVertically)) {
            Mark(white = true, Modifier.size(72.dp))
            Text(texts.first, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.displaySmall, textAlign = TextAlign.Center)
            Text(texts.second, style = MaterialTheme.typography.headlineSmall, textAlign = TextAlign.Center)
            texts.third?.let {
                Text("Please call", style = MaterialTheme.typography.titleLarge)
                Text(it, style = MaterialTheme.typography.displayMedium, fontWeight = FontWeight.Bold)
            }
            Text("Its location is being shared with its owner.")
            if (!asking) TextButton({ asking = true }, colors = ButtonDefaults.textButtonColors(contentColor = Color.White)) { Text("Unlock with recovery PIN") }
            else Card(colors = CardDefaults.cardColors(containerColor = Color.White)) {
                Column(Modifier.padding(20.dp).widthIn(max = 360.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedTextField(code, { code = it }, label = { Text("Recovery PIN") }, singleLine = true, visualTransformation = PasswordVisualTransformation())
                    if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
                    Button({
                        scope.launch {
                            val ok = withContext(Dispatchers.IO) { PolicyManager(ctx).checkRecoveryPin(code).also { if (!it) delay(2000L * (wrong + 1)) } }
                            code = ""
                            if (ok) { mode.dismiss(); end() } else { wrong++; error = "Wrong recovery PIN" }
                        }
                    }) { Text("Unlock") }
                }
            }
        }
    }
}
