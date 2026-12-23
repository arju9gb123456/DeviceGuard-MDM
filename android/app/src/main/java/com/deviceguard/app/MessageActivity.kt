package com.deviceguard.app

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import org.json.JSONArray

/** Full-screen message. Leaving it any other way than the button brings it back at the next unlock. */
class MessageActivity : ComponentActivity() {
    private var texts by mutableStateOf(emptyList<String>())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        load()
        setContent {
            BackHandler { }
            GuardTheme {
                Surface(Modifier.fillMaxSize(), color = BrandDark, contentColor = Color.White) {
                    Column(Modifier.fillMaxSize().safeDrawingPadding().padding(32.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Mark(white = true, Modifier.size(56.dp))
                        Spacer(Modifier.height(12.dp))
                        Text("Message from admin", style = MaterialTheme.typography.titleLarge)
                        Column(Modifier.weight(1f).widthIn(max = 720.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.Center) {
                            texts.forEach { Text(it, Modifier.padding(vertical = 16.dp), style = MaterialTheme.typography.displaySmall) }
                        }
                        Button(::confirm, Modifier.heightIn(min = 64.dp).widthIn(min = 280.dp),
                            shape = DShape, colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = Color(0xFF0B5D57))) {
                            Text("OK, I have read this", style = MaterialTheme.typography.titleLarge)
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) { super.onNewIntent(intent); load() }

    private fun load() {
        val a = Store(this).unread
        texts = List(a.length()) { a.getJSONObject(it).getString("text") }
        if (texts.isEmpty()) finish()
    }

    private fun confirm() {
        val store = Store(this)
        val a = store.unread
        val shown = texts.size
        val nm = getSystemService(NotificationManager::class.java)
        for (i in 0 until minOf(shown, a.length())) {
            val id = a.getJSONObject(i).getString("id")
            Queue.get(this).addResult(id, true, "Read")
            nm.cancel(id.hashCode())
        }
        // A message that arrived while this was being pressed stays on screen
        store.unread = JSONArray().also { left -> for (i in shown until a.length()) left.put(a.getJSONObject(i)) }
        Agent.start(this)
        load()
    }

    companion object {
        fun intent(ctx: Context): Intent = Intent(ctx, MessageActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        fun showIfUnread(ctx: Context) { if (Store(ctx).unread.length() > 0) runCatching { ctx.startActivity(intent(ctx)) } }
    }
}
