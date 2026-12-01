package app.mybot.android

import app.mybot.android.data.ChatMessage
import app.mybot.android.data.CleartextRefused
import app.mybot.android.data.CompanionException
import app.mybot.android.data.parseChatModelCatalog
import app.mybot.android.data.selectionLabel
import app.mybot.android.data.StreamBuffer
import app.mybot.android.data.applyFlushedMessages
import app.mybot.android.data.mergeSinceMessages
import app.mybot.android.data.messagesQuery
import app.mybot.android.data.approvalPrompt
import app.mybot.android.data.cgnatFromAlias
import app.mybot.android.data.cleartextHostAllowed
import app.mybot.android.data.httpCodeOf
import app.mybot.android.data.isCgnat
import app.mybot.android.data.openOrRecover
import app.mybot.android.data.prepareRequestUrl
import app.mybot.android.data.queueAfterSendFailure
import app.mybot.android.data.reduceStream
import app.mybot.android.data.StreamState
import app.mybot.android.data.parseChatMessage
import app.mybot.android.data.parsePageView
import java.security.GeneralSecurityException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.json.JSONObject
import org.junit.Test

class CompanionFixesTest {
    @Test
    fun cumulativeDeltasReplaceTheVisibleReply() {
        val buffer = StreamBuffer()
        assertEquals("Hello", buffer.apply("Hello"))
        assertEquals("Hello world", buffer.apply("Hello world"))
        assertEquals("Hello world", buffer.snapshot())
        var state = StreamState()
        state = reduceStream(state, "front-desk", "front-desk", "delta", "Hello", "")
        state = reduceStream(state, "front-desk", "front-desk", "delta", "Hello world", "")
        assertEquals("Hello world", state.streaming)
        val done = reduceStream(state, "front-desk", "front-desk", "done", "", "asst-1")
        assertEquals("Hello world", done.messages.last().text)
        assertEquals("", done.streaming)
    }

    @Test
    fun aLaterDeltaReplacesThePreviousBrain() {
        var state = StreamState()
        state = reduceStream(state, "my-bot", "my-bot", "delta", "First draft", "")
        assertEquals("First draft", state.streaming)
        state = reduceStream(state, "my-bot", "my-bot", "delta", "Second brain answer", "")
        assertEquals("Second brain answer", state.streaming)
        val done = reduceStream(state, "my-bot", "my-bot", "done", "Second brain answer", "asst-2")
        assertEquals("Second brain answer", done.messages.last().text)
        assertEquals("", done.streaming)
        assertEquals(1, done.messages.size)
    }

    @Test
    fun httpClientErrorsAreNotQueued() {
        assertFalse(queueAfterSendFailure(400))
        assertFalse(queueAfterSendFailure(403))
        assertFalse(queueAfterSendFailure(404))
        assertFalse(queueAfterSendFailure(429))
        assertFalse(queueAfterSendFailure(500))
        assertTrue(queueAfterSendFailure(0))
        assertEquals(403, httpCodeOf(CompanionException("The mail profile is read-only.", 403)))
        assertEquals(0, httpCodeOf(java.io.IOException("connection dropped")))
        assertFalse(queueAfterSendFailure(httpCodeOf(CompanionException("The mail profile is read-only.", 403))))
        assertTrue(queueAfterSendFailure(httpCodeOf(java.io.IOException("offline"))))
    }

    @Test
    fun sinceMergesNewMessagesAndKeepsADifferentChat() {
        val known = listOf(
            ChatMessage("a", "user", "hi"),
            ChatMessage("b", "assistant", "yo"),
            ChatMessage("local-1", "user", "sending"),
        )
        val incoming = listOf(ChatMessage("c", "assistant", "more"))
        val merged = mergeSinceMessages(known, incoming, "b")
        assertEquals(listOf("a", "b", "c"), merged.map { it.id })
        assertEquals(known, applyFlushedMessages("front-desk", "mail", known, merged))
        assertEquals(merged, applyFlushedMessages("front-desk", "front-desk", known, merged))
        assertEquals(known, mergeSinceMessages(known, emptyList(), "b"))
        assertEquals(incoming, mergeSinceMessages(known, incoming, "missing"))
        val full = listOf(ChatMessage("a", "user", "hi"), ChatMessage("b", "assistant", "yo"), ChatMessage("c", "assistant", "more"))
        assertEquals(full, mergeSinceMessages(known, full, "b"))
        assertEquals("/api/messages?slug=front-desk", messagesQuery("front-desk", null))
        assertEquals("/api/messages?slug=front-desk", messagesQuery("front-desk", "local-1"))
        assertEquals("/api/messages?slug=front-desk&since=b", messagesQuery("front-desk", "b"))
    }

