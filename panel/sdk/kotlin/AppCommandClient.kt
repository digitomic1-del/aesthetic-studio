/**
 * AppCommand Center SDK - Android Nativo (Kotlin)
 * ------------------------------------------------
 * Requisitos: OkHttp (com.squareup.okhttp3:okhttp:4.12.0), coroutines.
 * Copiar este archivo a tu proyecto y ajustar el package.
 *
 * Uso (Application.onCreate):
 *   AppCommandClient.init(
 *     context = this,
 *     baseUrl = "https://<project>.supabase.co/rest/v1",
 *     apiKey = "<API_KEY>",
 *     appVersion = BuildConfig.VERSION_NAME,
 *     buildNumber = BuildConfig.VERSION_CODE.toString(),
 *     anonKey = "<SUPABASE_ANON_KEY>" // para PostgREST RPC
 *   )
 *   AppCommandClient.trackScreen("MainActivity")
 */
package com.appcommand.sdk

import android.content.Context
import android.os.Build
import android.provider.Settings
import android.util.Log
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

object AppCommandClient {
    private const val TAG = "AppCommand"
    private const val PREFS = "appcommand"
    private const val KEY_DEVICE = "device_id"
    private const val KEY_SESSION = "session_id"

    data class Release(val version: String, val apkUrl: String, val notes: String, val force: Boolean, val minSupported: String)
    data class Command(val id: String, val type: String, val title: String, val body: String, val payload: JSONObject)

    private val http = OkHttpClient.Builder().callTimeout(15, TimeUnit.SECONDS).build()
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val scheduler = Executors.newSingleThreadScheduledExecutor()

    private lateinit var appContext: Context
    private var baseUrl: String = ""
    private var apiKey: String = ""
    private var anonKey: String = ""
    private var appVersion: String = ""
    private var buildNumber: String = ""
    private var deviceId: String = ""
    private var sessionId: String? = null
    private var currentScreen: String = ""
    private var started = false

    var onBlocked: ((blocked: Boolean, message: String) -> Unit)? = null
    var onUpdate: ((Release) -> Unit)? = null
    var onCommand: ((Command) -> Unit)? = null
    var onConfig: ((JSONObject) -> Unit)? = null

    fun init(context: Context, baseUrl: String, apiKey: String, appVersion: String, buildNumber: String = "", anonKey: String = "") {
        appContext = context.applicationContext
        this.baseUrl = baseUrl.trimEnd('/')
        this.apiKey = apiKey
        this.anonKey = anonKey
        this.appVersion = appVersion
        this.buildNumber = buildNumber
        val prefs = appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        deviceId = prefs.getString(KEY_DEVICE, null) ?: run {
            val id = Settings.Secure.getString(appContext.contentResolver, Settings.Secure.ANDROID_ID) ?: UUID.randomUUID().toString()
            prefs.edit().putString(KEY_DEVICE, id).apply(); id
        }
        sessionId = prefs.getString(KEY_SESSION, null)
        installCrashHandler()
        heartbeat("open")
        start()
    }

    fun start() {
        if (started) return
        started = true
        scheduler.scheduleAtFixedRate({ heartbeat("interval") }, 60, 60, TimeUnit.SECONDS)
    }

    fun stop() { started = false; scheduler.shutdownNow() }

    fun trackScreen(screen: String) {
        currentScreen = screen
        thread { heartbeat("screen"); event("screen", screen) }
    }

    fun logCrash(message: String, stacktrace: String = "", severity: String = "error", context: JSONObject = JSONObject()) {
        thread {
            try {
                rpc("device_log_crash", JSONObject().apply {
                    put("p_api_key", apiKey); put("p_device_id", deviceId); put("p_app_version", appVersion)
                    put("p_severity", severity); put("p_message", message); put("p_stacktrace", stacktrace)
                    put("p_screen", currentScreen); put("p_context", context)
                })
            } catch (e: Exception) { Log.w(TAG, "logCrash failed", e) }
        }
    }

