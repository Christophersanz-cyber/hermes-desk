package app.mybot.android.data

import org.json.JSONArray
import org.json.JSONObject

data class ElevationStatus(
    val available: Boolean,
    val signedIn: Boolean,
    val detail: String,
)

data class ElevationKpis(
    val activeEngagements: Int,
    val pipelineValue: Double,
    val newPortalUploads: Int,
    val awaitingApproval: Int,
    val note: String,
)

data class ElevationEngagementRow(
    val id: String,
    val name: String,
    val stage: String,
    val value: String,
    val nextStep: String,
)

data class ElevationChecklistRow(
    val id: String,
    val title: String,
    val group: String,
    val status: String,
)

data class ElevationDocumentRow(
    val id: String,
    val name: String,
    val folder: String,
    val sizeLabel: String,
)

data class ElevationApprovalRow(
    val id: String,
    val gateName: String,
    val stageName: String,
    val status: String,
)

data class ElevationCommandCenter(
    val kpis: ElevationKpis,
    val engagements: List<ElevationEngagementRow>,
)

data class ElevationEngagementDetail(
    val id: String,
    val name: String,
    val stage: String,
    val value: String,
    val summary: String,
    val clientName: String,
    val closingLine: String,
    val nextStep: String,
)

fun parseElevationStatus(root: JSONObject?): ElevationStatus {
    val json = root ?: JSONObject()
    return ElevationStatus(
        available = json.optBoolean("available", false),
        signedIn = json.optBoolean("signedIn", false),
        detail = json.optString("detail").ifBlank { "Elevation HFC status unknown." },
    )
}

private fun moneyLabel(raw: Double): String = when {
    raw >= 1_000_000 -> "$" + String.format("%.2fM", raw / 1_000_000)
    raw >= 1_000 -> "$" + String.format("%.0fK", raw / 1_000)
    else -> "$" + String.format("%.0f", raw)
}

private fun engagementRows(array: JSONArray?): List<ElevationEngagementRow> = buildList {
    val rows = array ?: return@buildList
    for (i in 0 until rows.length()) {
        val item = rows.optJSONObject(i) ?: continue
        val value = if (item.has("value") && !item.isNull("value")) item.optDouble("value") else Double.NaN
        add(
            ElevationEngagementRow(
                id = item.optString("id"),
                name = item.optString("name"),
                stage = item.optString("stage"),
                value = if (value.isNaN()) "—" else moneyLabel(value),
                nextStep = item.optString("nextStep").ifBlank { "—" },
            ),
        )
    }
}

fun parseElevationCommandCenter(json: JSONObject): ElevationCommandCenter? {
    if (!json.optBoolean("ok", false)) return null
    val data = json.optJSONObject("data") ?: return null
    val kpis = data.optJSONObject("kpis") ?: JSONObject()
    return ElevationCommandCenter(
        kpis = ElevationKpis(
            activeEngagements = kpis.optInt("activeEngagements"),
            pipelineValue = kpis.optDouble("pipelineValue"),
            newPortalUploads = kpis.optInt("newPortalUploads"),
            awaitingApproval = kpis.optInt("awaitingApproval"),
            note = kpis.optString("activeEngagementsNote"),
        ),
        engagements = engagementRows(data.optJSONArray("engagements")),
    )
}

fun parseElevationEngagements(json: JSONObject): List<ElevationEngagementRow> {
    if (!json.optBoolean("ok", false)) return emptyList()
    return engagementRows(json.optJSONArray("data"))
}

fun parseElevationEngagementDetail(json: JSONObject): ElevationEngagementDetail? {
    if (!json.optBoolean("ok", false)) return null
    val item = json.optJSONObject("data") ?: return null
    val value = if (item.has("value") && !item.isNull("value")) item.optDouble("value") else Double.NaN
    val closing = buildString {
        append(item.optString("closingDate").ifBlank { "Not set" })
        append(" (")
        append(item.optString("closingStatus").ifBlank { "—" })
        append(")")
    }
    return ElevationEngagementDetail(
        id = item.optString("id"),
        name = item.optString("name"),
        stage = item.optString("stage"),
        value = if (value.isNaN()) "—" else moneyLabel(value),
        summary = item.optString("summary"),
        clientName = item.optString("clientName"),
        closingLine = closing,
        nextStep = item.optString("nextStep"),
    )
}

fun parseChecklist(json: JSONObject): List<ElevationChecklistRow> = buildList {
    if (!json.optBoolean("ok", false)) return@buildList
    val rows = json.optJSONArray("data") ?: return@buildList
    for (i in 0 until rows.length()) {
        val item = rows.optJSONObject(i) ?: continue
        add(
            ElevationChecklistRow(
                id = item.optString("id"),
                title = item.optString("title"),
                group = item.optString("group"),
                status = item.optString("status"),
            ),
        )
    }
}

fun parseDocuments(json: JSONObject): List<ElevationDocumentRow> = buildList {
    if (!json.optBoolean("ok", false)) return@buildList
    val rows = json.optJSONArray("data") ?: return@buildList
    for (i in 0 until rows.length()) {
        val item = rows.optJSONObject(i) ?: continue
        val bytes = item.optLong("byteSize")
        val sizeLabel = if (bytes > 0) "${bytes / 1024} KB" else "—"
        add(
            ElevationDocumentRow(
                id = item.optString("id"),
                name = item.optString("name"),
                folder = item.optString("folder"),
                sizeLabel = sizeLabel,
            ),
        )
    }
}

fun parseApprovals(json: JSONObject): List<ElevationApprovalRow> = buildList {
    if (!json.optBoolean("ok", false)) return@buildList
    val rows = json.optJSONArray("data") ?: return@buildList
    for (i in 0 until rows.length()) {
        val item = rows.optJSONObject(i) ?: continue
        add(
            ElevationApprovalRow(
                id = item.optString("id"),
                gateName = item.optString("gateName"),
                stageName = item.optString("stageName"),
                status = item.optString("status"),
            ),
        )
    }
}
