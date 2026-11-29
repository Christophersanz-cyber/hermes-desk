package app.mybot.android.ui

import androidx.compose.ui.text.font.FontWeight
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class MarkdownTest {
    @Test
    fun parsesBlocks() {
        val blocks = parseMarkdown("# Title\nSome *text*\nmore\n\n- one\n2. two\n> quote\n```\ncode()\n```")
        assertEquals(MdBlock.Heading(1, "Title"), blocks[0])
        assertEquals(MdBlock.Paragraph("Some *text*\nmore"), blocks[1])
        assertEquals(MdBlock.Bullet("one", "•"), blocks[2])
        assertEquals(MdBlock.Bullet("two", "2."), blocks[3])
        assertEquals(MdBlock.Quote("quote"), blocks[4])
        assertEquals(MdBlock.Code("code()"), blocks[5])
    }

    @Test
    fun inlineMarkersBecomeStylesAndDisappear() {
        val text = inlineMarkdown("Hi **bold** and `code` and [site](https://example.com)")
        assertEquals("Hi bold and code and site", text.text)
        assertTrue(text.spanStyles.any { it.item.fontWeight == FontWeight.SemiBold && text.text.substring(it.start, it.end) == "bold" })
        assertEquals(1, text.getLinkAnnotations(0, text.length).size)
    }

    @Test
    fun unclosedMarkersStayPlain() {
        assertEquals("2 * 3 = 6 and **oops", inlineMarkdown("2 * 3 = 6 and **oops").text)
        assertEquals("snake_case_name", inlineMarkdown("snake_case_name").text)
        val italic = inlineMarkdown("an *italic* word")
        assertEquals("an italic word", italic.text)
    }
}
