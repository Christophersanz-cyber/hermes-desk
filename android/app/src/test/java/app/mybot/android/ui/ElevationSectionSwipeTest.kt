package app.mybot.android.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class ElevationSectionSwipeTest {
    private val width = 360f
    private val edge = 32f
    private val min = 72f

    private fun decide(
        dx: Float,
        dy: Float = 0f,
        startX: Float = 180f,
        startedOnBlocked: Boolean = false,
        childConsumed: Boolean = false,
    ) = elevationSwipeDecision(
        dx = dx,
        dy = dy,
        startX = startX,
        width = width,
        edgePx = edge,
        minDistancePx = min,
        startedOnBlocked = startedOnBlocked,
        childConsumed = childConsumed,
    )

    @Test
    fun swipeLeftMovesToTheNextSectionAndSwipeRightMovesBack() {
        assertEquals(ElevationSwipeNav.Next, decide(dx = -120f))
        assertEquals(ElevationSwipeNav.Previous, decide(dx = 120f))
    }

    @Test
    fun firstAndLastSectionsDoNotWrap() {
        assertEquals(0, elevationSectionStep(0, 6, ElevationSwipeNav.Previous))
        assertEquals(1, elevationSectionStep(0, 6, ElevationSwipeNav.Next))
        assertEquals(5, elevationSectionStep(5, 6, ElevationSwipeNav.Next))
        assertEquals(4, elevationSectionStep(5, 6, ElevationSwipeNav.Previous))
        assertEquals(ELEVATION_DETAIL_SECTIONS, listOf("Overview", "Checklist", "Documents", "Questions", "Approvals", "Halo"))
    }

    @Test
    fun verticalScrollShortMovesAndEdgeStartsStayPut() {
        assertEquals(ElevationSwipeNav.Stay, decide(dx = -40f, dy = -8f))
        assertEquals(ElevationSwipeNav.Stay, decide(dx = -90f, dy = -100f))
        assertEquals(ElevationSwipeNav.Stay, decide(dx = -120f, startX = 12f))
        assertEquals(ElevationSwipeNav.Stay, decide(dx = 120f, startX = 350f))
    }

    @Test
    fun textFieldsAndNestedScrollersKeepTheGesture() {
        assertEquals(ElevationSwipeNav.Stay, decide(dx = -120f, startedOnBlocked = true))
        assertEquals(ElevationSwipeNav.Stay, decide(dx = -120f, childConsumed = true))
    }
}
