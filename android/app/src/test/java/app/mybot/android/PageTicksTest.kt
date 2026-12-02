package app.mybot.android

import app.mybot.android.data.PageView
import app.mybot.android.data.QueuedMessage
import app.mybot.android.data.applyPageTick
import app.mybot.android.data.checklistItemId
import app.mybot.android.data.enqueuePageClear
import app.mybot.android.data.enqueuePageTick
import app.mybot.android.data.parsePageView
import app.mybot.android.data.withQueuedTicks
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PageTicksTest {
    @Test
    fun parseKeepsItemIdsAndUpdatedAt() {
        val page = parsePageView(
            JSONObject().put(
                "page",
                JSONObject()
                    .put("id", "page-1234")
                    .put("title", "Publix")
                    .put("body", "")
                    .put("updatedAt", "2026-12-02T00:00:00.000Z")
                    .put(
                        "document",
                        JSONObject()
                            .put("title", "Publix")
                            .put(
                                "sections",
                                JSONArray().put(
                                    JSONObject()
                                        .put("type", "checklist")
                                        .put("title", "Produce")
                                        .put(
                                            "items",
                                            JSONArray().put(JSONObject().put("id", "kale").put("text", "kale").put("done", true)),
                                        ),
                                ),
                            ),
                    ),
            ),
        )
        assertEquals("2026-12-02T00:00:00.000Z", page.updatedAt)
        val item = page.sections.single().optJSONArray("items")!!.optJSONObject(0)!!
        assertEquals("kale", item.optString("id"))
        assertTrue(item.optBoolean("done"))
    }

    @Test
    fun queuedTicksReplayAndTheLastWriteWins() {
        val milk = checklistItemId("milk", 1, "")
        assertTrue(milk.startsWith("c1"))
        assertEquals("given-id", checklistItemId("milk", 1, "given-id"))
        var queue = enqueuePageTick(emptyList(), "page-1234", "kale", true, 1)
        queue = enqueuePageTick(queue, "page-1234", "kale", false, 2)
        assertEquals(1, queue.size)
        assertFalse(queue.single().done)
        queue = enqueuePageTick(queue, "page-1234", milk, true, 3)
        val chat = QueuedMessage("chat-1", "front-desk", "hello", 4)
        queue = listOf(chat) + queue
        queue = enqueuePageClear(queue, "page-1234", 5)
        assertEquals(listOf("chat", "page-clear"), queue.map { it.kind })

        val items = JSONArray()
            .put(JSONObject().put("id", "kale").put("text", "kale").put("done", false))
            .put(JSONObject().put("text", "milk").put("done", false))
        val section = JSONObject().put("type", "checklist").put("items", items)
        val page = PageView("page-1234", "Publix", "", listOf(section))
        val merged = withQueuedTicks(
            page,
            listOf(QueuedMessage("t", "", "", 1, kind = "page-check", pageId = "page-1234", itemId = "kale", done = true)),
        )
        val stored = merged.sections.single().optJSONArray("items")!!
        assertTrue(stored.optJSONObject(0)!!.optBoolean("done"))
        assertFalse(stored.optJSONObject(1)!!.optBoolean("done"))
        val cleared = applyPageTick(merged, "kale", false)
        assertFalse(cleared.sections.single().optJSONArray("items")!!.optJSONObject(0)!!.optBoolean("done"))
    }
}
