package app.mybot.android.data

import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.util.concurrent.TimeUnit

/** One automatic check per day. A tap on Check for updates is not limited. */
const val UPDATE_CHECK_INTERVAL_MS = 24L * 60L * 60L * 1000L

const val UPDATE_OWNER = "Christophersanz-cyber"
const val UPDATE_REPO = "hermes-desk"
const val UPDATE_USER_AGENT = "MyBot-Android"

const val NO_RELEASE_DETAIL = "No GitHub Release is published for Elevate OS yet."
const val NETWORK_DETAIL = "Could not reach GitHub to check for a Release."
const val NO_APK_DETAIL = "A newer Android version is published, but this release has no Android package."
const val NO_VERSION_DETAIL = "This release did not include an Android version."
const val UP_TO_DATE_DETAIL = "You're up to date."
const val AVAILABLE_DETAIL = "Update available."
const val CHECKING_DETAIL = "Checking for a newer Elevate OS."
const val READY_DETAIL = "Ready. Install when you want the new version."
const val UNKNOWN_APPS_TITLE = "Allow install from Elevate OS"
const val UNKNOWN_APPS_DETAIL = "Android blocks this update until you allow Elevate OS to install unknown apps. On the next screen, turn on Allow from this source for Elevate OS. Then come back and tap Install."

private const val RELEASES_LATEST = "https://api.github.com/repos/$UPDATE_OWNER/$UPDATE_REPO/releases/latest"
private const val DOWNLOAD_PREFIX = "https://github.com/$UPDATE_OWNER/$UPDATE_REPO/releases/download/"
private const val MAX_APK_BYTES = 200L * 1024L * 1024L

data class ReleaseAsset(val name: String, val url: String)

data class AppVersion(val name: String, val code: Int?)

data class ParsedRelease(
    val tag: String,
    val body: String,
    val apk: ReleaseAsset?,
    val versionJsonUrl: String?,
    val notes: String,
)

data class UpdateEvaluation(
    val phase: String,
    val latestName: String,
    val latestCode: Int?,
    val apkUrl: String,
    val detail: String,
    val notes: String,
)

class UpdateCheckException(message: String) : IOException(message)

fun shouldAutoCheck(lastCheckMs: Long, nowMs: Long, intervalMs: Long = UPDATE_CHECK_INTERVAL_MS): Boolean {
    if (lastCheckMs <= 0L) return true
    return nowMs - lastCheckMs >= intervalMs
}

/** Public releases API. No Authorization header, ever. */
fun githubLatestRequest(): Request = Request.Builder()
    .url(RELEASES_LATEST)
    .header("Accept", "application/vnd.github+json")
    .header("User-Agent", UPDATE_USER_AGENT)
    .header("X-GitHub-Api-Version", "2022-11-28")
    .get()
    .build()

fun isReleaseDownload(url: String): Boolean = url.startsWith(DOWNLOAD_PREFIX) && !url.contains("..")

/**
 * The .apk asset on the release. The file name is not a version: a release can
 * still be called MyBot-1.0.7.apk after the app has moved on.
 */
fun selectApkAsset(assets: List<ReleaseAsset>): ReleaseAsset? {
    val apks = assets.filter { it.name.endsWith(".apk", ignoreCase = true) && isReleaseDownload(it.url) }
    return apks.firstOrNull { !it.name.contains("debug", ignoreCase = true) } ?: apks.firstOrNull()
}

fun selectVersionJsonAsset(assets: List<ReleaseAsset>): ReleaseAsset? =
    assets.firstOrNull { it.name.equals("version.json", ignoreCase = true) && isReleaseDownload(it.url) }

fun versionParts(raw: String): List<Int>? {
    val cleaned = raw.trim().removePrefix("v").removePrefix("V").substringBefore("-").trim()
    if (!Regex("""\d+(\.\d+){1,3}""").matches(cleaned)) return null
    return cleaned.split(".").map { it.toInt() }
}

fun compareVersionNames(left: String, right: String): Int {
    val a = versionParts(left) ?: return 0
    val b = versionParts(right) ?: return 0
    val count = maxOf(a.size, b.size)
    for (index in 0 until count) {
        val diff = a.getOrElse(index) { 0 } - b.getOrElse(index) { 0 }
        if (diff != 0) return diff
    }
    return 0
}

