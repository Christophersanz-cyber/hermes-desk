package app.mybot.android.sms

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import app.mybot.android.MainActivity
import app.mybot.android.data.CompanionClient
import app.mybot.android.data.PairedHost
import app.mybot.android.data.SecureStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Keeps the phone SMS tool bridge alive in a ForegroundService so long-polling /api/phone/calls
 * survives when the phone screen locks or the user switches apps.
 * Resolves the active host across the primary pairing and extraPairings (Oracle backup).
 */
class PhoneToolsService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var pollJob: Job? = null
    private val client = CompanionClient()

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val store = SecureStore(applicationContext)
        if (!store.textsEnabled || !store.isPaired()) {
            stopSelf()
            return START_NOT_STICKY
        }
        startForegroundNotification()
        if (pollJob?.isActive != true) {
            pollJob = scope.launch { phoneToolLoop(store) }
        }
        return START_STICKY
    }

    override fun onDestroy() {
        pollJob?.cancel()
        scope.cancel()
        super.onDestroy()
    }

    private fun startForegroundNotification() {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 26 && manager?.getNotificationChannel(CHANNEL_ID) == null) {
            manager?.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Texts bridge", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Keeps Elevate OS connected so your bots can read and draft texts while the screen is off."
                    setShowBadge(false)
                }
            )
        }
        val open = Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        val tap = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val notification: Notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("Elevate OS Texts bridge active")
            .setContentText("Ready for text requests while the screen is off.")
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(tap)
            .build()
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIF_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(NOTIF_ID, notification)
        }
    }

    private fun candidateHosts(store: SecureStore): List<PairedHost> {
        val list = mutableListOf<PairedHost>()
        val base = store.baseUrl
        val token = store.token
        if (!base.isNullOrBlank() && !token.isNullOrBlank()) {
            list.add(PairedHost(base, token))
        }
        for (extra in store.extraPairings()) {
            if (extra.baseUrl.isNotBlank() && extra.token.isNotBlank() && list.none { it.baseUrl == extra.baseUrl }) {
                list.add(extra)
            }
        }
        return list
    }

    private suspend fun phoneToolLoop(store: SecureStore) {
        var hostIndex = 0
        while (scope.isActive) {
            if (!store.textsEnabled || !store.isPaired()) {
                stopSelf()
                return
            }
            val hosts = candidateHosts(store)
            if (hosts.isEmpty()) {
                delay(3_000)
                continue
            }
            if (hostIndex >= hosts.size) hostIndex = 0
            val host = hosts[hostIndex]
            try {
                val calls = client.phoneCalls(host.baseUrl, host.token)
                for (call in calls) {
                    scope.launch {
                        val result = SmsRuntime.tools(applicationContext).run(call.tool, call.args)
                        runCatching { client.phoneResult(host.baseUrl, host.token, call.id, result) }
                    }
                }
                if (calls.isEmpty()) delay(200)
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                if (hosts.size > 1) hostIndex = (hostIndex + 1) % hosts.size
                delay(3_000)
            }
        }
    }

    companion object {
        private const val CHANNEL_ID = "sms-bridge"
        private const val NOTIF_ID = 4201

        fun sync(context: Context) {
            val store = SecureStore(context.applicationContext)
            val intent = Intent(context.applicationContext, PhoneToolsService::class.java)
            if (store.textsEnabled && store.isPaired()) {
                runCatching { ContextCompat.startForegroundService(context.applicationContext, intent) }
            } else {
                runCatching { context.applicationContext.stopService(intent) }
            }
        }
    }
}
