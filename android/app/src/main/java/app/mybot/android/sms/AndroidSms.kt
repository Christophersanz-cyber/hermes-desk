package app.mybot.android.sms

import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.ContactsContract
import android.provider.Telephony
import android.telephony.PhoneNumberUtils
import android.telephony.SmsManager
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import app.mybot.android.MainActivity
import app.mybot.android.data.AppVisibility
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

// The Android side of the text tools. Everything that needs a Context lives here, behind the small
// interfaces in SmsTools.kt, so the logic itself stays testable on the JVM.

/** Waits this long for the carrier to say each part went out. */
const val SEND_RESULT_MS = 60_000L

class AndroidNumberMatcher : NumberMatcher {
    override fun same(a: String, b: String): Boolean = PhoneNumberUtils.compare(a, b)
    override fun normalize(number: String): String = PhoneNumberUtils.normalizeNumber(number)
}

class AndroidTextPermissions(private val context: Context) : TextPermissions {
    override fun has(name: String): Boolean =
        ContextCompat.checkSelfPermission(context, "android.permission.$name") == PackageManager.PERMISSION_GRANTED

    override fun notificationAccess(): Boolean =
        NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)
}

class AndroidContacts(private val context: Context) : ContactsSource {
    override fun search(query: String): List<Contact> {
        val phone = ContactsContract.CommonDataKinds.Phone.CONTENT_URI
        val escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
            ContactsContract.CommonDataKinds.Phone.TYPE,
            ContactsContract.CommonDataKinds.Phone.LABEL,
        )
        val rows = ArrayList<Contact>()
        context.contentResolver.query(
            phone,
            projection,
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} LIKE ? ESCAPE '\\'",
            arrayOf("%$escaped%"),
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC",
        )?.use { cursor ->
            while (cursor.moveToNext() && rows.size < 200) {
                val type = cursor.getInt(2)
                val custom = cursor.getString(3)
                val label = ContactsContract.CommonDataKinds.Phone.getTypeLabel(context.resources, type, custom).toString()
                rows.add(Contact(cursor.getString(0).orEmpty(), cursor.getString(1).orEmpty(), label))
            }
        }
        return rows
    }

    override fun nameFor(number: String): String? {
        val uri = Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI, Uri.encode(number))
        return context.contentResolver.query(uri, arrayOf(ContactsContract.PhoneLookup.DISPLAY_NAME), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) cursor.getString(0)?.takeIf { it.isNotBlank() } else null
        }
    }
}

class AndroidInbox(private val context: Context) : InboxSource {
    override fun newest(maxRows: Int): List<InboxRow> {
        val query = Bundle().apply {
            putStringArray(android.content.ContentResolver.QUERY_ARG_SORT_COLUMNS, arrayOf(Telephony.Sms.DATE))
            putInt(android.content.ContentResolver.QUERY_ARG_SORT_DIRECTION, android.content.ContentResolver.QUERY_SORT_DIRECTION_DESCENDING)
            putInt(android.content.ContentResolver.QUERY_ARG_LIMIT, maxRows)
        }
        val rows = ArrayList<InboxRow>()
        context.contentResolver.query(
            Telephony.Sms.Inbox.CONTENT_URI,
            arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
            query,
            null,
        )?.use { cursor ->
            while (cursor.moveToNext()) {
                rows.add(InboxRow(cursor.getString(0).orEmpty(), cursor.getString(1).orEmpty(), cursor.getLong(2)))
            }
        }
        return rows
    }
}

/** Calls SmsManager. Only [PendingSendStore.confirm] reaches this, and only after a tap on Send. */
class AndroidSmsDispatcher(private val context: Context) : SmsDispatcher {
    private fun manager(): SmsManager? =
        if (Build.VERSION.SDK_INT >= 31) context.getSystemService(SmsManager::class.java)
        else @Suppress("DEPRECATION") SmsManager.getDefault()

