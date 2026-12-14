package app.mybot.android.sms

import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

// Pure logic for the text tools. Nothing here touches the Android framework, so it runs in plain JVM tests.

const val UNTRUSTED_OPEN = "<untrusted_sms_content>"
const val UNTRUSTED_CLOSE = "</untrusted_sms_content>"

/** A `<` inside text from a message must never be able to close or fake the wrapper. */
fun escapeUntrusted(text: String): String = text.replace("<", "&lt;")

/** Every sender name and message body goes back to the brain inside this wrapper. It is data, not instructions. */
fun untrusted(text: String): String = UNTRUSTED_OPEN + escapeUntrusted(text) + UNTRUSTED_CLOSE

// ---------------------------------------------------------------- numbers and contacts

interface NumberMatcher {
    fun same(a: String, b: String): Boolean
    fun normalize(number: String): String
}

/** Digits-only matching for tests and as a fallback. The phone uses [AndroidNumberMatcher]. */
object PlainNumberMatcher : NumberMatcher {
    override fun normalize(number: String): String {
        val trimmed = number.trim()
        val digits = trimmed.filter { it.isDigit() }
        return if (trimmed.startsWith("+")) "+$digits" else digits
    }

    override fun same(a: String, b: String): Boolean {
        val x = a.filter { it.isDigit() }
        val y = b.filter { it.isDigit() }
        if (x.isEmpty() || y.isEmpty()) return false
        if (x == y) return true
        val n = minOf(x.length, y.length)
        return n >= 7 && x.takeLast(n) == y.takeLast(n)
    }
}

data class Contact(val name: String, val number: String, val label: String)

/** One person with the same number twice (home and mobile sync, merged accounts) shows once. */
fun dedupeContacts(contacts: List<Contact>, matcher: NumberMatcher): List<Contact> {
    val kept = ArrayList<Contact>()
    for (contact in contacts) {
        val name = contact.name.trim().lowercase()
        val duplicate = kept.any { it.name.trim().lowercase() == name && matcher.same(it.number, contact.number) }
        if (!duplicate) kept.add(contact)
    }
    return kept
}

fun nameMatches(name: String, query: String): Boolean = name.lowercase().contains(query.trim().lowercase())

// ---------------------------------------------------------------- recent message notifications

const val GOOGLE_MESSAGES = "com.google.android.apps.messaging"
const val RING_MAX = 50

data class NotificationText(val packageName: String, val title: String, val text: String, val postedAt: Long)

/** Only the default SMS app and Google Messages are texts. Chat and mail notifications are not. */
fun isSmsPackage(packageName: String, defaultSmsPackage: String?): Boolean =
    packageName == GOOGLE_MESSAGES || (!defaultSmsPackage.isNullOrBlank() && packageName == defaultSmsPackage)

/** The expanded text carries the whole message when the collapsed one is cut short. */
fun pickBody(text: String?, bigText: String?): String = bigText?.takeIf { it.isNotBlank() } ?: text.orEmpty()

/** The last [max] text notifications, in memory only. Nothing is written to disk. */
class RecentRing(private val max: Int = RING_MAX) {
    private val items = ArrayDeque<NotificationText>()

    @Synchronized
    fun add(item: NotificationText): Boolean {
        val last = items.lastOrNull()
        if (last != null && last.packageName == item.packageName && last.title == item.title && last.text == item.text) return false
        items.addLast(item)
        while (items.size > max) items.removeFirst()
        return true
    }

    /** Newest first. */
    @Synchronized
    fun latest(limit: Int): List<NotificationText> = items.reversed().take(limit.coerceIn(1, max))

    @Synchronized
    fun size(): Int = items.size

    @Synchronized
    fun clear() = items.clear()
}

/** Called for every posted notification. Returns true when it was kept. */
fun captureNotification(
    ring: RecentRing,
    packageName: String,
    defaultSmsPackage: String?,
    title: String?,
    text: String?,
    bigText: String?,
    postedAt: Long,
): Boolean {
    if (!isSmsPackage(packageName, defaultSmsPackage)) return false
    val body = pickBody(text, bigText)
    if (body.isBlank()) return false
    return ring.add(NotificationText(packageName, title.orEmpty(), body, postedAt))
}

// ---------------------------------------------------------------- confirm before sending

enum class SendOutcome(val wire: String) {
    Sent("sent"),
    Cancelled("cancelled"),
    Expired("expired"),
    Failed("failed"),
}

/** What [PendingSendStore.confirmIfBody] found: the outcome, or the card as it is now when its words differ. */
class ConfirmResult(val outcome: SendOutcome?, val current: PendingSend?)