    @Test
    fun flushedChatDoesNotReplaceADifferentOpenChat() {
        val open = listOf(ChatMessage("1", "user", "hello from the open chat"))
        val flushed = listOf(ChatMessage("2", "assistant", "mail reply"))
        assertEquals(open, applyFlushedMessages("front-desk", "mail", open, flushed))
        assertEquals(flushed, applyFlushedMessages("mail", "mail", open, flushed))
        val state = StreamState(messages = open, streaming = "partial")
        val next = reduceStream(state, "front-desk", "mail", "delta", "mail reply that should stay hidden", "")
        assertEquals(state, next)
        val finished = reduceStream(state, "front-desk", "mail", "done", "mail reply", "asst-mail")
        assertEquals("hello from the open chat", finished.messages.single().text)
        assertEquals("partial", finished.streaming)
    }

    @Test
    fun approvalEventKeepsAnIdThePhoneCanAnswer() {
        val prompt = approvalPrompt("front-desk:req:step", "Shell wants to run. list files")
        assertEquals("front-desk:req:step", prompt?.id)
        assertEquals("Shell wants to run. list files", prompt?.text)
        assertNull(approvalPrompt("  ", "nothing"))
        val state = reduceStream(StreamState(), "front-desk", "front-desk", "approval", "Shell wants to run.", "front-desk:req:step")
        assertEquals("front-desk:req:step", state.approvalId)
        assertEquals("pending", state.messages.single().approvalState)
        assertEquals("approval", state.messages.single().role)
        val hidden = reduceStream(StreamState(messages = listOf(ChatMessage("1", "user", "hi"))), "front-desk", "mail", "approval", "Secret", "mail:1")
        assertEquals("", hidden.approvalId)
        assertEquals("hi", hidden.messages.single().text)
    }

    @Test
    fun questionDraftAndPageRoundTripOnThePhone() {
        val json = JSONObject(
            """{"id":"m1","role":"assistant","text":"Pick one","question":{"prompt":"Which?","options":["A","B"],"picked":""},"page":{"id":"p1","title":"Compare"},"draft":{"channel":"mail","recipients":"a@b.c","subject":"Hi","body":"Hello","state":"pending"},"clarify":{"state":"pending","answer":"","questions":[{"qid":"q0","question":"Name?","choices":["Ann"]}]}}""",
        )
        val message = parseChatMessage(json)
        assertEquals(listOf("A", "B"), message.question?.options)
        assertEquals("p1", message.page?.id)
        assertEquals("pending", message.draft?.state)
        assertEquals("Name?", message.clarify?.questions?.single()?.question)
        val clarify = reduceStream(
            StreamState(),
            "front-desk",
            "front-desk",
            "clarify",
            "Name?",
            "front-desk:req:q",
            payload = JSONObject("""{"questions":[{"qid":"q0","question":"Name?","choices":["Ann"]}]}"""),
        )
        assertEquals("pending", clarify.messages.single().clarify?.state)
        val page = parsePageView(
            JSONObject()
                .put(
                    "page",
                    JSONObject()
                        .put("id", "p1")
                        .put("title", "Compare")
                        .put("body", "Hi")
                        .put(
                            "document",
                            JSONObject()
                                .put("title", "Compare")
                                .put(
                                    "sections",
                                    org.json.JSONArray().put(
                                        JSONObject()
                                            .put("type", "table")
                                            .put("columns", org.json.JSONArray().put("A").put("B"))
                                            .put("rows", org.json.JSONArray().put(org.json.JSONArray().put("1").put("2"))),
                                    ),
                                ),
                        ),
                ),
        )
        assertEquals("Compare", page.title)
        assertEquals(1, page.sections.size)
    }

    @Test
    fun keystoreInvalidationRecreatesTheStoreOnce() {
        var creates = 0
        var resets = 0
        val opened = openOrRecover(
            create = {
                creates += 1
                if (creates == 1) throw GeneralSecurityException("Keystore invalidated")
                "prefs"
            },
            recover = { resets += 1 },
        )
        assertEquals("prefs", opened)
        assertEquals(1, resets)
        assertEquals(2, creates)
        var again = 0
        assertThrows(GeneralSecurityException::class.java) {
            openOrRecover(
                create = {
                    again += 1
                    throw GeneralSecurityException("still broken")
                },
                recover = {},
            )
        }
        assertEquals(2, again)
    }

