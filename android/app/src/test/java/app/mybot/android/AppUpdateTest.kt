package app.mybot.android

import app.mybot.android.data.AppVersion
import app.mybot.android.data.AVAILABLE_DETAIL
import app.mybot.android.data.NO_APK_DETAIL
import app.mybot.android.data.ReleaseAsset
import app.mybot.android.data.UNKNOWN_APPS_DETAIL
import app.mybot.android.data.UP_TO_DATE_DETAIL
import app.mybot.android.data.UPDATE_CHECK_INTERVAL_MS
import app.mybot.android.data.compareVersionNames
import app.mybot.android.data.evaluateRelease
import app.mybot.android.data.githubLatestRequest
import app.mybot.android.data.isNewer
import app.mybot.android.data.isReleaseDownload
import app.mybot.android.data.looksLikeZip
import app.mybot.android.data.parseGithubRelease
import app.mybot.android.data.resolveAndroidVersion
import app.mybot.android.data.selectApkAsset
import app.mybot.android.data.shouldAutoCheck
import app.mybot.android.data.updateBannerText
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class AppUpdateTest {
    private val apkUrl = "https://github.com/Christophersanz-cyber/hermes-desk/releases/download/v0.11.4/MyBot-1.0.7.apk"
    private val jsonUrl = "https://github.com/Christophersanz-cyber/hermes-desk/releases/download/v0.11.4/version.json"
    private val versionJson = """{"versionName":"1.0.11","versionCode":12,"desktop":"0.11.4"}"""

    @Test
    fun comparesVersionNamesNumericallyAndTrustsVersionCode() {
        assertTrue(compareVersionNames("1.0.11", "1.0.10") > 0)
        assertEquals(0, compareVersionNames("1.0.11", "v1.0.11"))
        assertEquals(0, compareVersionNames("1.0", "1.0.0"))
        assertTrue(compareVersionNames("1.10.0", "1.9.9") > 0)
        assertTrue(compareVersionNames("1.0.9", "1.0.10") < 0)
        assertTrue(isNewer(AppVersion("1.0.11", 12), "1.0.10", 11))
        assertFalse(isNewer(AppVersion("1.0.11", 12), "1.0.11", 12))
        assertFalse(isNewer(AppVersion("9.9.9", 11), "1.0.10", 12))
        assertTrue(isNewer(AppVersion("1.0.10", 13), "1.0.11", 12))
        assertTrue(isNewer(AppVersion("1.0.12", null), "1.0.11", 12))
        assertFalse(isNewer(AppVersion("1.0.11", null), "1.0.11", 12))
        assertFalse(isNewer(AppVersion("0.11.4", null), "1.0.10", 11))
    }

    @Test
    fun selectsTheApkAndIgnoresItsFileName() {
        val assets = listOf(
            ReleaseAsset("latest.yml", "https://github.com/Christophersanz-cyber/hermes-desk/releases/download/v0.11.4/latest.yml"),
            ReleaseAsset("MyBot-0.11.4-win-x64-setup.exe", "https://github.com/Christophersanz-cyber/hermes-desk/releases/download/v0.11.4/MyBot-0.11.4-win-x64-setup.exe"),
            ReleaseAsset("app-debug.apk", "https://github.com/Christophersanz-cyber/hermes-desk/releases/download/v0.11.4/app-debug.apk"),
            ReleaseAsset("MyBot-1.0.7.apk", apkUrl),
            ReleaseAsset("version.json", jsonUrl),
            ReleaseAsset("evil.apk", "https://evil.example/MyBot-9.0.0.apk"),
        )
        assertEquals("MyBot-1.0.7.apk", selectApkAsset(assets)?.name)
        assertEquals(apkUrl, selectApkAsset(assets)?.url)
        assertNull(selectApkAsset(listOf(ReleaseAsset("notes.txt", apkUrl))))
        assertFalse(isReleaseDownload("https://evil.example/app.apk"))
        assertFalse(isReleaseDownload("http://github.com/Christophersanz-cyber/hermes-desk/releases/download/v0.11.4/app.apk"))

        val fromJson = resolveAndroidVersion("v0.11.4", "My Bot 0.11.4", versionJson)
        assertEquals(AppVersion("1.0.11", 12), fromJson)
        assertTrue(isNewer(fromJson!!, "1.0.10", 11))
        assertFalse(isNewer(AppVersion("1.0.7", null), "1.0.10", 11))

        val fromBody = resolveAndroidVersion("v0.11.4", "My Bot 0.11.4\n\nAndroid 1.0.11 (12)\n", null)
        assertEquals(AppVersion("1.0.11", 12), fromBody)
        val fromTag = resolveAndroidVersion("v1.0.12", "My Bot 1.0.12", null)
        assertEquals(AppVersion("1.0.12", null), fromTag)
        assertEquals(AppVersion("0.11.4", null), resolveAndroidVersion("v0.11.4", "My Bot 0.11.4", "not json"))
    }

    @Test
    fun offersTheReleaseApkOnlyWhenTheParsedVersionIsNewer() {
        val release = """
            {"tag_name":"v0.11.4","draft":false,"prerelease":false,"body":"My Bot 0.11.4\n\nFixes the installer.\n\nAndroid 1.0.11 (12)","assets":[
              {"name":"MyBot-1.0.7.apk","browser_download_url":"$apkUrl"},
              {"name":"version.json","browser_download_url":"$jsonUrl"},
              {"name":"MyBot-0.11.4-win-x64-setup.exe","browser_download_url":"https://github.com/Christophersanz-cyber/hermes-desk/releases/download/v0.11.4/MyBot-0.11.4-win-x64-setup.exe"}
            ]}
        """.trimIndent()
        val parsed = parseGithubRelease(release)
        assertEquals("MyBot-1.0.7.apk", parsed?.apk?.name)
        assertEquals("Fixes the installer.", parsed?.notes)
        val available = evaluateRelease(release, versionJson, "1.0.10", 11)
        assertEquals("available", available.phase)
        assertEquals("1.0.11", available.latestName)
        assertEquals(12, available.latestCode)
        assertEquals(apkUrl, available.apkUrl)
        assertEquals(AVAILABLE_DETAIL, available.detail)
        assertEquals("Fixes the installer.", available.notes)
        val same = evaluateRelease(release, versionJson, "1.0.11", 12)
        assertEquals("current", same.phase)
        assertEquals(UP_TO_DATE_DETAIL, same.detail)
        val windowsOnly = release.replace(apkUrl, "https://evil.example/app.apk")
        assertEquals(NO_APK_DETAIL, evaluateRelease(windowsOnly, versionJson, "1.0.10", 11).detail)
        assertEquals("Update available", updateBannerText("available", null))
        assertEquals("Downloading 40%.", updateBannerText("downloading", 40))
        assertNull(updateBannerText("current", null))
    }

    @Test
    fun checksAtMostOnceADayAndNeverSendsAToken() {
        assertEquals(24L * 60L * 60L * 1000L, UPDATE_CHECK_INTERVAL_MS)
        assertTrue(shouldAutoCheck(0L, 5_000L))
        assertFalse(shouldAutoCheck(1_000L, 1_000L + UPDATE_CHECK_INTERVAL_MS - 1))
        assertTrue(shouldAutoCheck(1_000L, 1_000L + UPDATE_CHECK_INTERVAL_MS))
        val request = githubLatestRequest()
        assertNull(request.header("Authorization"))
        assertEquals("https://api.github.com/repos/Christophersanz-cyber/hermes-desk/releases/latest", request.url.toString())
        assertEquals("MyBot-Android", request.header("User-Agent"))
        assertTrue(looksLikeZip(byteArrayOf(0x50, 0x4B, 0x03, 0x04)))
        assertFalse(looksLikeZip(byteArrayOf(0x3C, 0x68)))
        assertTrue(UNKNOWN_APPS_DETAIL.contains("Allow from this source"))
        assertTrue(UNKNOWN_APPS_DETAIL.contains("unknown apps"))
    }
}
