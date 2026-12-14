package app.mybot.android.sms

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private class DeskPermissions(val granted: Set<String>) : TextPermissions {
    override fun has(name: String): Boolean = name in granted
    override fun notificationAccess(): Boolean = true
}

private class DeskContacts(val names: Map<String, String> = emptyMap()) : ContactsSource {
    override fun search(query: String): List<Contact> = emptyList()
    override fun nameFor(number: String): String? = names[number]
}

private class DeskInbox : InboxSource {
    override fun newest(maxRows: Int): List<InboxRow> = emptyList()
}

private class DeskDispatcher(val result: Boolean = true) : SmsDispatcher {
    val sent = ArrayList<Pair<String, String>>()
    override suspend fun send(number: String, body: String): Boolean {
        sent.add(number to body)
        return result
    }
}

private val DESK_ALL = setOf("READ_CONTACTS", "READ_SMS", "SEND_SMS")

private fun deskTools(store: PendingSendStore, granted: Set<String> = DESK_ALL, names: Map<String, String> = emptyMap()) =
    SmsTools(DeskPermissions(granted), DeskContacts(names), DeskInbox(), RecentRing(), store, PlainNumberMatcher)

private fun args(vararg pairs: Pair<String, String>): JSONObject {
    val json = JSONObject()
    pairs.forEach { json.put(it.first, it.second) }
    return json
}

class DeskApprovalTest {
    @Test
    fun listPendingTextsHasTheAgreedShape() = runBlocking {
        var now = 1_000L
        val store = PendingSendStore(DeskDispatcher(), clock = { now })
        val named = store.create("Ann", "+15551234567", "hi Ann")
        store.create(null, "5559990000", "hello")
        now += 60_000L
        val json = deskTools(store).run("listPendingTexts", JSONObject())
        assertTrue(json.getBoolean("ok"))
        val list = json.getJSONArray("pending")
        assertEquals(2, list.length())
        val first = list.getJSONObject(0)
        assertEquals(named.id, first.getString("id"))
        assertEquals("Ann", first.getString("name"))
        assertEquals("+15551234567", first.getString("number"))
        assertEquals("hi Ann", first.getString("body"))
        assertEquals(PENDING_TTL_MS - 60_000L, first.getLong("expiresInMs"))
        assertTrue(list.getJSONObject(1).isNull("name"))
    }

    @Test
    fun listEditAndCancelNeverDispatch() = runBlocking {
        val dispatcher = DeskDispatcher()
        val store = PendingSendStore(dispatcher)
        val t = deskTools(store)
        val item = store.create("Ann", "5551234567", "hi")
        t.run("listPendingTexts", JSONObject())
        t.run("editText", args("id" to item.id, "body" to "hi there"))
        t.run("confirmText", args("id" to item.id, "body" to "stale words"))
        t.run("confirmText", args("id" to "nope", "body" to "x"))
        assertTrue(dispatcher.sent.isEmpty())
        t.run("cancelText", args("id" to item.id))
        assertTrue(dispatcher.sent.isEmpty())
    }

    @Test
    fun editChangesTheBodyKeepsTheExpiryAndReturnsTheCard() = runBlocking {
        var now = 0L
        val store = PendingSendStore(DeskDispatcher(), clock = { now })
        val item = store.create("Ann", "5551234567", "hi")
        val expiry = item.expiresAt
        now += 30_000L
        val json = deskTools(store).run("editText", args("id" to item.id, "body" to "hi, running late"))
        assertTrue(json.getBoolean("ok"))
        assertEquals("edited", json.getString("status"))
        val card = json.getJSONObject("pending")
        assertEquals("hi, running late", card.getString("body"))
        assertEquals(PENDING_TTL_MS - 30_000L, card.getLong("expiresInMs"))
        assertEquals(expiry, store.get(item.id)!!.expiresAt)
        assertEquals("hi, running late", store.list().single().body)
    }

