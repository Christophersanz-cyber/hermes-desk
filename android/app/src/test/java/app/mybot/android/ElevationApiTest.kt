package app.mybot.android

import app.mybot.android.data.parseElevationCommandCenter
import app.mybot.android.data.parseElevationQuestions
import app.mybot.android.data.parseElevationStatus
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class ElevationApiTest {
    @Test
    fun parsesElevationStatus() {
        val status = parseElevationStatus(JSONObject().put("available", true).put("signedIn", true).put("detail", "Connected"))
        assertTrue(status.available)
        assertTrue(status.signedIn)
        assertEquals("Connected", status.detail)
    }

    @Test
    fun parsesCommandCenterPayload() {
        val json = JSONObject()
            .put("ok", true)
            .put(
                "data",
                JSONObject()
                    .put("kpis", JSONObject().put("activeEngagements", 3).put("pipelineValue", 1_000_000.0).put("newPortalUploads", 1).put("awaitingApproval", 0).put("activeEngagementsNote", "1 in diligence"))
                    .put(
                        "engagements",
                        org.json.JSONArray()
                            .put(JSONObject().put("id", "e1").put("name", "Acme").put("stage", "LOI").put("value", 500_000).put("nextStep", "Docs")),
                    ),
            )
        val center = parseElevationCommandCenter(json)
        assertEquals(3, center?.kpis?.activeEngagements)
        assertEquals(1, center?.engagements?.size)
        assertEquals("Acme", center?.engagements?.first()?.name)
    }

    @Test
    fun parsesClientQuestionThreads() {
        val json = JSONObject()
            .put("ok", true)
            .put(
                "data",
                org.json.JSONArray().put(
                    JSONObject()
                        .put("id", "q1")
                        .put("dealId", "deal-1")
                        .put("businessName", "Acme HVAC Services")
                        .put("contactName", "Acme Owner LLC")
                        .put("clientEmail", "owner@acmehvac.example")
                        .put("needsReply", true)
                        .put(
                            "messages",
                            org.json.JSONArray().put(
                                JSONObject().put("id", "m1").put("role", "client").put("body", "Example question").put("authorName", "Acme Owner LLC"),
                            ),
                        ),
                ),
            )
        val threads = parseElevationQuestions(json)
        assertEquals(1, threads.size)
        assertEquals("Acme HVAC Services", threads.first().businessName)
        assertTrue(threads.first().needsReply)
        assertEquals("Example question", threads.first().messages.first().body)
    }
}