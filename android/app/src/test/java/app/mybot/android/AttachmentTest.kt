package app.mybot.android

import app.mybot.android.data.ATTACHMENT_LIMIT_TEXT
import app.mybot.android.data.ATTACHMENT_MAX_BYTES
import app.mybot.android.data.ATTACHMENT_OFFLINE
import app.mybot.android.data.ATTACHMENT_TYPE
import app.mybot.android.data.PDF_MAX_BYTES
import app.mybot.android.data.attachmentByteLimit
import app.mybot.android.data.ChatAttachment
import app.mybot.android.data.attachmentFileName
import app.mybot.android.data.attachmentTooLarge
import app.mybot.android.data.formatAttachmentSize
import app.mybot.android.data.parseAttachments
import app.mybot.android.data.attachmentMime
import app.mybot.android.data.attachmentQuery
import app.mybot.android.data.isImageName
import app.mybot.android.data.shareFileName
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class AttachmentTest {
    @Test
    fun namesAndSizesMatchTheDesktopLimit() {
        assertEquals("FAKE-invoice.pdf", attachmentFileName("FAKE-invoice.pdf", "application/pdf"))
        assertEquals("FAKE-referral.docx", attachmentFileName("Download/FAKE-referral.docx", null))
        assertEquals("photo.jpg", attachmentFileName(null, "image/jpeg"))
        assertEquals("sheet.xlsx", attachmentFileName("sheet", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"))
        assertEquals("", attachmentFileName("notes.exe", "application/octet-stream"))
        assertEquals("", attachmentFileName(".env", "text/plain"))
        assertEquals("18 KB", formatAttachmentSize(18432))
        assertEquals("3.8 MB", formatAttachmentSize(4_000_000))
        assertEquals("FAKE-invoice.pdf is too large. $ATTACHMENT_LIMIT_TEXT", attachmentTooLarge("FAKE-invoice.pdf"))
        assertTrue(attachmentTooLarge("../secret").startsWith("That file is too large."))
        assertTrue(ATTACHMENT_OFFLINE.contains("offline"))
        assertTrue(ATTACHMENT_TYPE.contains("PDF"))
        assertEquals(PDF_MAX_BYTES, attachmentByteLimit("recipe.pdf"))
        assertEquals(ATTACHMENT_MAX_BYTES, attachmentByteLimit("notes.txt"))
        assertTrue(PDF_MAX_BYTES > ATTACHMENT_MAX_BYTES)
    }

    @Test
    fun messagesKeepTheNameAndSizeAndDropAnyPath() {
        val array = JSONArray()
            .put(JSONObject().put("name", "FAKE-invoice.pdf").put("bytes", 18432).put("path", "/secret/FAKE-invoice.pdf"))
            .put(JSONObject().put("name", "  "))
        val files = parseAttachments(array)
        assertEquals(listOf(ChatAttachment("FAKE-invoice.pdf", 18432)), files)
        assertTrue(files.none { it.name.contains("/") })
    }

    @Test
    fun replyFilesCarryImageAndServedFlags() {
        val array = JSONArray()
            .put(JSONObject().put("name", "test.png").put("bytes", 2048).put("image", true).put("served", true))
            .put(JSONObject().put("name", "old.jpg").put("bytes", 10))
        val files = parseAttachments(array)
        assertEquals(ChatAttachment("test.png", 2048, image = true, served = true), files[0])
        // An older computer sends no flags: the image kind comes from the name, and nothing is served.
        assertEquals(ChatAttachment("old.jpg", 10, image = true, served = false), files[1])
        assertTrue(isImageName("A.WEBP"))
        assertEquals(false, isImageName("scan.heic"))
        assertEquals("/api/attachment?slug=hermes&id=reply+1&index=0", attachmentQuery("hermes", "reply 1", 0))
        assertEquals("test image_.png", shareFileName("../test image?.png"))
        assertEquals("file", shareFileName("..."))
        assertEquals("image/png", attachmentMime("x.png"))
        assertEquals("application/octet-stream", attachmentMime("x.bin"))
    }
}