    private fun heartbeat(reason: String) {
        thread {
            try {
                val res = rpc("device_heartbeat", JSONObject().apply {
                    put("p_api_key", apiKey); put("p_device_id", deviceId); put("p_role", "user")
                    put("p_model", Build.MODEL ?: ""); put("p_brand", Build.BRAND ?: "")
                    put("p_os_version", Build.VERSION.RELEASE ?: ""); put("p_sdk_int", Build.VERSION.SDK_INT)
                    put("p_app_version", appVersion); put("p_build_number", buildNumber)
                    put("p_screen", currentScreen); put("p_battery", JSONObject.NULL); put("p_network", "")
                    if (sessionId != null) put("p_session_id", sessionId) else put("p_session_id", JSONObject.NULL)
                    put("p_metadata", JSONObject().put("reason", reason))
                })
                val sid = res.optString("session_id", "")
                if (sid.isNotEmpty()) { sessionId = sid; appContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_SESSION, sid).apply() }
                onBlocked?.invoke(res.optBoolean("is_blocked", false), res.optString("block_message", ""))
                res.optJSONObject("remote_config")?.let { onConfig?.invoke(it) }
                res.optJSONObject("latest_release")?.let { r ->
                    val rel = Release(r.optString("version"), r.optString("apk_url"), r.optString("release_notes"), r.optBoolean("force_update"), r.optString("min_supported_version"))
                    if (isUpdateAvailable(appVersion, rel.version)) onUpdate?.invoke(rel)
                }
                res.optJSONObject("pending_command")?.let { c ->
                    val cmd = Command(c.optString("id"), c.optString("type"), c.optString("title"), c.optString("body"), c.optJSONObject("payload") ?: JSONObject())
                    onCommand?.invoke(cmd)
                    rpc("device_ack_command", JSONObject().put("p_api_key", apiKey).put("p_device_id", deviceId).put("p_command_id", cmd.id))
                }
            } catch (e: Exception) { Log.w(TAG, "heartbeat failed: ${e.message}") }
        }
    }

    private fun event(type: String, screen: String, payload: JSONObject = JSONObject()) {
        try { rpc("device_event", JSONObject().apply { put("p_api_key", apiKey); put("p_device_id", deviceId); put("p_session_id", sessionId); put("p_event_type", type); put("p_screen", screen); put("p_payload", payload) }) } catch (_: Exception) {}
    }

    private fun rpc(fn: String, body: JSONObject): JSONObject {
        val reqBuilder = Request.Builder().url("$baseUrl/rpc/$fn").post(body.toString().toRequestBody(jsonType))
            .header("Content-Type", "application/json")
        if (anonKey.isNotEmpty()) { reqBuilder.header("apikey", anonKey); reqBuilder.header("Authorization", "Bearer $anonKey") }
        http.newCall(reqBuilder.build()).execute().use { resp ->
            val text = resp.body?.string().orEmpty()
            if (!resp.isSuccessful) throw RuntimeException("HTTP ${resp.code}: $text")
            return if (text.isBlank()) JSONObject() else JSONObject(text)
        }
    }

    private fun installCrashHandler() {
        val prev = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            try { logCrash(e.message ?: e.toString(), e.stackTraceToString(), "fatal") } catch (_: Exception) {}
            prev?.uncaughtException(t, e)
        }
    }

    private fun isUpdateAvailable(current: String, latest: String): Boolean {
        fun parts(v: String) = v.split('.').map { it.toIntOrNull() ?: 0 }
        val a = parts(current); val b = parts(latest); val n = maxOf(a.size, b.size)
        for (i in 0 until n) { val da = a.getOrElse(i) { 0 }; val db = b.getOrElse(i) { 0 }; if (da != db) return db > da }
        return false
    }

    /**
     * Envia una orden de voz/dictado a la PC (solo dispositivos developer).
     * La PC la ejecuta aunque estuviera apagada: queda pendiente en Supabase.
     */
    fun sendVoiceCommandToPC(transcribedText: String, actionType: String = "voice_task", onResult: ((ok: Boolean, message: String) -> Unit)? = null) {
        val text = transcribedText.trim()
        if (text.isEmpty()) { onResult?.invoke(false, "Texto vacio"); return }
        thread {
            try {
                val res = rpc("device_send_pc_command", JSONObject().apply {
                    put("p_api_key", apiKey)
                    put("p_device_id", deviceId)
                    put("p_command_text", text)
                    put("p_action_type", actionType)
                })
                val ok = res.optBoolean("ok", false)
                onResult?.invoke(ok, if (ok) res.optString("id", "ok") else res.toString())
            } catch (e: Exception) {
                Log.w(TAG, "sendVoiceCommandToPC failed", e)
                onResult?.invoke(false, e.message ?: e.toString())
            }
        }
    }
}
