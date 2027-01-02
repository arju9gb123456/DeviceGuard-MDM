package com.deviceguard.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.text.format.DateUtils
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            GuardTheme {
                Surface(Modifier.fillMaxSize(), color = Ground, contentColor = Ink) { Root() }
            }
        }
    }

    override fun onResume() { super.onResume(); Agent.start(this) }
}

@Composable
private fun Root() {
    val ctx = LocalContext.current
    var tick by remember { mutableIntStateOf(0) }
    LaunchedEffect(Unit) { while (true) { delay(3000); tick++ } }
    val store = remember { Store(ctx) }
    val ready = remember(tick) { store.enrolled && !store.revoked }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()), horizontalAlignment = Alignment.CenterHorizontally) {
        Banner(store, ready, tick)
        Column(Modifier.widthIn(max = 640.dp).fillMaxWidth().windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Bottom)).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)) {
            if (ready) Home(store, tick) { tick++ } else Enroll(store) { tick++ }
            Recovery(store, tick) { tick++ }
            Text("DeviceGuard ${BuildConfig.VERSION_NAME}. Made by Arjun Ahirwar", style = MaterialTheme.typography.bodyMedium, color = Mute)
        }
    }
}

@Composable
private fun Banner(store: Store, ready: Boolean, tick: Int) {
    val state = remember(tick) {
        when {
            !ready -> "Company tablet management"
            store.lastError != null -> "Not connected. Reports are saved and sent later."
            else -> "Connected. Last sync ${ago(store.lastSync).lowercase()}."
        }
    }
    Column(Modifier.fillMaxWidth().background(BrandDark).windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Top)),
        horizontalAlignment = Alignment.CenterHorizontally) {
        Row(Modifier.widthIn(max = 640.dp).fillMaxWidth().padding(horizontal = 20.dp, vertical = 28.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Mark(white = true, Modifier.size(64.dp))
            Column {
                Text(if (ready) store.deviceName ?: "This tablet" else "Set up this tablet", style = MaterialTheme.typography.headlineLarge, fontWeight = FontWeight.Bold, color = Color.White)
                Text(state, style = MaterialTheme.typography.bodyLarge, color = Color(0xFFCFE0DC))
            }
        }
    }
}

@Composable
private fun Section(title: String, content: @Composable ColumnScope.() -> Unit) {
    Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = Color.White)) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            content()
        }
    }
}

@Composable
private fun Line(label: String, value: String, warn: Boolean = false) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, color = Mute)
        Text(value, color = if (warn) Bad else Color.Unspecified)
    }
}

@Composable
private fun Enroll(store: Store, done: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf("") }
    var agree by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf(if (store.revoked) Api.explain("device_revoked") else "") }
    Section("What your company can see") {
        Text("This is a company-owned tablet. DeviceGuard sends its location (by default only in work hours, but at any time while it is reported lost), battery, network, storage, installed app names, policy status and an activity log (restarts, charging, network, app installs) to your company's admin.")
        Text("It does not read your messages, calls, photos, passwords or browsing.")
        Text("The admin can block chosen apps and settings, lock the screen, ring the tablet and send messages.")
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(agree, { agree = it })
            Text("I have read this and agree to location sharing")
        }
    }
    Section("Enrollment code") {
        OutlinedTextField(code, { code = it.uppercase().take(12) }, Modifier.fillMaxWidth(), label = { Text("Code from your admin") }, singleLine = true)
        if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
        MainButton(if (busy) "Enrolling..." else "Enroll tablet", agree && code.length >= 10 && !busy) {
            busy = true; error = ""
            scope.launch {
                val e = withContext(Dispatchers.IO) {
                    try { SyncEngine.enroll(ctx, code); SyncEngine(ctx).run(); null } catch (x: Exception) { (x as? ApiError)?.code ?: "offline" }
                }
                busy = false
                if (e == null) { Agent.start(ctx); done() } else error = if (e == "offline") "No connection to the server. Check the internet and try again." else Api.explain(e)
            }
        }
    }
}

@Composable
private fun Home(store: Store, tick: Int, refresh: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val policy = remember { PolicyManager(ctx) }
    var busy by remember { mutableStateOf(false) }
    val pending by produceState(0, tick) { value = withContext(Dispatchers.IO) { Queue.get(ctx).pendingCount() } }

    Permissions(tick, refresh)
    Handover()
    Section("Status") {
        Line("Assigned to", store.assignedTo ?: "Nobody yet")
        Line("Last sync", ago(store.lastSync))
        Line("Last location sent or saved", ago(store.lastLocation))
        Line("Reports waiting", "$pending")
        store.lastError?.let { Text(Api.explain(it), color = Bad) }
        MainButton(if (busy) "Syncing..." else "Sync now", !busy) {
            busy = true
            scope.launch { withContext(Dispatchers.IO) { SyncEngine(ctx).run(forceLocation = true) }; busy = false; refresh() }
        }
    }
    Login(store, tick, refresh)
    Section("Rules on this tablet") {
        val blocked = remember(tick) { store.suspended.map(policy::appLabel) }
        Line("Device control", if (policy.isOwner) "Active" else "Not active", !policy.isOwner)
        Line("Blocked apps", if (blocked.isEmpty()) "None" else blocked.joinToString())
        val p = store.policy
        if (policy.isOwner && p != null && store.policyState != "released") {
            if (p.optBoolean("lock_wifi")) Line("Wi-Fi settings", "Locked by admin")
            if (p.optBoolean("keep_wifi_on")) Line("Wi-Fi", "Kept on by admin")
            if (p.optBoolean("force_location")) Line("Location", "Kept on by admin")
            if (p.optBoolean("block_installs")) Line("New apps", "Blocked by admin")
            if (p.optString("password_complexity") != "none") {
                Line("Screen lock", "Required (${p.optString("password_complexity")})")
                TextButton({ ctx.startActivity(Intent(android.app.admin.DevicePolicyManager.ACTION_SET_NEW_PASSWORD)) }) { Text("Change screen lock") }
            }
        }
        store.policyErrors.forEach { Text(it, color = Bad, style = MaterialTheme.typography.bodySmall) }
    }
}