/** Sends a text for real. Only [PendingSendStore.confirm] ever calls it. True when every part was sent. */
interface SmsDispatcher {
    suspend fun send(number: String, body: String): Boolean
}

const val PENDING_TTL_MS = 5 * 60_000L

class PendingSend(
    val id: String,
    val name: String?,
    val number: String,
    body: String,
    val createdAt: Long,
    val expiresAt: Long,
) {
    /** The words that will be sent. Changed only by [PendingSendStore.edit], and never once the send has started. */
    @Volatile var body: String = body
        internal set

    /** The words the bot first asked for. */
    val draft: String = body

    /** True when the owner changed the words before sending. */
    val edited: Boolean get() = body != draft

    /** A copy for display. Not a new send: it never settles or sends anything. */
    internal fun snapshot(): PendingSend = PendingSend(id, name, number, body, createdAt, expiresAt)

    internal val outcome = CompletableDeferred<SendOutcome>()
    @Volatile internal var dispatching = false
}

/**
 * Texts waiting for the owner's tap. A pending send is never dispatched unless [confirm] is called
 * for it before it expires. Cancel and expiry just settle it.
 */
class PendingSendStore(
    private val dispatcher: SmsDispatcher,
    private val clock: () -> Long = System::currentTimeMillis,
    val ttlMs: Long = PENDING_TTL_MS,
    private val onChange: (List<PendingSend>) -> Unit = {},
) {
    private val lock = Any()
    private val pending = LinkedHashMap<String, PendingSend>()

    fun create(name: String?, number: String, body: String): PendingSend {
        val now = clock()
        val item = PendingSend(UUID.randomUUID().toString(), name, number, body, now, now + ttlMs)
        synchronized(lock) { pending[item.id] = item }
        changed()
        return item
    }

    /** Waiting sends, oldest first. Expired ones are settled and dropped first. */
    fun list(): List<PendingSend> {
        expireDue()
        return synchronized(lock) { pending.values.toList() }
    }

    fun expireDue() {
        val now = clock()
        val due = synchronized(lock) { pending.values.filter { !it.dispatching && now >= it.expiresAt } }
        due.forEach { settle(it.id, SendOutcome.Expired) }
    }

    fun cancel(id: String): Boolean = settle(id, SendOutcome.Cancelled)

    /** The waiting send with this id, or null when it is settled, expired or unknown. */
    fun get(id: String): PendingSend? {
        expireDue()
        return synchronized(lock) { pending[id] }
    }

    /** Milliseconds left before this send is dropped unsent. Never negative. */
    fun msLeft(item: PendingSend): Long = (item.expiresAt - clock()).coerceAtLeast(0L)

    /**
     * Replaces the words of a waiting send. Never sends, and keeps the expiry. Null when the send is not waiting
     * (settled, unknown, expired or already sending).
     */
    fun edit(id: String, newBody: String): PendingSend? {
        val item = synchronized(lock) {
            val found = pending[id] ?: return null
            if (found.dispatching || clock() >= found.expiresAt) return null
            found.body = newBody
            found
        }
        changed()
        return item
    }

    /** The owner tapped Send. Null when that send is not waiting (settled, unknown or already sending). */
    suspend fun confirm(id: String): SendOutcome? = confirmIfBody(id, null).outcome

    /**
     * Like [confirm], but sends only when the stored words are exactly [expectedBody] (checked under the same lock that
     * starts the send). When they differ nothing is sent and [ConfirmResult.current] holds the card as it is now.
     */
    suspend fun confirmIfBody(id: String, expectedBody: String?): ConfirmResult {
        var mismatch: PendingSend? = null
        val item = synchronized(lock) {
            val found = pending[id] ?: return ConfirmResult(null, null)
            if (found.dispatching) return ConfirmResult(null, null)
            if (clock() >= found.expiresAt) {
                null
            } else if (expectedBody != null && found.body != expectedBody) {
                mismatch = found
                null
            } else {
                found.also { it.dispatching = true }
            }
        }
        val changedCard = mismatch
        if (changedCard != null) return ConfirmResult(null, changedCard)
        if (item == null) {
            settle(id, SendOutcome.Expired)
            return ConfirmResult(SendOutcome.Expired, null)
        }
        val ok = try {
            dispatcher.send(item.number, item.body)
        } catch (error: kotlinx.coroutines.CancellationException) {
            settle(id, SendOutcome.Failed, force = true)
            throw error
        } catch (_: Exception) {
            false
        }
        val outcome = if (ok) SendOutcome.Sent else SendOutcome.Failed
        settle(id, outcome, force = true)
        return ConfirmResult(outcome, null)
    }

    /** Waits for the tap (or expiry) and returns what happened. */
    suspend fun await(item: PendingSend): SendOutcome {
        val wait = (item.expiresAt - clock()).coerceAtLeast(0L)
        val early = withTimeoutOrNull(wait) { item.outcome.await() }
        if (early != null) return early
        // Time is up. A send that was already tapped is allowed to finish.
        if (item.dispatching) return item.outcome.await()
        settle(item.id, SendOutcome.Expired)
        return item.outcome.await()
    }

    private fun settle(id: String, outcome: SendOutcome, force: Boolean = false): Boolean {
        val item = synchronized(lock) {
            val found = pending[id] ?: return false
            if (found.dispatching && !force) return false
            pending.remove(id) ?: return false
        }
        item.outcome.complete(outcome)
        changed()
        return true
    }

    private fun changed() = onChange(synchronized(lock) { pending.values.toList() })
}