/**
 * versionCode wins when both sides have one. Otherwise compare versionName.
 * Never compare the APK file name.
 */
fun isNewer(latest: AppVersion, currentName: String, currentCode: Int): Boolean {
    val code = latest.code
    if (code != null && currentCode > 0) return code > currentCode
    return compareVersionNames(latest.name, currentName) > 0
}

fun parseVersionJson(text: String?): AppVersion? {
    val raw = text?.trim().orEmpty()
    if (raw.isEmpty() || !raw.startsWith("{")) return null
    val json = runCatching { JSONObject(raw) }.getOrNull() ?: return null
    val name = json.optString("versionName").ifBlank { json.optString("version") }
    if (versionParts(name) == null) return null
    val code = when {
        !json.has("versionCode") || json.isNull("versionCode") -> null
        else -> json.optInt("versionCode", 0).takeIf { it > 0 }
    }
    return AppVersion(versionParts(name)!!.joinToString("."), code)
}

private val androidBody = Regex("""(?i)android\s+v?(\d+\.\d+(?:\.\d+)?)(?:\s*\(\s*(\d+)\s*\))?""")

fun parseAndroidBody(body: String): AppVersion? {
    val match = androidBody.find(body) ?: return null
    val name = versionParts(match.groupValues[1])?.joinToString(".") ?: return null
    val code = match.groupValues[2].toIntOrNull()?.takeIf { it > 0 }
    return AppVersion(name, code)
}

fun parseTagVersion(tag: String): AppVersion? {
    val parts = versionParts(tag) ?: return null
    return AppVersion(parts.joinToString("."), null)
}

/** version.json, then the release body, then the tag. The asset file name is ignored. */
fun resolveAndroidVersion(tag: String, body: String, versionJson: String?): AppVersion? {
    parseVersionJson(versionJson)?.let { return it }
    parseAndroidBody(body)?.let { return it }
    return parseTagVersion(tag)
}

fun updateBannerText(phase: String, percent: Int?): String? = when (phase) {
    "available" -> "Update available"
    "downloading" -> "Downloading ${percent?.coerceIn(0, 100) ?: 0}%."
    "ready" -> "Update ready to install"
    else -> null
}

fun looksLikeZip(header: ByteArray): Boolean =
    header.size >= 2 && header[0] == 0x50.toByte() && header[1] == 0x4B.toByte()

private fun releaseNotes(body: String): String {
    val lines = body.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }
    for (line in lines) {
        if ((line.startsWith("My Bot ", ignoreCase = true) || line.startsWith("Elevate OS ", ignoreCase = true)) && line.length < 40) continue
        if (androidBody.containsMatchIn(line) && line.length < 48) continue
        return line.take(240)
    }
    return ""
}

fun parseGithubRelease(json: String): ParsedRelease? {
    val root = runCatching { JSONObject(json) }.getOrNull() ?: return null
    if (root.optBoolean("draft") || root.optBoolean("prerelease")) return null
    val tag = root.optString("tag_name").trim()
    if (versionParts(tag) == null) return null
    val body = root.optString("body")
    val assets = root.optJSONArray("assets")
    val listed = buildList {
        if (assets == null) return@buildList
        for (index in 0 until assets.length()) {
            val item = assets.optJSONObject(index) ?: continue
            val name = item.optString("name")
            val url = item.optString("browser_download_url")
            if (name.isNotBlank() && url.isNotBlank()) add(ReleaseAsset(name, url))
        }
    }
    val apk = selectApkAsset(listed)
    return ParsedRelease(
        tag = tag,
        body = body,
        apk = apk,
        versionJsonUrl = selectVersionJsonAsset(listed)?.url,
        notes = releaseNotes(body),
    )
}

fun evaluateRelease(releaseJson: String, versionJson: String?, currentName: String, currentCode: Int): UpdateEvaluation {
    val info = parseGithubRelease(releaseJson) ?: return UpdateEvaluation("error", "", null, "", NO_RELEASE_DETAIL, "")
    val version = resolveAndroidVersion(info.tag, info.body, versionJson)
        ?: return UpdateEvaluation("error", "", null, "", NO_VERSION_DETAIL, info.notes)
    if (!isNewer(version, currentName, currentCode)) {
        return UpdateEvaluation("current", version.name, version.code, "", UP_TO_DATE_DETAIL, info.notes)
    }
    val apk = info.apk?.url.orEmpty()
    if (!isReleaseDownload(apk)) {
        return UpdateEvaluation("error", version.name, version.code, "", NO_APK_DETAIL, info.notes)
    }
    return UpdateEvaluation("available", version.name, version.code, apk, AVAILABLE_DETAIL, info.notes)
}

