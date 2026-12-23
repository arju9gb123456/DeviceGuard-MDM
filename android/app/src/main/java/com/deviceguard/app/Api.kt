package com.deviceguard.app

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class ApiError(val code: String) : Exception(code)

/** Calls the database functions in supabase/migrations/..._security_and_api.sql */
object Api {
    val configured get() = BuildConfig.SUPABASE_URL.startsWith("https://") && BuildConfig.SUPABASE_KEY.isNotBlank()

    fun rpc(name: String, args: JSONObject): String {
        if (!configured) throw ApiError("server_not_configured")
        val c = URL("${BuildConfig.SUPABASE_URL}/rest/v1/rpc/$name").openConnection() as HttpURLConnection
        try {
            c.requestMethod = "POST"
            c.connectTimeout = 15_000
            c.readTimeout = 30_000
            c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            c.setRequestProperty("apikey", BuildConfig.SUPABASE_KEY)
            // Legacy anon keys are JWTs and also go in Authorization; new sb_publishable_ keys must not.
            if (BuildConfig.SUPABASE_KEY.startsWith("eyJ")) c.setRequestProperty("Authorization", "Bearer ${BuildConfig.SUPABASE_KEY}")
            c.outputStream.use { it.write(args.toString().toByteArray()) }
            val status = c.responseCode
            val body = (if (status < 400) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            if (status >= 400) throw ApiError(runCatching { JSONObject(body).getString("message") }.getOrDefault("http_$status"))
            return body
        } finally {
            c.disconnect()
        }
    }

    fun explain(code: String?): String = when (code) {
        "invalid_code" -> "This code is wrong, already used or expired. Ask your admin for a new one."
        "device_revoked" -> "This tablet was removed by the admin."
        "invalid_credentials" -> "This tablet needs to be enrolled again."
        "server_not_configured" -> "The server address is missing from this build."
        "wrong_login" -> "Wrong employee code or PIN."
        "locked" -> "Too many wrong PINs. Try again in 15 minutes."
        "not_assigned" -> "This tablet is not assigned to you. Contact your admin."
        "rate_limited" -> "Too many requests. Wait a minute."
        null -> ""
        else -> "Could not reach the server. Reports are saved and will be sent later."
    }
}
