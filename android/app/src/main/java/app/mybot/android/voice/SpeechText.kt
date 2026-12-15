package app.mybot.android.voice

/*
 * Turns a chat reply (markdown, code, paths, links) into text that sounds natural when read aloud.
 * Pure Kotlin on purpose: no Android classes, so it runs in plain JVM tests.
 */

const val CODE_NOTE = "I've put the code on screen."

private val fence = Regex("```[\\s\\S]*?(```|$)")
private val tildeFence = Regex("~~~[\\s\\S]*?(~~~|$)")
private val mdLink = Regex("!?\\[([^\\]]*)\\]\\((?:[^()\\s]|\\([^)]*\\))*(?:\\s+\"[^\"]*\")?\\)")
private val email = Regex("\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\\.[A-Za-z0-9-]+)*\\.[A-Za-z]{2,}\\b")
private val url = Regex("\\b(?:https?://|www\\.)[^\\s<>()\\[\\]]+", RegexOption.IGNORE_CASE)
private val winPath = Regex("\\b[A-Za-z]:\\\\(?:[^\\\\/:*?\"<>|\\r\\n\\s]+\\\\?)+")
private val unixPath = Regex("(?<![\\w.:/-])(?:~|\\.{1,2})?(?:/[\\w.@+-]+){2,}/?|(?<![\\w.:/-])~/[\\w.@+-]+(?:/[\\w.@+-]+)*/?")
private val hexLong = Regex("\\b(?=[0-9a-fA-F-]*[0-9])[0-9a-fA-F]{16,}\\b|\\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\\b")
private val emoji = Regex("[\\x{1F000}-\\x{1FAFF}\\x{2600}-\\x{27BF}\\x{2B00}-\\x{2BFF}\\x{FE0F}\\x{200D}\\x{1F1E6}-\\x{1F1FF}]")

private val abbreviations = listOf(
    Regex("\\be\\.g\\.,?", RegexOption.IGNORE_CASE) to "for example,",
    Regex("\\bi\\.e\\.,?", RegexOption.IGNORE_CASE) to "that is,",
    Regex("\\betc\\.", RegexOption.IGNORE_CASE) to "et cetera.",
    Regex("\\bvs\\.?(?=\\s)", RegexOption.IGNORE_CASE) to "versus",
    Regex("\\bapprox\\.", RegexOption.IGNORE_CASE) to "approximately",
    Regex("\\bw/o\\b", RegexOption.IGNORE_CASE) to "without",
    Regex("\\bw/(?=\\s)", RegexOption.IGNORE_CASE) to "with",
    Regex("\\bb/c\\b", RegexOption.IGNORE_CASE) to "because",
)

private val units = listOf(
    Regex("(\\d)\\s?KB\\b") to "$1 kilobytes",
    Regex("(\\d)\\s?MB\\b") to "$1 megabytes",
    Regex("(\\d)\\s?GB\\b") to "$1 gigabytes",
    Regex("(\\d)\\s?TB\\b") to "$1 terabytes",
    Regex("(\\d)\\s?ms\\b") to "$1 milliseconds",
)

/** A path's last segment spoken as "the file a.ts" or "the hermes-desk folder". */
private fun pathNote(path: String): String {
    val trimmed = path.trimEnd('\\', '/')
    val last = trimmed.substringAfterLast('\\').substringAfterLast('/').ifBlank { return "a folder" }
    val isFile = last.contains('.') && !last.startsWith(".") && last.substringAfterLast('.').length in 1..5 && !path.endsWith("/") && !path.endsWith("\\")
    return if (isFile) "the file $last" else "the ${last.trimStart('.')} folder"
}

/** A path followed by sentence punctuation keeps the punctuation outside the spoken name. */
private fun withTrailing(raw: String): String {
    val tail = raw.takeLastWhile { it in ".,;:!?" }
    return pathNote(raw.dropLast(tail.length)) + tail
}

private fun linkNote(raw: String): String {
    val host = raw.trimEnd('.', ',', ';', ':', '!', '?', ')', ']')
        .replace(Regex("^(?i)(https?://)?(www\\.)?"), "")
        .substringBefore('/').substringBefore('?').substringBefore('#').substringBefore(':')
    return if (host.isNotBlank() && host.length <= 24 && host.contains('.')) "a link to $host" else "a link"
}

private fun emailNote(raw: String): String {
    val user = raw.substringBefore('@')
    val domain = raw.substringAfter('@')
    return if (user.length <= 20 && domain.length <= 24) "$user at ${domain.replace(".", " dot ")}" else "an email address"
}

/** Inline code: keep the word; a long path or command reads as just its name. */
private fun inlineCode(code: String): String {
    val c = code.trim()
    if (c.isEmpty()) return ""
    if (winPath.matches(c) || (c.contains('/') && !c.contains(' ') && c.count { it == '/' } >= 2)) return pathNote(c)
    if (c.contains(' ') && c.length > 24) return c.substringBefore(' ')
    return c
}

