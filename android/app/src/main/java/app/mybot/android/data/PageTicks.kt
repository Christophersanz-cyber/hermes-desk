package app.mybot.android.data

import org.json.JSONArray
import org.json.JSONObject

/** Same id the desktop assigns when a checklist item was saved without one. */
fun checklistItemId(text: String, index: Int, given: String = ""): String {
    val clean = given.trim()
    if (clean.matches(Regex("^[A-Za-z0-9_-]{1,40}$"))) return clean
    var hash = 2166136261u
    for (ch in text) {
        hash = hash xor ch.code.toUInt()
        hash *= 16777619u
    }
    return "c${index.toString(36)}${hash.toString(36)}"
}

fun checklistCounts(page: PageView): Pair<Int, Int> {
    var done = 0
    var total = 0
    for (section in page.sections) {
        if (section.optString("type") != "checklist") continue
        val items = section.optJSONArray("items") ?: continue
        for (i in 0 until items.length()) {
            val item = items.optJSONObject(i) ?: continue
            total += 1
            if (item.optBoolean("done")) done += 1
        }
    }
    return done to total
}

fun sectionChecklistCount(section: JSONObject): Pair<Int, Int> {
    if (section.optString("type") != "checklist") return 0 to 0
    val items = section.optJSONArray("items") ?: return 0 to 0
    var done = 0
    for (i in 0 until items.length()) {
        if (items.optJSONObject(i)?.optBoolean("done") == true) done += 1
    }
    return done to items.length()
}

private fun copySections(page: PageView, edit: (JSONObject) -> Unit): PageView {
    val sections = page.sections.map { section ->
        val copy = JSONObject(section.toString())
        edit(copy)
        copy
    }
    return page.copy(sections = sections)
}

fun applyPageTick(page: PageView, itemId: String, done: Boolean): PageView {
    return copySections(page) { section ->
        if (section.optString("type") != "checklist") return@copySections
        val items = section.optJSONArray("items") ?: return@copySections
        for (i in 0 until items.length()) {
            val item = items.optJSONObject(i) ?: continue
            val id = checklistItemId(item.optString("text"), i, item.optString("id"))
            if (item.optString("id").isBlank()) item.put("id", id)
            if (id == itemId) item.put("done", done)
        }
    }
}

fun clearPageTicks(page: PageView): PageView {
    return copySections(page) { section ->
        if (section.optString("type") != "checklist") return@copySections
        val items = section.optJSONArray("items") ?: return@copySections
        for (i in 0 until items.length()) {
            items.optJSONObject(i)?.put("done", false)
        }
    }
}

/** Last write wins for the same item. Chat messages stay in order beside the ticks. */
fun enqueuePageTick(queue: List<QueuedMessage>, pageId: String, itemId: String, done: Boolean, now: Long): List<QueuedMessage> {
    val rest = queue.filterNot { it.kind == "page-check" && it.pageId == pageId && it.itemId == itemId }
    return rest + QueuedMessage(
        id = "tick-$pageId-$itemId-$now",
        slug = "",
        text = "",
        createdAt = now,
        kind = "page-check",
        pageId = pageId,
        itemId = itemId,
        done = done,
    )
}

fun enqueuePageClear(queue: List<QueuedMessage>, pageId: String, now: Long): List<QueuedMessage> {
    val rest = queue.filterNot { (it.kind == "page-check" || it.kind == "page-clear") && it.pageId == pageId }
    return rest + QueuedMessage(
        id = "clear-$pageId-$now",
        slug = "",
        text = "",
        createdAt = now,
        kind = "page-clear",
        pageId = pageId,
    )
}

/** Replay queued ticks onto a freshly fetched page so an in-flight tick is not lost. */
fun withQueuedTicks(page: PageView, queue: List<QueuedMessage>): PageView {
    var next = page
    for (item in queue) {
        if (item.pageId != page.id) continue
        next = when (item.kind) {
            "page-clear" -> clearPageTicks(next)
            "page-check" -> applyPageTick(next, item.itemId, item.done)
            else -> next
        }
    }
    return next
}

fun checklistItems(section: JSONObject): List<Triple<String, String, Boolean>> {
    val items = section.optJSONArray("items") ?: JSONArray()
    return (0 until items.length()).mapNotNull { index ->
        val item = items.optJSONObject(index) ?: return@mapNotNull null
        val text = item.optString("text")
        val id = checklistItemId(text, index, item.optString("id"))
        Triple(id, text, item.optBoolean("done"))
    }
}