    @Test
    fun editValidatesLikeSendSms() = runBlocking {
        val store = PendingSendStore(DeskDispatcher())
        val item = store.create(null, "5551234567", "hi")
        val t = deskTools(store)
        assertEquals("empty_body", t.run("editText", args("id" to item.id, "body" to "   ")).getString("error"))
        assertEquals("body_too_long", t.run("editText", args("id" to item.id, "body" to "x".repeat(SMS_BODY_MAX + 1))).getString("error"))
        assertEquals("not_waiting", t.run("editText", args("id" to "missing", "body" to "ok")).getString("error"))
        assertEquals("hi", store.get(item.id)!!.body)
        assertTrue(t.run("editText", args("id" to item.id, "body" to "x".repeat(SMS_BODY_MAX))).getBoolean("ok"))
    }

    @Test
    fun theDeskToolsNeedSendSmsPermission() = runBlocking {
        val dispatcher = DeskDispatcher()
        val store = PendingSendStore(dispatcher)
        val item = store.create(null, "5551234567", "hi")
        val t = deskTools(store, granted = setOf("READ_CONTACTS"))
        assertEquals("permission_missing:SEND_SMS", t.run("editText", args("id" to item.id, "body" to "yo")).getString("error"))
        val confirm = t.run("confirmText", args("id" to item.id, "body" to "hi"))
        assertEquals("permission_missing:SEND_SMS", confirm.getString("error"))
        assertTrue(dispatcher.sent.isEmpty())
        assertEquals("hi", store.get(item.id)!!.body)
    }

    @Test
    fun confirmWithAStaleBodyAnswersBodyChangedAndSendsNothing() = runBlocking {
        val dispatcher = DeskDispatcher()
        val store = PendingSendStore(dispatcher)
        val item = store.create("Ann", "5551234567", "new words")
        val json = deskTools(store).run("confirmText", args("id" to item.id, "body" to "old words"))
        assertFalse(json.getBoolean("ok"))
        assertEquals("body_changed", json.getString("error"))
        assertEquals("new words", json.getJSONObject("pending").getString("body"))
        assertTrue(dispatcher.sent.isEmpty())
        assertEquals(1, store.list().size)
    }

    @Test
    fun confirmWithoutABodyIsRefused() = runBlocking {
        val dispatcher = DeskDispatcher()
        val store = PendingSendStore(dispatcher)
        val item = store.create(null, "5551234567", "hi")
        val json = deskTools(store).run("confirmText", args("id" to item.id))
        assertEquals("body_required", json.getString("error"))
        assertTrue(dispatcher.sent.isEmpty())
    }

    @Test
    fun confirmWithTheRightBodySendsOnceAndTheBrainSeesSent() = runBlocking {
        val dispatcher = DeskDispatcher()
        val store = PendingSendStore(dispatcher)
        val t = deskTools(store, names = mapOf("5551234567" to "Ann"))
        val brain = async(Dispatchers.Default) { t.sendSms("5551234567", "on my way") }
        withTimeout(5_000) { while (store.list().isEmpty()) delay(5) }
        val card = store.list().single()
        val json = t.run("confirmText", args("id" to card.id, "body" to "on my way"))
        assertTrue(json.getBoolean("ok"))
        assertEquals("sent", json.getString("status"))
        assertEquals(listOf("5551234567" to "on my way"), dispatcher.sent)
        val result = withTimeout(5_000) { brain.await() }
        assertTrue(result.getBoolean("ok"))
        assertEquals("sent", result.getString("status"))
        assertFalse(result.has("edited"))
        assertFalse(result.has("sentBody"))
        assertEquals("not_waiting", t.run("confirmText", args("id" to card.id, "body" to "on my way")).getString("error"))
        assertEquals(1, dispatcher.sent.size)
        assertTrue(store.list().isEmpty())
    }

    @Test
    fun anEditedTextTellsTheBrainWhatWasActuallySent() = runBlocking {
        val dispatcher = DeskDispatcher()
        val store = PendingSendStore(dispatcher)
        val t = deskTools(store)
        val brain = async(Dispatchers.Default) { t.sendSms("5551234567", "running late, sorry") }
        withTimeout(5_000) { while (store.list().isEmpty()) delay(5) }
        val id = store.list().single().id
        t.run("editText", args("id" to id, "body" to "running 10 min late"))
        val json = t.run("confirmText", args("id" to id, "body" to "running 10 min late"))
        assertTrue(json.getBoolean("ok"))
        assertEquals(listOf("5551234567" to "running 10 min late"), dispatcher.sent)
        val result = withTimeout(5_000) { brain.await() }
        assertTrue(result.getBoolean("ok"))
        assertEquals("sent", result.getString("status"))
        assertTrue(result.getBoolean("edited"))
        assertEquals("running 10 min late", result.getString("sentBody"))
    }

