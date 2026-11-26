package app.mybot.android.data

fun reconnectDelayMs(attempt: Int): Long {
    val steps = longArrayOf(1_000, 2_000, 4_000, 8_000, 15_000, 30_000)
    if (attempt <= 0) return steps.first()
    return steps[minOf(attempt, steps.lastIndex)]
}
