package app.mybot.android

import app.mybot.android.ui.isNearLatest
import app.mybot.android.ui.latestMessageIndex
import app.mybot.android.ui.shouldPinToLatest
import app.mybot.android.ui.shouldScrollToLatest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ChatScrollTest {
    @Test
    fun jumpsWhenEnteringALoadedBot() {
        assertTrue(shouldScrollToLatest(null, "mail", loaded = true))
        assertTrue(shouldScrollToLatest("front-desk", "mail", loaded = true))
        assertFalse(shouldScrollToLatest("mail", "mail", loaded = true))
        assertFalse(shouldScrollToLatest(null, "mail", loaded = false))
        assertFalse(shouldScrollToLatest("mail", null, loaded = true))
        assertFalse(shouldScrollToLatest(null, "", loaded = true))
        assertFalse(shouldScrollToLatest(null, "   ", loaded = true))
    }

    @Test
    fun latestRowIsIndexZeroInAReverseLayoutList() {
        assertEquals(-1, latestMessageIndex(0, false))
        assertEquals(0, latestMessageIndex(1, false))
        assertEquals(0, latestMessageIndex(40, false))
        assertEquals(0, latestMessageIndex(40, true))
        assertEquals(0, latestMessageIndex(0, true))
    }

    @Test
    fun pinsToLatestOnlyOnTheSameVisitWhenAlreadyNearTheBottom() {
        assertTrue(shouldPinToLatest(sameVisit = true, nearBottom = true, loaded = true))
        assertFalse(shouldPinToLatest(sameVisit = true, nearBottom = false, loaded = true))
        assertFalse(shouldPinToLatest(sameVisit = false, nearBottom = true, loaded = true))
        assertFalse(shouldPinToLatest(sameVisit = true, nearBottom = true, loaded = false))
        assertTrue(isNearLatest(0))
        assertTrue(isNearLatest(1))
        assertFalse(isNearLatest(2))
        assertFalse(isNearLatest(18))
    }
}
