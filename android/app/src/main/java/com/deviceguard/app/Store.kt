package com.deviceguard.app

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Settings and state kept on the tablet. The device secret is encrypted with an Android Keystore key. */
class Store(ctx: Context) {
    private val p = ctx.applicationContext.getSharedPreferences("deviceguard", Context.MODE_PRIVATE)

    var deviceId: String? by Str("device_id")
    var deviceName: String? by Str("device_name")
    var assignedTo: String? by Str("assigned_to")
    var signedIn: String? by Str("signed_in")
    var lastError: String? by Str("last_error")
    var policyState: String? by Str("policy_state")
    var policyApplied: String? by Str("policy_applied")
    private var secretEnc: String? by Str("secret")
    private var policyJson: String? by Str("policy")
    private var settingsJson: String? by Str("settings")
    private var recoveryJson: String? by Str("recovery")
    private var errorsJson: String? by Str("policy_errors")
    private var suspendedJson: String? by Str("suspended")

    /** Messages the employee has not confirmed yet, oldest first. */
    var unread: JSONArray
        get() = JSONArray(p.getString("unread", null) ?: "[]")
        set(v) = p.edit().putString("unread", v.toString()).apply()
    /** The tablet locked itself because it left its area; works without internet. */
    var outside: Boolean
        get() = p.getBoolean("outside", false)
        set(v) = p.edit().putBoolean("outside", v).apply()
    /** Lost mode that was ended on the tablet with the recovery PIN ("exit" or the time it was switched on). */
    var updateCommand: String? by Str("update_command")
    /** Mark of the last full answer from the server, so that it only sends what changed. */
    var have: String? by Str("have")
    var haveAt: Long
        get() = p.getLong("have_at", 0)
        set(v) = p.edit().putLong("have_at", v).apply()
    var updateStarted: Long
        get() = p.getLong("update_started", 0)
        set(v) = p.edit().putLong("update_started", v).apply()
    var updateChecked: Long
        get() = p.getLong("update_checked", 0)
        set(v) = p.edit().putLong("update_checked", v).apply()
    var lostDismissed: String? by Str("lost_dismissed")
    var consent: Boolean
        get() = p.getBoolean("consent", false)
        set(v) = p.edit().putBoolean("consent", v).apply()
    var revoked: Boolean
        get() = p.getBoolean("revoked", false)
        set(v) = p.edit().putBoolean("revoked", v).apply()
    /** Set by "clear restrictions": rules stay off until the admin saves a newer policy. */
    var pausedPolicy: String? by Str("paused_policy")
    var lastSync: Long
        get() = p.getLong("last_sync", 0)
        set(v) = p.edit().putLong("last_sync", v).apply()
    var lastLocation: Long
        get() = p.getLong("last_location", 0)
        set(v) = p.edit().putLong("last_location", v).apply()
    var lastApps: Long
        get() = p.getLong("last_apps", 0)
        set(v) = p.edit().putLong("last_apps", v).apply()

    var policy: JSONObject?
        get() = policyJson?.let(::JSONObject)
        set(v) { policyJson = v?.toString() }
    var settings: JSONObject
        get() = settingsJson?.let(::JSONObject) ?: JSONObject()
        set(v) { settingsJson = v.toString() }
    var recovery: JSONObject?
        get() = recoveryJson?.let(::JSONObject)
        set(v) { recoveryJson = v?.toString() }
    var policyErrors: List<String>
        get() = strings(errorsJson)
        set(v) { errorsJson = JSONArray(v).toString() }
    var suspended: List<String>
        get() = strings(suspendedJson)
        set(v) { suspendedJson = JSONArray(v).toString() }

    var secret: String?
        get() = secretEnc?.let { runCatching { decrypt(it) }.getOrNull() }
        set(v) { secretEnc = v?.let { encrypt(it) } }

    val enrolled: Boolean get() = deviceId != null && secret != null

    private fun strings(s: String?): List<String> {
        val a = JSONArray(s ?: "[]")
        return List(a.length()) { a.getString(it) }
    }

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey("dg", null) as? SecretKey)?.let { return it }
        val g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        g.init(
            KeyGenParameterSpec.Builder("dg", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()
        )
        return g.generateKey()
    }

    private fun encrypt(s: String): String {
        val c = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        return Base64.encodeToString(c.iv + c.doFinal(s.toByteArray()), Base64.NO_WRAP)
    }

    private fun decrypt(s: String): String {
        val b = Base64.decode(s, Base64.NO_WRAP)
        val c = Cipher.getInstance("AES/GCM/NoPadding")
        c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, b, 0, 12))
        return String(c.doFinal(b, 12, b.size - 12))
    }

    private inner class Str(val k: String) {
        operator fun getValue(o: Any?, prop: kotlin.reflect.KProperty<*>): String? = p.getString(k, null)
        operator fun setValue(o: Any?, prop: kotlin.reflect.KProperty<*>, v: String?) = p.edit().putString(k, v).apply()
    }
}