fun cleanForSpeech(text: String): String {
    if (text.isBlank()) return ""
    var s = text.replace("\r\n", "\n").replace('\r', '\n')
    var codeNote = false
    // Fenced code becomes one note per message.
    s = fence.replace(s) { codeNote = true; "\n\u0001CODE\u0001\n" }
    s = tildeFence.replace(s) { codeNote = true; "\n\u0001CODE\u0001\n" }
    // Inline code: protect the content from the other rules where it is a path, or keep the word.
    s = Regex("`+([^`\\n]+)`+").replace(s) { inlineCode(it.groupValues[1]) }
    s = s.replace("`", "")
    // Links with text, then bare ones.
    s = mdLink.replace(s) { it.groupValues[1].ifBlank { "a link" } }
    s = url.replace(s) { linkNote(it.value) }
    s = email.replace(s) { emailNote(it.value) }
    s = winPath.replace(s) { withTrailing(it.value) }
    s = unixPath.replace(s) { withTrailing(it.value) }
    s = hexLong.replace(s, "a long ID")

    val lines = s.split('\n').map { rawLine ->
        var line = rawLine.trim()
        if (line == "\u0001CODE\u0001") return@map line
        if (Regex("^([-*_=~]\\s*){3,}$").matches(line)) return@map ""
        if (Regex("^\\|?\\s*:?-{2,}:?\\s*(\\|\\s*:?-{2,}:?\\s*)*\\|?$").matches(line) && line.contains('-')) return@map ""
        line = line.replace(Regex("^#{1,6}\\s*"), "")
        line = line.replace(Regex("^(>\\s*)+"), "")
        line = line.replace(Regex("^[-*+•]\\s+"), "")
        line = line.replace(Regex("^\\d{1,3}[.)]\\s+"), "")
        line = line.replace(Regex("^\\[[ xX]\\]\\s*"), "")
        if (line.startsWith("|") || line.endsWith("|") || line.count { it == '|' } >= 2) {
            line = line.trim('|').split('|').map { it.trim() }.filter { it.isNotEmpty() }.joinToString(", ")
        }
        line
    }
    s = lines.joinToString("\n")

    s = s.replace(Regex("\\*\\*([^*\\n]+)\\*\\*"), "$1")
        .replace(Regex("__([^_\\n]+)__"), "$1")
        .replace(Regex("~~([^~\\n]+)~~"), "$1")
        .replace(Regex("(?<![\\w*])\\*([^*\\n]+)\\*(?![\\w*])"), "$1")
        .replace(Regex("(?<![\\w_])_([^_\\n]+)_(?![\\w_])"), "$1")
    s = s.replace(emoji, "")

    // Abbreviations and units.
    for ((re, to) in abbreviations) s = re.replace(s, to)
    for ((re, to) in units) s = re.replace(s, to)
    s = Regex("\\bv(\\d+(?:\\.\\d+)+)").replace(s, "version $1")

    // Slashes.
    s = Regex("\\band/or\\b", RegexOption.IGNORE_CASE).replace(s, "and or")
    s = Regex("\\b(and|either)/or\\b", RegexOption.IGNORE_CASE).replace(s, "$1 or")
    s = Regex("\\b(\\d{1,2})/(\\d{1,2})/(\\d{2,4})\\b").replace(s, "$1 $2 $3")
    s = Regex("(?<![\\d/])(\\d{1,3})/(\\d{1,3})(?![\\d/])").replace(s) { m ->
        val a = m.groupValues[1].toInt()
        val b = m.groupValues[2].toInt()
        if (b in 2..12 && a < b && a <= 9 && m.range.first > 0 && !Regex("(date|on|by|due|from|until)\\s*$", RegexOption.IGNORE_CASE).containsMatchIn(s.substring(0, m.range.first).takeLast(6))) "$a out of $b" else "$a $b"
    }
    s = Regex("(?<=[A-Za-z])/(?=[A-Za-z])").replace(s, " ")
    s = s.replace("\\", " ").replace("/", " ")

    // Symbols.
    s = s.replace("=>", " then ").replace("->", " to ").replace("→", " to ").replace("←", " from ")
    s = Regex("(?<=\\d)\\s?%").replace(s, " percent")
    s = s.replace("%", " percent ")
    s = s.replace("&", " and ")
    s = Regex("#(?=\\d)").replace(s, "number ")
    s = Regex("(?<=\\s|^)@(?=\\w)").replace(s, "at ")
    s = s.replace("@", " at ")
    s = Regex("(?<=\\d)\\s?\\+(?=\\s|$)").replace(s, " plus")
    s = Regex("(?<=\\d)\\s*[x×]\\s*(?=\\d)").replace(s, " by ")
    s = s.replace(Regex("[=^|<>~#*+]+"), " ")
    s = s.replace(Regex("[_\\-=]{2,}"), " ")
    s = s.replace(Regex("(?<=\\s)_+(?=\\s)|(?<=\\s)-(?=\\s)"), " ")
    s = s.replace(Regex("[\\[\\]{}]"), " ")
    s = s.replace(Regex("\\.{2,}|…"), ".")
    s = s.replace(Regex("([!?])\\1+"), "$1").replace(Regex("[!?]{2,}"), "?")
    s = s.replace(Regex("([,;:])\\1+"), "$1")
    s = s.replace(Regex("(?<=[A-Za-z])_(?=[A-Za-z])"), " ")

    // Layout: blank-line breaks stay as paragraph breaks, every other newline ends a sentence.
    val paragraphs = s.split(Regex("\\n\\s*\\n")).map { para ->
        para.split('\n').map { it.replace(Regex("\\s+"), " ").trim(' ', ',', ';', ':', '-') }.filter { it.isNotEmpty() }
            .joinToString(" ") { part -> if (part.last() in ".!?\u0001") part else "$part." }
    }.filter { it.isNotBlank() }
    var out = paragraphs.joinToString("\n\n")
    out = out.replace(Regex("\\s+([,.;:!?])"), "$1")
    out = out.replace(Regex("([,;:])\\s*\\."), ".")
    out = out.replace(Regex("\\.{2,}"), ".").replace(Regex("[ \\t]+"), " ")
    out = out.replace(Regex("(?<=[.!?])\\s*\\.(?=\\s|$)"), "")
    out = out.replace(Regex("\\(\\s*\\)"), "").replace("(", ", ").replace(")", ", ")
    out = out.replace(Regex(",\\s*,"), ",").replace(Regex("\\s+([,.;:!?])"), "$1").replace(Regex("(?<=[.!?]),"), "")
    out = out.replace(Regex("[ \\t]+"), " ").replace(Regex(" ?\\n ?"), "\n").trim(' ', ',', ';')

    // Code notes: once per message, wherever the first block was.
    var placed = false
    out = out.replace(Regex("\\u0001CODE\\u0001\\.?")) { if (placed) "" else { placed = true; CODE_NOTE } }
    out = out.replace(Regex("[ \\t]+"), " ").replace(Regex("\\n{3,}"), "\n\n").replace(Regex(" ?\\n ?"), "\n").trim()
    if (!codeNote) out = out.trim()
    out = out.replace(Regex("(?m)^[ \\t]+|[ \\t]+$"), "")
    return out
}

