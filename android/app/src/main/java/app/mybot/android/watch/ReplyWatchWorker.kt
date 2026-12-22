package app.mybot.android.watch

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import app.mybot.android.MainActivity
import app.mybot.android.data.AppVisibility
import app.mybot.android.data.CompanionClient
import app.mybot.android.data.CompanionException
import app.mybot.android.data.PairedHost
import app.mybot.android.data.PendingWatch
import app.mybot.android.data.ReplyNote
import app.mybot.android.data.SecureStore
import app.mybot.android.data.replyNote
import kotlinx.coroutines.delay

/**
 * Runs only while a reply is pending and the app is off screen. The work itself runs on the laptop;
 * this just polls the laptop's /api/activity every few seconds and, when the chat is done, posts
 * "<Bot> replied" with a preview. It stops as soon as the reply is in, the app comes back, or the
 * watch has run for about an hour. No Firebase, no push service.
 */
class ReplyWatchWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val slug = inputData.getString(KEY_SLUG).orEmpty()
        val name = inputData.getString(KEY_NAME).orEmpty()
        val knownId = inputData.getString(KEY_KNOWN_ID)
        val knownText = inputData.getString(KEY_KNOWN_TEXT)
        val round = inputData.getInt(KEY_ROUND, 0)
        if (slug.isBlank()) return Result.success()
        val store = SecureStore(applicationContext)
        val hosts = mutableListOf<PairedHost>()
        val primaryBase = store.baseUrl
        val primaryToken = store.token
        if (!primaryBase.isNullOrBlank() && !primaryToken.isNullOrBlank()) {
            hosts.add(PairedHost(primaryBase, primaryToken))
        }
        for (extra in store.extraPairings()) {
            if (extra.baseUrl.isNotBlank() && extra.token.isNotBlank() && hosts.none { it.baseUrl == extra.baseUrl }) {
                hosts.add(extra)
            }
        }
        if (hosts.isEmpty()) return Result.success()
        val client = CompanionClient()
        val started = System.currentTimeMillis()
        var hostIndex = 0
        var failures = 0
        // WorkManager stops a worker after 10 minutes, so each round stays under that.
        while (System.currentTimeMillis() - started < ROUND_MS) {
            if (isStopped || AppVisibility.foreground) return Result.success()
            val host = hosts[hostIndex]
            try {
                val live = client.activity(host.baseUrl, host.token, slug)
                failures = 0
                if (!live.busy) {
                    val messages = client.messages(host.baseUrl, host.token, slug)
                    replyNote(slug, name, live, messages, knownId, knownText, AppVisibility.foreground)?.let { post(applicationContext, it) }
                    return Result.success()
                }
            } catch (error: CompanionException) {
                if (error.code == 401) {
                    if (hosts.size > 1) {
                        hostIndex = (hostIndex + 1) % hosts.size
                        failures += 1
                    } else {
                        return Result.success()
                    }
                } else {
                    if (hosts.size > 1) hostIndex = (hostIndex + 1) % hosts.size
                    failures += 1
                }
            } catch (_: Exception) {
                if (hosts.size > 1) hostIndex = (hostIndex + 1) % hosts.size
                failures += 1
            }
            // Lost signal for about a minute: let WorkManager retry later with backoff.
            if (failures >= 20) return if (runAttemptCount < 5) Result.retry() else Result.success()
            delay(POLL_MS)
        }
        if (round + 1 < MAX_ROUNDS) enqueue(applicationContext, PendingWatch(slug, name, knownId, knownText), round + 1)
        return Result.success()
    }

    companion object {
        const val KEY_SLUG = "slug"
        const val KEY_NAME = "name"
        const val KEY_KNOWN_ID = "knownId"
        const val KEY_KNOWN_TEXT = "knownText"
        const val KEY_ROUND = "round"
        const val EXTRA_SLUG = "app.mybot.android.OPEN_SLUG"
        const val CHANNEL = "replies"
        private const val UNIQUE = "reply-watch"
        private const val POLL_MS = 3_000L
        private const val ROUND_MS = 9 * 60_000L
        private const val MAX_ROUNDS = 7

        fun enqueue(context: Context, watch: PendingWatch, round: Int = 0) {
            val request = OneTimeWorkRequestBuilder<ReplyWatchWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setInputData(
                    workDataOf(
                        KEY_SLUG to watch.slug,
                        KEY_NAME to watch.botName,
                        KEY_KNOWN_ID to watch.knownId,
                        KEY_KNOWN_TEXT to watch.knownText?.take(2_000),
                        KEY_ROUND to round,
                    )
                )
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork(UNIQUE, ExistingWorkPolicy.REPLACE, request)
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context).cancelUniqueWork(UNIQUE)
        }

        fun post(context: Context, note: ReplyNote): Boolean {
            if (Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
            ) return false
            val manager = context.getSystemService(NotificationManager::class.java)
            if (Build.VERSION.SDK_INT >= 26 && manager?.getNotificationChannel(CHANNEL) == null) {
                manager?.createNotificationChannel(NotificationChannel(CHANNEL, "Replies", NotificationManager.IMPORTANCE_DEFAULT).apply {
                    description = "When a reply finishes while Elevate OS is in the background."
                })
            }
            val open = Intent(context, MainActivity::class.java)
                .putExtra(EXTRA_SLUG, note.slug)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            val tap = PendingIntent.getActivity(context, note.slug.hashCode(), open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val notification = NotificationCompat.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.stat_notify_chat)
                .setContentTitle(note.title)
                .setContentText(note.body)
                .setStyle(NotificationCompat.BigTextStyle().bigText(note.body))
                .setContentIntent(tap)
                .setAutoCancel(true)
                .build()
            return runCatching { NotificationManagerCompat.from(context).notify(note.slug.hashCode(), notification); true }.getOrDefault(false)
        }
    }
}