/** Offline queue: reports and command results wait here until the server has accepted them. */
class Queue private constructor(ctx: Context) : SQLiteOpenHelper(ctx, "queue.db", null, 2) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("create table loc(id integer primary key autoincrement, json text not null)")
        db.execSQL("create table res(cmd text primary key, json text not null, sent integer not null default 0, at integer not null)")
        onUpgrade(db, 1, 2)
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        if (oldVersion < 2) db.execSQL("create table ev(id integer primary key autoincrement, json text not null)")
    }

    /** Activity log: restarts, charging, network, app installs. */
    fun addEvent(type: String, detail: String = "") {
        val o = JSONObject().put("t", type).put("d", detail).put("at", java.time.Instant.now().toString())
        writableDatabase.insert("ev", null, ContentValues().apply { put("json", o.toString()) })
        writableDatabase.execSQL("delete from ev where id <= (select max(id) from ev) - 2000")
    }

    fun events(): Pair<Long, JSONArray> = rows("ev", 100)

    fun removeEvents(upTo: Long) { writableDatabase.delete("ev", "id <= ?", arrayOf(upTo.toString())) }

    fun addLocation(o: JSONObject) {
        writableDatabase.insert("loc", null, ContentValues().apply { put("json", o.toString()) })
        writableDatabase.execSQL("delete from loc where id <= (select max(id) from loc) - 5000")
    }

    /** Oldest reports first; returns the last row id so exactly these rows are removed after success. */
    fun locations(limit: Int = 200): Pair<Long, JSONArray> = rows("loc", limit)

    private fun rows(table: String, limit: Int): Pair<Long, JSONArray> {
        val out = JSONArray()
        var last = 0L
        readableDatabase.rawQuery("select id, json from $table order by id limit $limit", null).use { c ->
            while (c.moveToNext()) { last = c.getLong(0); out.put(JSONObject(c.getString(1))) }
        }
        return last to out
    }

    fun removeLocations(upTo: Long) { writableDatabase.delete("loc", "id <= ?", arrayOf(upTo.toString())) }

    fun handled(cmd: String): Boolean =
        readableDatabase.rawQuery("select 1 from res where cmd = ?", arrayOf(cmd)).use { it.moveToFirst() }

    fun addResult(cmd: String, ok: Boolean, message: String) {
        val o = JSONObject().put("id", cmd).put("ok", ok).put("message", message)
        writableDatabase.insertWithOnConflict("res", null, ContentValues().apply {
            put("cmd", cmd); put("json", o.toString()); put("sent", 0); put("at", System.currentTimeMillis())
        }, SQLiteDatabase.CONFLICT_REPLACE)
    }

    /** The server sent this command again, so our result never arrived. */
    fun resend(cmd: String) { writableDatabase.execSQL("update res set sent = 0 where cmd = ?", arrayOf<Any>(cmd)) }

    fun results(): Pair<List<String>, JSONArray> {
        val ids = mutableListOf<String>()
        val out = JSONArray()
        readableDatabase.rawQuery("select cmd, json from res where sent = 0 limit 100", null).use { c ->
            while (c.moveToNext()) { ids.add(c.getString(0)); out.put(JSONObject(c.getString(1))) }
        }
        return ids to out
    }

    fun markSent(ids: List<String>) {
        ids.forEach { writableDatabase.execSQL("update res set sent = 1 where cmd = ?", arrayOf<Any>(it)) }
        writableDatabase.delete("res", "sent = 1 and at < ?", arrayOf((System.currentTimeMillis() - 7 * 86_400_000L).toString()))
    }

    fun pendingCount(): Int = readableDatabase.rawQuery("select count(*) from loc", null).use { it.moveToFirst(); it.getInt(0) }

    fun wipe() { writableDatabase.delete("loc", null, null); writableDatabase.delete("res", null, null); writableDatabase.delete("ev", null, null) }

    companion object {
        @Volatile private var one: Queue? = null
        fun get(ctx: Context): Queue = one ?: synchronized(this) { one ?: Queue(ctx.applicationContext).also { one = it } }
    }
}
