package app.mybot.android

import app.mybot.android.data.themeColorsAfterMigration
import org.junit.Assert.assertEquals
import org.junit.Test

/** The same rule as the laptop's themeColorsOnLoad (test/theme-colors.test.ts). */
class ThemeMigrationTest {
    @Test
    fun freshInstallIsCortana() {
        assertEquals("cortana", themeColorsAfterMigration(stored = null, migrated = false, chosen = false))
    }

    @Test
    fun anOlderPhoneOnTheOldDefaultMovesToCortanaOnce() {
        assertEquals("cortana", themeColorsAfterMigration(stored = "mybot", migrated = false, chosen = false))
        assertEquals("cortana", themeColorsAfterMigration(stored = "nonsense", migrated = false, chosen = false))
    }

    @Test
    fun aRealPickIsKept() {
        assertEquals("desktop", themeColorsAfterMigration(stored = "desktop", migrated = false, chosen = false))
        // After the switch, an explicit Elevate OS stays Elevate OS for good.
        assertEquals("mybot", themeColorsAfterMigration(stored = "mybot", migrated = true, chosen = true))
        assertEquals("mybot", themeColorsAfterMigration(stored = "mybot", migrated = false, chosen = true))
        assertEquals("mybot", themeColorsAfterMigration(stored = "mybot", migrated = true, chosen = false))
    }
}
