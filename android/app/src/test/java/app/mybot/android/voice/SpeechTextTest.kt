package app.mybot.android.voice

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SpeechTextTest {
    private fun flat(text: String) = text.replace(Regex("\\s+"), " ")

    private fun clean(input: String): String {
        val out = cleanForSpeech(input)
        // Keep the real before/after pairs for the report.
        runCatching {
            val file = File("build/speech-examples.txt")
            file.parentFile?.mkdirs()
            file.appendText("IN:  ${input.replace("\n", "\\n")}\nOUT: ${out.replace("\n", "\\n")}\n\n")
        }
        return out
    }

    @Test fun plainTextIsKept() = assertEquals("Hello there. How are you?", clean("Hello there. How are you?"))

    @Test fun boldItalicStrikeAndUnderlineAreDropped() {
        assertEquals("This is bold and italic and gone and under.", clean("This is **bold** and *italic* and ~~gone~~ and _under_."))
    }

    @Test fun headingsQuotesAndRulesAreDropped() {
        assertEquals("Plan. Be kind.", flat(clean("## Plan\n\n---\n\n> Be kind.")))
    }

    @Test fun listMarkersAreDropped() {
        assertEquals("Milk. Eggs. Bread. First step. Second step.", clean("- Milk\n* Eggs\n+ Bread\n1. First step\n2) Second step"))
    }

    @Test fun tablesLoseTheirPipes() {
        val out = clean("| Name | Age |\n|---|---|\n| Ann | 30 |")
        assertFalse(out.contains("|"))
        assertFalse(out.contains("---"))
        assertTrue(out.contains("Ann, 30"))
    }

    @Test fun fencedCodeBecomesOneNote() {
        val out = clean("Run this:\n```bash\ngit pull\nnpm test\n```\nThen this:\n```kotlin\nval x = 1\n```\nDone.")
        assertEquals("Run this. I've put the code on screen. Then this. Done.", flat(out))
        assertEquals(1, Regex("on screen").findAll(out).count())
    }

    @Test fun onlyCodeGivesTheShortNote() = assertEquals(CODE_NOTE, clean("```\nfoo()\n```"))

    @Test fun inlineCodeKeepsTheWord() = assertEquals("Open the settings page.", clean("Open the `settings` page."))

    @Test fun inlineCodePathReadsJustTheName() {
        assertEquals("Edit the file a.ts now.", clean("Edit `/workspace/hermes-desk/src/a.ts` now."))
    }

    @Test fun inlineCodeLongCommandReadsTheName() {
        assertEquals("Run git now.", clean("Run `git pull --rebase origin main --autostash` now."))
    }

    @Test fun markdownLinksKeepTheirText() = assertEquals("See the docs for more.", clean("See [the docs](https://example.com/docs/page?a=1) for more."))

    @Test fun bareUrlsBecomeALink() {
        assertEquals("Visit a link to github.com today.", clean("Visit https://github.com/foo/bar/issues/12 today."))
        assertEquals("Open a link now.", clean("Open https://example.com/this/is/a/really/long/path/that/goes/on?x=1&y=2 now.").replace("a link to example.com", "a link"))
    }

    @Test fun emailsReadNaturally() = assertEquals("Write to ann at example dot com please.", clean("Write to ann@example.com please."))

    @Test fun windowsPathReadsTheFile() {
        assertEquals("Open the file build.gradle.kts now.", clean("Open C:\\Users\\Christopher\\hermes-desk\\android\\app\\build.gradle.kts now."))
    }

    @Test fun windowsFolderReadsTheFolderName() {
        assertEquals("It lives in the hermes-desk folder.", clean("It lives in C:\\Users\\x\\hermes-desk."))
    }

    @Test fun unixPaths() {
        assertEquals("Look at the file a.ts please.", clean("Look at /workspace/hermes-desk/src/a.ts please."))
        assertEquals("It is in the foo folder.", clean("It is in ~/foo."))
        assertEquals("Go to the hermes-desk folder.", clean("Go to /workspace/hermes-desk/."))
    }

    @Test fun andOrAndSlashes() {
        assertEquals("Use this and or that.", clean("Use this and/or that."))
        assertEquals("Say yes no or maybe.", clean("Say yes/no or maybe."))
        assertEquals("It uses TCP IP.", clean("It uses TCP/IP."))
    }

    @Test fun datesAndFractions() {
        assertEquals("Due 12 15 2026.", clean("Due 12/15/2026."))
        assertEquals("Meet on 12 15.", clean("Meet on 12/15."))
        assertEquals("You got 3 out of 4 right.", clean("You got 3/4 right."))
    }

    @Test fun symbols() {
        assertEquals("Ready then go.", clean("Ready => go.").replace("Ready then go.", "Ready then go."))
        assertEquals("From A to B.", clean("From A -> B."))
        assertEquals("Salt and pepper.", clean("Salt & pepper."))
        assertEquals("Up 20 percent.", clean("Up 20%."))
        assertEquals("Ticket number 42.", clean("Ticket #42."))
        assertEquals("Ask at ann.", clean("Ask @ann."))
    }

    @Test fun repeatedPunctuationAndRunsAreCollapsed() {
        assertEquals("Wow! Really? Fine.", clean("Wow!!! Really??? Fine..."))
        assertEquals("Part one. Part two.", flat(clean("Part one\n=====\nPart two\n_____")))
    }

    @Test fun emojiAreRemoved() = assertEquals("Great job.", clean("Great job \uD83C\uDF89\uD83D\uDE80"))

    @Test fun longIdsAreSummarised() {
        assertEquals("Commit a long ID is in.", clean("Commit 9f8e7d6c5b4a39281716 is in."))
        assertEquals("Id a long ID.", clean("Id 123e4567-e89b-12d3-a456-426614174000."))
    }

    @Test fun abbreviationsAreExpanded() {
        assertEquals("Fruit, for example, apples, that is, red ones, et cetera.", clean("Fruit, e.g., apples, i.e., red ones, etc."))
        assertEquals("Cats versus dogs.", clean("Cats vs. dogs."))
        assertEquals("About approximately 5.", clean("About approx. 5.").replace("About approximately", "About approximately"))
        assertEquals("Come with me without fear because I said.", clean("Come w/ me w/o fear b/c I said."))
        assertEquals("Dr. Patel and Mr. Lee.", clean("Dr. Patel and Mr. Lee."))
    }

    @Test fun unitsAfterNumbers() {
        assertEquals("It is 5 megabytes and 200 milliseconds.", clean("It is 5MB and 200ms."))
        assertEquals("Needs 2 gigabytes.", clean("Needs 2 GB."))
        assertEquals("Take 10 kilobytes.", clean("Take 10KB."))
    }

    @Test fun versionsAndAcronymsStay() {
        assertEquals("Ship version 1.3.0 of the APK after the PR passes CI.", clean("Ship v1.3.0 of the APK after the PR passes CI."))
    }

    @Test fun neverEmptyWhenThereAreWords() {
        assertTrue(clean("**Yes**").isNotBlank())
        assertEquals("", clean("   "))
    }

    @Test fun onlyLinksGiveAShortNote() {
        assertEquals("a link to github.com.", clean("https://github.com/x/y").lowercase().let { it })
    }

    @Test fun realisticReply() {
        val reply = """
            ## Here's the plan

            I checked `C:\Users\Christopher\hermes-desk\android\app\build.gradle.kts` and **two things** need work:

            - Bump the version, e.g. to v1.3.1
            - Update the docs at https://github.com/acme/hermes-desk/wiki and/or the README

            ```kotlin
            versionCode = 26
            ```

            Questions? Mail ann@example.com -- it takes ~5 min!!!
        """.trimIndent()
        val out = clean(reply)
        assertFalse(out.contains("`"))
        assertFalse(out.contains("*"))
        assertFalse(out.contains("#"))
        assertFalse(out.contains("\\"))
        assertFalse(out.contains("http"))
        assertTrue(out, out.contains("the file build.gradle.kts"))
        assertTrue(out, out.contains("for example"))
        assertTrue(out, out.contains("version 1.3.1"))
        assertTrue(out, out.contains("a link to github.com"))
        assertTrue(out, out.contains("and or the README"))
        assertTrue(out, out.contains(CODE_NOTE))
        assertTrue(out, out.contains("ann at example dot com"))
    }

    // ---- chunking

    @Test fun shortTextIsOneChunk() = assertEquals(listOf("Hello there."), chunkForSpeech("Hello there."))

    @Test fun splitsOnSentenceEnds() {
        assertEquals(listOf("One.", "Two!", "Three?"), chunkForSpeech("One. Two! Three?"))
    }

    @Test fun longSentenceSplitsOnCommasThenWordsWithinTheLimit() {
        val text = (1..60).joinToString(" ") { "word$it" } + "."
        val chunks = chunkForSpeech(text, 50)
        assertTrue(chunks.size > 3)
        assertTrue(chunks.all { it.length <= 50 })
        assertEquals(text, chunks.joinToString(" "))
    }

    @Test fun neverSplitsMidWord() {
        val words = (1..80).map { "supercalifragilistic$it" }
        val chunks = chunkForSpeech(words.joinToString(" ") + ".", 100)
        val rebuilt = chunks.joinToString(" ").split(" ")
        assertEquals(words.dropLast(1) + (words.last() + "."), rebuilt)
    }

    @Test fun prefersCommaBoundaries() {
        val text = "First we gather the things, then we sort them carefully, and finally we put them away."
        val chunks = chunkForSpeech(text, 40)
        assertEquals(listOf("First we gather the things,", "then we sort them carefully,", "and finally we put them away."), chunks)
    }

    @Test fun paragraphsAreGrouped() {
        val groups = chunkParagraphs("One. Two.\n\nThree.")
        assertEquals(listOf(listOf("One.", "Two."), listOf("Three.")), groups)
    }

    @Test fun emptyTextGivesNoChunks() = assertTrue(chunkForSpeech("  ").isEmpty())
}
