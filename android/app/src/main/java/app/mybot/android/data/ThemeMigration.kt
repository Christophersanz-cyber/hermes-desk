package app.mybot.android.data

/**
 * The colour set to use after the 1.2.0 switch to Cortana (same rule as the laptop's settings.ts).
 * [stored] is the saved id or null, [migrated] whether this phone already went through the switch,
 * [chosen] whether the owner picked a set in Settings. Before 1.2.0 only "mybot" was the default,
 * so "desktop" or "cortana" stored then was a real pick and stays.
 */
fun themeColorsAfterMigration(stored: String?, migrated: Boolean, chosen: Boolean): String {
    val clean: String? = when (stored) {
        "mybot" -> "mybot"
        "desktop" -> "desktop"
        "cortana" -> "cortana"
        else -> null
    }
    if (migrated || chosen) return clean ?: "cortana"
    return when (clean) {
        "desktop" -> "desktop"
        else -> "cortana"
    }
}