/** Opens https://device-guard-mdm.vercel.app/handover on the phone that scans it. Part of the app, so it shows without internet. */
@Composable
private fun Handover() {
    Section("Tablet handover") {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Image(painterResource(R.drawable.handover_qr), "QR code of the handover page", Modifier.size(240.dp))
            Text("Scan this QR code with your phone to hand over this tablet.", style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
        }
    }
}

@Composable
private fun Login(store: Store, tick: Int, refresh: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var code by remember { mutableStateOf("") }
    var pin by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    fun call(block: () -> String?) {
        busy = true; error = ""
        scope.launch {
            val e = withContext(Dispatchers.IO) { try { block() } catch (x: Exception) { (x as? ApiError)?.code ?: "offline" } }
            busy = false; pin = ""
            error = if (e == "offline") "No connection. Try again." else Api.explain(e)
            refresh()
        }
    }
    Section("Employee sign-in") {
        val name = remember(tick, busy) { store.signedIn }
        if (name != null) {
            Line("Signed in", name)
            OutlinedButton(enabled = !busy, onClick = { call { SyncEngine.logout(ctx); null } }) { Text("Sign out") }
        } else {
            OutlinedTextField(code, { code = it }, Modifier.fillMaxWidth(), label = { Text("Employee code") }, singleLine = true)
            OutlinedTextField(pin, { pin = it.filter(Char::isDigit).take(12) }, Modifier.fillMaxWidth(), label = { Text("PIN") }, singleLine = true,
                visualTransformation = PasswordVisualTransformation(), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword))
            MainButton("Sign in", !busy && code.isNotBlank() && pin.length >= 6) { call { SyncEngine.login(ctx, code, pin) } }
        }
        if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
    }
}

@SuppressLint("BatteryLife")
@Composable
private fun Permissions(tick: Int, refresh: () -> Unit) {
    val ctx = LocalContext.current
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { Agent.start(ctx); refresh() }
    val fine = remember(tick) { SyncEngine.has(ctx, Manifest.permission.ACCESS_FINE_LOCATION) }
    val back = remember(tick) { SyncEngine.has(ctx, Manifest.permission.ACCESS_BACKGROUND_LOCATION) }
    val note = remember(tick) { android.os.Build.VERSION.SDK_INT < 33 || SyncEngine.has(ctx, "android.permission.POST_NOTIFICATIONS") }
    val battery = remember(tick) { ctx.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(ctx.packageName) }
    if (fine && back && note && battery) return
    Section("Finish setup") {
        if (!note) OutlinedButton({ ask.launch(arrayOf("android.permission.POST_NOTIFICATIONS")) }) { Text("Allow notifications") }
        if (!fine) OutlinedButton({ ask.launch(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)) }) { Text("Allow location") }
        else if (!back) {
            Text("Choose \"Allow all the time\" so reports continue when the screen is off.")
            OutlinedButton({ ask.launch(arrayOf(Manifest.permission.ACCESS_BACKGROUND_LOCATION)) }) { Text("Allow location all the time") }
        }
        if (!battery) OutlinedButton({
            ctx.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}")))
        }) { Text("Allow background work") }
    }
}

@Composable
private fun Recovery(store: Store, tick: Int, refresh: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val policy = remember { PolicyManager(ctx) }
    val owner = remember(tick) { policy.isOwner }
    if (!owner) return
    var open by remember { mutableStateOf(false) }
    var pin by remember { mutableStateOf("") }
    var msg by remember { mutableStateOf("") }
    var wrong by remember { mutableIntStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    val needsPin = store.enrolled || store.recovery != null
    fun act(block: () -> Unit) {
        busy = true
        scope.launch {
            msg = withContext(Dispatchers.IO) {
                if (!policy.checkRecoveryPin(pin)) {
                    delay(2000L * (wrong + 1)) // slows guessing
                    if (store.recovery == null) "No recovery PIN is set. The admin sets it in Settings on the website." else "Wrong recovery PIN"
                } else try { block(); "Done" } catch (e: Exception) { e.message ?: "Failed" }
            }
            wrong = if (msg.startsWith("Wrong")) wrong + 1 else 0
            busy = false; pin = ""; refresh()
        }
    }
    TextButton({ open = !open }) { Text("Admin recovery") }
    if (open) Section("Admin recovery") {
        Text("Works without internet. Clearing rules unblocks everything until the admin changes the policy. Removing Device Owner ends device control; no factory reset and no data loss.")
        if (needsPin) OutlinedTextField(pin, { pin = it }, Modifier.fillMaxWidth(), label = { Text("Recovery PIN") }, singleLine = true, visualTransformation = PasswordVisualTransformation())
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedButton(enabled = !busy, onClick = { act { policy.clearRestrictions() } }) { Text("Clear rules") }
            Button(enabled = !busy, onClick = { act { policy.releaseOwner() } }) { Text("Remove Device Owner") }
        }
        if (msg.isNotEmpty()) Text(msg)
    }
}

private fun ago(t: Long): String = if (t == 0L) "Never" else if (System.currentTimeMillis() - t < 60_000) "Just now" else DateUtils.getRelativeTimeSpanString(t, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString()
