package app.mybot.android.ui

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.changedToUp
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChange
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.unit.dp
import kotlin.math.abs
import kotlin.math.hypot

internal enum class ElevationSwipeNav { Stay, Next, Previous }

/** Workspace engagement sections, in the same order as the tappable tab strip. */
internal val ELEVATION_DETAIL_SECTIONS = listOf(
    "Overview",
    "Checklist",
    "Documents",
    "Questions",
    "Approvals",
    "Halo",
)

internal const val ELEVATION_SWIPE_EDGE_DP = 32f
internal const val ELEVATION_SWIPE_MIN_DP = 72f
internal const val ELEVATION_SWIPE_AXIS_RATIO = 1.25f

/**
 * Decide whether a finished pointer gesture should change workspace sections.
 * Horizontal swipes that start on the screen edge, a text field, or a nested
 * scroller stay put so back, typing, and table/tab scrolling keep working.
 */
internal fun elevationSwipeDecision(
    dx: Float,
    dy: Float,
    startX: Float,
    width: Float,
    edgePx: Float,
    minDistancePx: Float,
    startedOnBlocked: Boolean,
    childConsumed: Boolean,
): ElevationSwipeNav {
    if (startedOnBlocked || childConsumed) return ElevationSwipeNav.Stay
    if (width <= 0f) return ElevationSwipeNav.Stay
    if (startX <= edgePx || startX >= width - edgePx) return ElevationSwipeNav.Stay
    if (abs(dx) < minDistancePx) return ElevationSwipeNav.Stay
    if (abs(dx) < abs(dy) * ELEVATION_SWIPE_AXIS_RATIO) return ElevationSwipeNav.Stay
    return if (dx < 0f) ElevationSwipeNav.Next else ElevationSwipeNav.Previous
}

internal fun elevationSectionStep(index: Int, count: Int, nav: ElevationSwipeNav): Int {
    if (count <= 0) return 0
    val current = index.coerceIn(0, count - 1)
    return when (nav) {
        ElevationSwipeNav.Next -> (current + 1).coerceAtMost(count - 1)
        ElevationSwipeNav.Previous -> (current - 1).coerceAtLeast(0)
        ElevationSwipeNav.Stay -> current
    }
}

internal class ElevationSwipeGuard {
    var container: LayoutCoordinates? = null
    private val blocked = mutableStateMapOf<String, Rect>()

    fun setBlocked(key: String, coordinates: LayoutCoordinates) {
        val root = container ?: return
        if (!root.isAttached || !coordinates.isAttached) return
        blocked[key] = root.localBoundingBoxOf(coordinates, clipBounds = false)
    }

    fun clearBlocked(key: String) {
        blocked.remove(key)
    }

    fun isBlocked(local: Offset): Boolean = blocked.values.any { it.contains(local) }
}

internal fun Modifier.elevationSectionSwipe(
    enabled: Boolean,
    sectionKey: String,
    guard: ElevationSwipeGuard,
    onSwipe: (ElevationSwipeNav) -> Unit,
): Modifier = pointerInput(enabled, sectionKey) {
    if (!enabled) return@pointerInput
    val edgePx = ELEVATION_SWIPE_EDGE_DP.dp.toPx()
    val minDistancePx = ELEVATION_SWIPE_MIN_DP.dp.toPx()
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        val start = down.position
        val width = size.width.toFloat()
        val blockedStart = guard.isBlocked(start)
        val edgeStart = start.x <= edgePx || start.x >= width - edgePx
        if (blockedStart || edgeStart) {
            waitForUpOrCancellation()
            return@awaitEachGesture
        }
        var total = Offset.Zero
        var childConsumed = false
        var axis: Boolean? = null
        while (true) {
            val event = awaitPointerEvent(PointerEventPass.Main)
            val change = event.changes.firstOrNull { it.id == down.id } ?: break
            if (change.isConsumed) childConsumed = true
            val delta = change.positionChange()
            total += delta
            if (axis == null && hypot(total.x, total.y) > viewConfiguration.touchSlop) {
                axis = abs(total.x) > abs(total.y) * ELEVATION_SWIPE_AXIS_RATIO && !childConsumed
            }
            if (axis == true) change.consume()
            if (!change.pressed || change.changedToUp()) {
                val nav = elevationSwipeDecision(
                    dx = total.x,
                    dy = total.y,
                    startX = start.x,
                    width = width,
                    edgePx = edgePx,
                    minDistancePx = minDistancePx,
                    startedOnBlocked = blockedStart,
                    childConsumed = childConsumed && axis != true,
                )
                if (nav != ElevationSwipeNav.Stay) {
                    change.consume()
                    onSwipe(nav)
                }
                break
            }
        }
    }
}