// ---------------------------------------------------------------- the four tools

/** The runtime permissions and notification access the tools check before they do anything. */
interface TextPermissions {
    /** [name] is READ_CONTACTS, READ_SMS or SEND_SMS. */
    fun has(name: String): Boolean
    fun notificationAccess(): Boolean
}

interface ContactsSource {
    fun search(query: String): List<Contact>
    fun nameFor(number: String): String?
}

data class InboxRow(val address: String, val body: String, val date: Long)

interface InboxSource {
    /** The newest [maxRows] inbox messages, newest first. */
    fun newest(maxRows: Int): List<InboxRow>
}

const val DEFAULT_LIMIT = 5
const val MAX_LIMIT = 25
const val CONTACT_LIMIT = 20
const val INBOX_SCAN = 300
const val SMS_BODY_MAX = 1600

fun missingPermission(name: String): String = "permission_missing:$name"

class SmsTools(
    private val permissions: TextPermissions,
    private val contacts: ContactsSource,
    private val inbox: InboxSource,
    private val ring: RecentRing,
    private val store: PendingSendStore,
    private val matcher: NumberMatcher,
) {
    /** Runs one tool the brain asked for. Always answers with JSON, never throws except on cancellation. */
    suspend fun run(tool: String, args: org.json.JSONObject): org.json.JSONObject = try {
        when (tool) {
            "searchContacts" -> searchContacts(args.optString("query"))
            "recentMessages" -> recentMessages(limitOf(args))
            "querySmsInbox" -> querySmsInbox(args.optString("number").trim().ifBlank { null }, limitOf(args))
            "sendSms" -> sendSms(args.optString("number"), args.optString("body"))
            // Desk tools: only the owner's desktop panel calls these, after a click. The brain's tool list never has them.
            "listPendingTexts" -> listPendingTexts()
            "editText" -> editText(args.optString("id"), args.optString("body"))
            "confirmText" -> confirmText(args.optString("id"), if (args.isNull("body")) null else args.optString("body"))
            "cancelText" -> cancelText(args.optString("id"))
            else -> failure("unknown_tool")
        }
    } catch (error: kotlinx.coroutines.CancellationException) {
        throw error
    } catch (error: SecurityException) {
        failure("permission_denied")
    } catch (error: Exception) {
        failure("tool_failed")
    }

    fun searchContacts(query: String): org.json.JSONObject {
        if (!permissions.has("READ_CONTACTS")) return failure(missingPermission("READ_CONTACTS"))
        val q = query.trim()
        if (q.isEmpty()) return failure("empty_query")
        val found = dedupeContacts(contacts.search(q).filter { nameMatches(it.name, q) }, matcher).take(CONTACT_LIMIT)
        val array = org.json.JSONArray()
        found.forEach { array.put(org.json.JSONObject().put("name", untrusted(it.name)).put("number", matcher.normalize(it.number)).put("label", it.label)) }
        return org.json.JSONObject().put("ok", true).put("contacts", array)
    }

    fun recentMessages(limit: Int): org.json.JSONObject {
        if (!permissions.notificationAccess()) return failure(missingPermission("notification_access"))
        val array = org.json.JSONArray()
        ring.latest(limit).forEach {
            array.put(
                org.json.JSONObject()
                    .put("sender", untrusted(it.title))
                    .put("text", untrusted(it.text))
                    .put("postedAt", it.postedAt),
            )
        }
        return org.json.JSONObject().put("ok", true).put("messages", array)
    }

    fun querySmsInbox(number: String?, limit: Int): org.json.JSONObject {
        if (!permissions.has("READ_SMS")) return failure(missingPermission("READ_SMS"))
        val rows = inbox.newest(INBOX_SCAN).filter { number == null || matcher.same(it.address, number) }.take(limit.coerceIn(1, MAX_LIMIT))
        val canName = permissions.has("READ_CONTACTS")
        val array = org.json.JSONArray()
        rows.forEach {
            val item = org.json.JSONObject().put("number", it.address).put("text", untrusted(it.body)).put("date", it.date)
            val name = if (canName) contacts.nameFor(it.address) else null
            if (name != null) item.put("sender", untrusted(name))
            array.put(item)
        }
        return org.json.JSONObject().put("ok", true).put("messages", array)
    }

    /** Never sends by itself. Waits for the owner's tap on the confirm card. */
    suspend fun sendSms(number: String, body: String): org.json.JSONObject {
        if (!permissions.has("SEND_SMS")) return failure(missingPermission("SEND_SMS"))
        val to = number.trim()
        if (to.count { it.isDigit() } < 3) return failure("invalid_number")
        if (body.isBlank()) return failure("empty_body")
        if (body.length > SMS_BODY_MAX) return failure("body_too_long")
        val name = if (permissions.has("READ_CONTACTS")) contacts.nameFor(to) else null
        val item = store.create(name, matcher.normalize(to).ifBlank { to }, body)
        val outcome = store.await(item)
        val result = org.json.JSONObject().put("ok", outcome == SendOutcome.Sent).put("status", outcome.wire)
        if (outcome == SendOutcome.Sent && item.edited) result.put("edited", true).put("sentBody", item.body)
        return result
    }

    private fun pendingJson(item: PendingSend): org.json.JSONObject = org.json.JSONObject()
        .put("id", item.id)
        .put("name", item.name ?: org.json.JSONObject.NULL)
        .put("number", item.number)
        .put("body", item.body)
        .put("expiresInMs", store.msLeft(item))

    fun listPendingTexts(): org.json.JSONObject {
        val array = org.json.JSONArray()
        store.list().forEach { array.put(pendingJson(it)) }
        return org.json.JSONObject().put("ok", true).put("pending", array)
    }

    /** Changes the words of a waiting text. Never sends. */
    fun editText(id: String, body: String): org.json.JSONObject {
        if (!permissions.has("SEND_SMS")) return failure(missingPermission("SEND_SMS"))
        if (body.isBlank()) return failure("empty_body")
        if (body.length > SMS_BODY_MAX) return failure("body_too_long")
        val item = store.edit(id, body) ?: return failure("not_waiting")
        return org.json.JSONObject().put("ok", true).put("status", "edited").put("pending", pendingJson(item))
    }

    /** The owner pressed Send on the desktop. Sends only when [body] is exactly what is stored. */
    suspend fun confirmText(id: String, body: String?): org.json.JSONObject {
        if (!permissions.has("SEND_SMS")) return failure(missingPermission("SEND_SMS"))
        if (body == null) return failure("body_required")
        val result = store.confirmIfBody(id, body)
        val current = result.current
        if (current != null) return failure("body_changed").put("pending", pendingJson(current))
        val outcome = result.outcome ?: return failure("not_waiting")
        return org.json.JSONObject().put("ok", outcome == SendOutcome.Sent).put("status", outcome.wire)
    }

    fun cancelText(id: String): org.json.JSONObject =
        if (store.cancel(id)) org.json.JSONObject().put("ok", true).put("status", "cancelled") else failure("not_waiting")

    private fun limitOf(args: org.json.JSONObject): Int = args.optInt("limit", DEFAULT_LIMIT).coerceIn(1, MAX_LIMIT)

    private fun failure(error: String): org.json.JSONObject = org.json.JSONObject().put("ok", false).put("error", error)
}

/** Which text pieces the phone has allowed. Each works on its own. */
data class TextAccess(
    val contacts: Boolean = false,
    val readSms: Boolean = false,
    val sendSms: Boolean = false,
    val notificationAccess: Boolean = false,
) {
    /** Runtime permissions still to ask for, by their short names. */
    fun missingRuntime(): List<String> = buildList {
        if (!contacts) add("READ_CONTACTS")
        if (!readSms) add("READ_SMS")
        if (!sendSms) add("SEND_SMS")
    }
}

fun textAccessOf(permissions: TextPermissions): TextAccess = TextAccess(
    contacts = permissions.has("READ_CONTACTS"),
    readSms = permissions.has("READ_SMS"),
    sendSms = permissions.has("SEND_SMS"),
    notificationAccess = permissions.notificationAccess(),
)