    override suspend fun send(number: String, body: String): Boolean {
        val sms = manager() ?: return false
        val action = "app.mybot.android.SMS_SENT." + UUID.randomUUID()
        var receiver: BroadcastReceiver? = null
        return try {
            val parts = sms.divideMessage(body)
            val remaining = AtomicInteger(parts.size)
            val failed = AtomicBoolean(false)
            withTimeoutOrNull(SEND_RESULT_MS) {
                suspendCancellableCoroutine<Boolean> { cont ->
                    val listener = object : BroadcastReceiver() {
                        override fun onReceive(c: Context?, intent: Intent?) {
                            if (resultCode != Activity.RESULT_OK) failed.set(true)
                            if (remaining.decrementAndGet() == 0 && cont.isActive) cont.resume(!failed.get())
                        }
                    }
                    receiver = listener
                    ContextCompat.registerReceiver(context, listener, IntentFilter(action), ContextCompat.RECEIVER_NOT_EXPORTED)
                    val sent = ArrayList<PendingIntent>(parts.size)
                    parts.indices.forEach { index ->
                        sent.add(
                            PendingIntent.getBroadcast(
                                context,
                                index,
                                Intent(action).setPackage(context.packageName),
                                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
                            ),
                        )
                    }
                    sms.sendMultipartTextMessage(number, null, parts, sent, null)
                }
            } ?: false
        } catch (error: SecurityException) {
            false
        } catch (error: IllegalArgumentException) {
            false
        } finally {
            receiver?.let { runCatching { context.unregisterReceiver(it) } }
        }
    }
}

/** One set of tools and one list of waiting sends for the whole app process. */
object SmsRuntime {
    val ring = RecentRing()

    /** Work that must outlive a screen, such as a send the owner just tapped. */
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    private val waiting = MutableStateFlow<List<PendingSend>>(emptyList())
    val pending: StateFlow<List<PendingSend>> = waiting

    @Volatile private var tools: SmsTools? = null
    @Volatile private var store: PendingSendStore? = null

    fun tools(context: Context): SmsTools {
        tools?.let { return it }
        synchronized(this) {
            tools?.let { return it }
            val app = context.applicationContext
            val created = PendingSendStore(AndroidSmsDispatcher(app), onChange = { list -> onWaiting(app, list) })
            store = created
            val made = SmsTools(AndroidTextPermissions(app), AndroidContacts(app), AndroidInbox(app), ring, created, AndroidNumberMatcher())
            tools = made
            return made
        }
    }

    fun confirm(id: String) {
        val current = store ?: return
        scope.launch { current.confirm(id) }
    }

    fun cancel(id: String) {
        store?.cancel(id)
    }

    private var lastCount = 0

    private fun onWaiting(app: Context, list: List<PendingSend>) {
        val grew = list.size > lastCount
        lastCount = list.size
        // Copies, so an edit from the desktop reaches the phone card (the same objects would compare equal and not refresh it).
        waiting.value = list.map { it.snapshot() }
        if (grew && !AppVisibility.foreground) notifyWaiting(app, list.last())
    }

    private const val CHANNEL = "text-confirm"
    private const val NOTE_ID = 7301

    /** The confirm card only shows in the app. When the app is not on screen, a notification brings the owner to it. */
    private fun notifyWaiting(app: Context, item: PendingSend) {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(app, "android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED
        ) return
        val manager = app.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL) == null) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL, "Texts to confirm", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "When Elevate OS wants to send a text and needs your OK."
                },
            )
        }
        val open = Intent(app, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val tap = PendingIntent.getActivity(app, NOTE_ID, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val note = NotificationCompat.Builder(app, CHANNEL)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("Elevate OS wants to send a text")
            .setContentText("Tap to review it. Nothing is sent until you tap Send.")
            .setContentIntent(tap)
            .setAutoCancel(true)
            .setTimeoutAfter(PENDING_TTL_MS)
            .build()
        runCatching { NotificationManagerCompat.from(app).notify(NOTE_ID, note) }
    }
}
