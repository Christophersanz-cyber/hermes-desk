package app.mybot.android.sms

import org.json.JSONObject

/** One request from the brain: `{type:"tool_call", id, tool, args}`. */
data class ToolCall(val id: String, val tool: String, val args: JSONObject)

/** The poll answer is `{calls:[...]}`. Anything that is not a well formed tool_call is skipped. */
fun parseToolCalls(body: JSONObject): List<ToolCall> {
    val array = body.optJSONArray("calls") ?: return emptyList()
    return buildList {
        for (i in 0 until array.length()) {
            val item = array.optJSONObject(i) ?: continue
            if (item.optString("type") != "tool_call") continue
            val id = item.optString("id")
            val tool = item.optString("tool")
            if (id.isBlank() || tool.isBlank()) continue
            add(ToolCall(id, tool, item.optJSONObject("args") ?: JSONObject()))
        }
    }
}

/** What the phone posts back: `{type:"tool_result", id, result}`. */
fun toolResultBody(id: String, result: JSONObject): JSONObject =
    JSONObject().put("type", "tool_result").put("id", id).put("result", result)