    @Test
    fun aFailedDispatchIsReportedToTheDesk() = runBlocking {
        val store = PendingSendStore(DeskDispatcher(result = false))
        val item = store.create(null, "5551234567", "hi")
        val json = deskTools(store).run("confirmText", args("id" to item.id, "body" to "hi"))
        assertFalse(json.getBoolean("ok"))
        assertEquals("failed", json.getString("status"))
    }

    @Test
    fun cancelTextSettlesTheBrainAsCancelled() = runBlocking {
        val dispatcher = DeskDispatcher()
        val store = PendingSendStore(dispatcher)
        val t = deskTools(store)
        val brain = async(Dispatchers.Default) { t.sendSms("5551234567", "hi") }
        withTimeout(5_000) { while (store.list().isEmpty()) delay(5) }
        val id = store.list().single().id
        val json = t.run("cancelText", args("id" to id))
        assertTrue(json.getBoolean("ok"))
        assertEquals("cancelled", json.getString("status"))
        val result = withTimeout(5_000) { brain.await() }
        assertFalse(result.getBoolean("ok"))
        assertEquals("cancelled", result.getString("status"))
        assertEquals("not_waiting", t.run("cancelText", args("id" to id)).getString("error"))
        assertTrue(dispatcher.sent.isEmpty())
    }

    @Test
    fun confirmAfterExpiryAnswersExpiredAndSendsNothing() = runBlocking {
        var now = 0L
        val dispatcher = DeskDispatcher()
        val store = PendingSendStore(dispatcher, clock = { now })
        val item = store.create(null, "5551234567", "hi")
        now += PENDING_TTL_MS + 1
        val json = deskTools(store).run("confirmText", args("id" to item.id, "body" to "hi"))
        assertFalse(json.getBoolean("ok"))
        assertEquals("expired", json.getString("status"))
        assertTrue(dispatcher.sent.isEmpty())
    }

    @Test
    fun anExpiredTextCannotBeEditedAndExpiresInMsNeverGoesNegative() = runBlocking {
        var now = 0L
        val store = PendingSendStore(DeskDispatcher(), clock = { now })
        val item = store.create(null, "5551234567", "hi")
        now += PENDING_TTL_MS + 5_000
        assertNull(store.edit(item.id, "late"))
        assertEquals(0L, store.msLeft(item))
        assertEquals("not_waiting", deskTools(store).run("editText", args("id" to item.id, "body" to "late")).getString("error"))
    }

    @Test
    fun unknownIdsAreNotWaiting() = runBlocking {
        val dispatcher = DeskDispatcher()
        val t = deskTools(PendingSendStore(dispatcher))
        assertEquals("not_waiting", t.run("editText", args("id" to "x", "body" to "hi")).getString("error"))
        assertEquals("not_waiting", t.run("confirmText", args("id" to "x", "body" to "hi")).getString("error"))
        assertEquals("not_waiting", t.run("cancelText", args("id" to "x")).getString("error"))
        assertEquals(0, t.run("listPendingTexts", JSONObject()).getJSONArray("pending").length())
        assertTrue(dispatcher.sent.isEmpty())
    }

    @Test
    fun anEditReachesThePhoneCardThroughOnChange() = runBlocking {
        val seen = ArrayList<List<PendingSend>>()
        val store = PendingSendStore(DeskDispatcher(), onChange = { seen.add(it.map { item -> item.snapshot() }) })
        val item = store.create(null, "5551234567", "first")
        store.edit(item.id, "second")
        assertEquals("first", seen[0].single().body)
        assertEquals("second", seen[1].single().body)
        store.cancel(item.id)
        assertTrue(seen.last().isEmpty())
    }

    @Test
    fun theOldToolsAndTheUnknownToolFallbackStillWork() = runBlocking {
        val t = deskTools(PendingSendStore(DeskDispatcher()))
        assertEquals("unknown_tool", t.run("deleteEverything", JSONObject()).getString("error"))
        assertEquals("invalid_number", t.run("sendSms", args("number" to "x", "body" to "hi")).getString("error"))
        assertEquals("empty_query", t.run("searchContacts", args("query" to " ")).getString("error"))
    }
}