/** Splits cleaned text into chunks of at most [maxLen] at sentence ends, then commas, then spaces. */
fun chunkForSpeech(text: String, maxLen: Int = 220): List<String> {
    val limit = maxLen.coerceAtLeast(20)
    val out = ArrayList<String>()
    for (para in text.split(Regex("\\n\\s*\\n|\\n"))) {
        val p = para.trim()
        if (p.isEmpty()) continue
        for (sentence in p.split(Regex("(?<=[.!?])\\s+"))) {
            val s = sentence.trim()
            if (s.isEmpty()) continue
            out.addAll(splitLong(s, limit))
        }
    }
    return out
}

private fun splitLong(s: String, limit: Int): List<String> {
    if (s.length <= limit) return listOf(s)
    val commaParts = Regex("(?<=[,;:])\\s+").split(s).map { it.trim() }.filter { it.isNotEmpty() }
    val out = ArrayList<String>()
    var cur = ""
    fun flush() { if (cur.isNotBlank()) out.add(cur.trim()); cur = "" }
    for (part in commaParts) {
        if (part.length > limit) {
            flush()
            out.addAll(splitWords(part, limit))
        } else if (cur.isEmpty()) {
            cur = part
        } else if (cur.length + 1 + part.length <= limit) {
            cur = "$cur $part"
        } else {
            flush()
            cur = part
        }
    }
    flush()
    return out
}

private fun splitWords(s: String, limit: Int): List<String> {
    val out = ArrayList<String>()
    var cur = StringBuilder()
    for (word in s.split(' ').filter { it.isNotEmpty() }) {
        if (word.length > limit) {
            if (cur.isNotEmpty()) { out.add(cur.toString()); cur = StringBuilder() }
            // A single word longer than the limit has to be cut; nothing readable is that long.
            word.chunked(limit).forEach { out.add(it) }
        } else if (cur.isEmpty()) {
            cur.append(word)
        } else if (cur.length + 1 + word.length <= limit) {
            cur.append(' ').append(word)
        } else {
            out.add(cur.toString())
            cur = StringBuilder(word)
        }
    }
    if (cur.isNotEmpty()) out.add(cur.toString())
    return out
}

/** Chunks grouped by paragraph, so the speaker can pause longer between paragraphs. */
fun chunkParagraphs(text: String, maxLen: Int = 220): List<List<String>> =
    text.split(Regex("\\n\\s*\\n|\\n")).map { chunkForSpeech(it, maxLen) }.filter { it.isNotEmpty() }