    @Test
    fun cleartextStaysOnLoopbackAndTheTailnet() {
        assertTrue(isCgnat("100.64.0.1"))
        assertTrue(isCgnat("100.102.23.124"))
        assertTrue(isCgnat("100.127.255.254"))
        assertFalse(isCgnat("100.63.255.255"))
        assertFalse(isCgnat("100.128.0.1"))
        assertFalse(isCgnat("8.8.8.8"))
        assertFalse(isCgnat("192.168.1.20"))
        assertTrue(cleartextHostAllowed("localhost"))
        assertTrue(cleartextHostAllowed("127.0.0.1"))
        assertTrue(cleartextHostAllowed("100-102-23-124.mybot.localhost"))
        assertTrue(cleartextHostAllowed("elevation-hfc.example.ts.net"))
        assertTrue(cleartextHostAllowed("100.102.23.124"))
        assertFalse(cleartextHostAllowed("example.com"))
        assertFalse(cleartextHostAllowed("192.168.1.20"))
        assertEquals("100.102.23.124", cgnatFromAlias("100-102-23-124.mybot.localhost"))
        assertEquals(
            "http://100-102-23-124.mybot.localhost:18791/api/pair?code=1",
            prepareRequestUrl("http://100.102.23.124:18791/api/pair?code=1"),
        )
        assertEquals(
            "http://elevation-hfc.example.ts.net:18791/",
            prepareRequestUrl("http://elevation-hfc.example.ts.net:18791/"),
        )
        assertEquals("http://127.0.0.1:18791/api/health", prepareRequestUrl("http://127.0.0.1:18791/api/health"))
        assertEquals("https://laptop.tailnet.ts.net/mybot/", prepareRequestUrl("https://laptop.tailnet.ts.net/mybot/"))
        assertThrows(CleartextRefused::class.java) { prepareRequestUrl("http://8.8.8.8/") }
        assertThrows(CleartextRefused::class.java) { prepareRequestUrl("http://192.168.1.20:18791/") }
        assertThrows(CleartextRefused::class.java) { prepareRequestUrl("http://example.com/api/pair") }
    }

    @Test
    fun chatModelCatalogParsesAutoAndConnectedBrains() {
        // Same shape GET /api/models returns in test/mobile.test.ts (connectedGroups).
        val listed = parseChatModelCatalog(
            JSONObject(
                """
                {
                  "slug": "front-desk",
                  "label": "Auto",
                  "choice": { "mode": "auto", "provider": "claude", "model": "claude-opus-4-6" },
                  "groups": [
                    { "id": "claude", "label": "Claude", "connected": true, "connect": "settings", "models": [{ "id": "claude-opus-4-6", "label": "Claude Opus 4.6" }] },
                    { "id": "chatgpt", "label": "ChatGPT", "connected": true, "connect": "settings", "models": [{ "id": "chatgpt", "label": "ChatGPT" }] },
                    { "id": "grok", "label": "Grok Build", "connected": false, "connect": "settings", "models": [{ "id": "grok", "label": "Grok Build" }] },
                    { "id": "nous", "label": "Nous", "connected": true, "connect": "nous", "models": [{ "id": "nous", "label": "Nous" }] },
                    { "id": "ollama", "label": "Ollama", "connected": true, "connect": "ollama", "models": [{ "id": "llama3", "label": "llama3" }] }
                  ]
                }
                """.trimIndent(),
            ),
        )
        assertEquals("front-desk", listed.slug)
        assertEquals("Auto", listed.label)
        assertEquals("auto", listed.choice.mode)
        assertEquals("claude", listed.choice.provider)
        assertEquals("claude-opus-4-6", listed.choice.model)
        assertEquals("Auto", listed.choice.selectionLabel())
        assertEquals(listOf("claude", "chatgpt", "grok", "nous", "ollama"), listed.groups.map { it.id })
        assertTrue(listed.groups.single { it.id == "nous" }.connected)
        assertFalse(listed.groups.single { it.id == "grok" }.connected)
        assertEquals("Claude Opus 4.6", listed.groups[0].models.single().label)
        assertEquals("llama3", listed.groups.single { it.id == "ollama" }.models.single().id)

        val afterPut = parseChatModelCatalog(
            JSONObject(
                """
                {
                  "slug": "front-desk",
                  "label": "Nous",
                  "choice": { "mode": "manual", "provider": "nous", "model": "nous" },
                  "groups": [
                    { "id": "nous", "label": "Nous", "connected": true, "connect": "nous", "models": [{ "id": "nous", "label": "Nous" }] },
                    { "id": "grok", "label": "Grok Build", "connected": false, "connect": "settings", "models": [{ "id": "grok", "label": "Grok Build" }] }
                  ]
                }
                """.trimIndent(),
            ),
        )
        assertEquals("Nous", afterPut.label)
        assertEquals("manual", afterPut.choice.mode)
        assertEquals("nous", afterPut.choice.provider)
        assertEquals("Nous", afterPut.choice.selectionLabel())
        assertTrue(afterPut.groups[0].connected)
        assertFalse(afterPut.groups[1].connected)

        val auto = parseChatModelCatalog(JSONObject("""{"slug":"mail","choice":{"mode":"auto","provider":"claude","model":"claude-opus-4-6"}}"""))
        assertEquals("Auto", auto.choice.selectionLabel())
        assertEquals("Auto", auto.label)
        assertTrue(auto.groups.isEmpty())
    }
}