fun explainUpdateStatus(code: Int): String = when (code) {
    404 -> NO_RELEASE_DETAIL
    401, 403 -> "GitHub refused the update check."
    else -> "The check did not finish."
}

/**
 * Reads the latest public GitHub Release and downloads its .apk.
 * This client never sends a token. The repository is public.
 */
class PhoneUpdateClient(
    private val http: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(120, TimeUnit.SECONDS)
        .followRedirects(true)
        .build(),
) {
    fun check(currentName: String, currentCode: Int): UpdateEvaluation {
        val release = getText(githubLatestRequest())
        val parsed = parseGithubRelease(release)
        val versionJson = parsed?.versionJsonUrl?.let { url ->
            if (!isReleaseDownload(url)) null else runCatching { getText(downloadRequest(url)) }.getOrNull()
        }
        return evaluateRelease(release, versionJson, currentName, currentCode)
    }

    fun download(url: String, dest: File, onProgress: (Int) -> Unit) {
        if (!isReleaseDownload(url)) throw UpdateCheckException("That download is not an Elevate OS release.")
        dest.parentFile?.mkdirs()
        val partial = File(dest.parentFile, dest.name + ".part")
        if (partial.exists()) partial.delete()
        try {
            downloadTo(url, partial, onProgress)
        } catch (error: Exception) {
            partial.delete()
            throw error
        }
        val header = ByteArray(2)
        partial.inputStream().use { stream ->
            val n = stream.read(header)
            if (n < 2 || !looksLikeZip(header)) {
                partial.delete()
                throw UpdateCheckException("That file is not an Android package.")
            }
        }
        if (partial.length() < 1024) {
            partial.delete()
            throw UpdateCheckException("The update file was empty.")
        }
        if (dest.exists()) dest.delete()
        if (!partial.renameTo(dest)) {
            partial.delete()
            throw UpdateCheckException("The update could not be saved.")
        }
        onProgress(100)
    }

    private fun downloadTo(url: String, partial: File, onProgress: (Int) -> Unit) {
        http.newCall(downloadRequest(url)).execute().use { response ->
            if (response.code == 404) throw UpdateCheckException(NO_APK_DETAIL)
            if (!response.isSuccessful) throw UpdateCheckException("The update did not download.")
            val body = response.body ?: throw UpdateCheckException("The update did not download.")
            val total = body.contentLength()
            if (total > MAX_APK_BYTES) throw UpdateCheckException("That package is too large.")
            body.byteStream().use { input ->
                partial.outputStream().use { output ->
                    val buffer = ByteArray(16 * 1024)
                    var read = 0L
                    var lastPercent = -1
                    while (true) {
                        val n = input.read(buffer)
                        if (n < 0) break
                        output.write(buffer, 0, n)
                        read += n
                        if (read > MAX_APK_BYTES) throw UpdateCheckException("That package is too large.")
                        if (total > 0) {
                            val percent = ((read * 100) / total).toInt().coerceIn(0, 100)
                            if (percent != lastPercent) {
                                lastPercent = percent
                                onProgress(percent)
                            }
                        }
                    }
                }
            }
        }
    }

    private fun downloadRequest(url: String): Request = Request.Builder()
        .url(url)
        .header("User-Agent", UPDATE_USER_AGENT)
        .header("Accept", "application/octet-stream")
        .get()
        .build()

    private fun getText(request: Request): String {
        try {
            http.newCall(request).execute().use { response ->
                val text = response.body?.string().orEmpty()
                if (!response.isSuccessful) throw UpdateCheckException(explainUpdateStatus(response.code))
                return text
            }
        } catch (error: UpdateCheckException) {
            throw error
        } catch (_: IOException) {
            throw UpdateCheckException(NETWORK_DETAIL)
        }
    }
}
