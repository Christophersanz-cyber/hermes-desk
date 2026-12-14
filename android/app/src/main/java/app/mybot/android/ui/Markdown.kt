package app.mybot.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** A small, dependency-free Markdown subset for assistant replies. */
sealed interface MdBlock {
    data class Paragraph(val text: String) : MdBlock
    data class Heading(val level: Int, val text: String) : MdBlock
    data class Bullet(val text: String, val marker: String) : MdBlock
    data class Quote(val text: String) : MdBlock
    data class Code(val text: String) : MdBlock
}

private val numbered = Regex("^(\\d{1,3})[.)]\\s+(.*)$")
private val bullet = Regex("^[-*•]\\s+(.*)$")
private val heading = Regex("^(#{1,6})\\s+(.*)$")

fun parseMarkdown(source: String): List<MdBlock> {
    val blocks = mutableListOf<MdBlock>()
    val paragraph = StringBuilder()
    fun flush() {
        if (paragraph.isNotBlank()) blocks += MdBlock.Paragraph(paragraph.toString().trim())
        paragraph.clear()
    }
    val lines = source.replace("\r\n", "\n").split("\n")
    var i = 0
    while (i < lines.size) {
        val raw = lines[i]
        val line = raw.trim()
        when {
            line.startsWith("```") -> {
                flush()
                val code = StringBuilder()
                i++
                while (i < lines.size && !lines[i].trim().startsWith("```")) {
                    if (code.isNotEmpty()) code.append('\n')
                    code.append(lines[i])
                    i++
                }
                blocks += MdBlock.Code(code.toString())
            }
            line.isEmpty() -> flush()
            heading.matches(line) -> {
                flush()
                val m = heading.find(line)!!
                blocks += MdBlock.Heading(m.groupValues[1].length, m.groupValues[2])
            }
            bullet.matches(line) -> {
                flush()
                blocks += MdBlock.Bullet(bullet.find(line)!!.groupValues[1], "•")
            }
            numbered.matches(line) -> {
                flush()
                val m = numbered.find(line)!!
                blocks += MdBlock.Bullet(m.groupValues[2], "${m.groupValues[1]}.")
            }
            line.startsWith(">") -> {
                flush()
                blocks += MdBlock.Quote(line.removePrefix(">").trim())
            }
            else -> {
                if (paragraph.isNotEmpty()) paragraph.append('\n')
                paragraph.append(line)
            }
        }
        i++
    }
    flush()
    return blocks
}

/** Bold, italic, `code` and [links](https://...). Unclosed markers stay as plain text. */
fun inlineMarkdown(text: String, codeBackground: Color = Color.Unspecified, linkColor: Color = Color.Unspecified): AnnotatedString =
    buildAnnotatedString {
        var i = 0
        val plain = StringBuilder()
        fun flushPlain() {
            if (plain.isNotEmpty()) append(plain.toString())
            plain.clear()
        }
        while (i < text.length) {
            val rest = text.substring(i)
            when {
                rest.startsWith("**") && rest.indexOf("**", 2) > 2 -> {
                    val end = rest.indexOf("**", 2)
                    flushPlain()
                    withStyle(SpanStyle(fontWeight = FontWeight.SemiBold)) { append(inlineMarkdown(rest.substring(2, end), codeBackground, linkColor)) }
                    i += end + 2
                }
                rest.startsWith("`") && rest.indexOf('`', 1) > 1 -> {
                    val end = rest.indexOf('`', 1)
                    flushPlain()
                    withStyle(SpanStyle(fontFamily = FontFamily.Monospace, background = codeBackground, fontSize = 14.sp)) { append(rest.substring(1, end)) }
                    i += end + 1
                }
                italicEnd(text, i) > 0 -> {
                    val end = italicEnd(text, i) - i
                    flushPlain()
                    withStyle(SpanStyle(fontStyle = FontStyle.Italic)) { append(rest.substring(1, end)) }
                    i += end + 1
                }
                rest.startsWith("[") && Regex("^\\[([^\\]]+)]\\((https?://[^)\\s]+)\\)").containsMatchIn(rest) -> {
                    val m = Regex("^\\[([^\\]]+)]\\((https?://[^)\\s]+)\\)").find(rest)!!
                    flushPlain()
                    val styles = TextLinkStyles(SpanStyle(color = linkColor, textDecoration = TextDecoration.Underline))
                    withLink(LinkAnnotation.Url(m.groupValues[2], styles)) { append(m.groupValues[1]) }
                    i += m.value.length
                }
                else -> {
                    plain.append(text[i])
                    i++
                }
            }
        }
        flushPlain()
    }

/** End index of *italic* or _italic_ starting at [start], or -1. Ignores snake_case and 2 * 3. */
private fun italicEnd(text: String, start: Int): Int {
    val mark = text[start]
    if (mark != '*' && mark != '_') return -1
    if (start > 0 && text[start - 1].isLetterOrDigit()) return -1
    if (start + 2 >= text.length || text[start + 1].isWhitespace() || text[start + 1] == mark) return -1
    var end = text.indexOf(mark, start + 1)
    while (end > 0) {
        val after = text.getOrNull(end + 1)
        if (!text[end - 1].isWhitespace() && (after == null || !after.isLetterOrDigit())) return end
        end = text.indexOf(mark, end + 1)
    }
    return -1
}

@Composable
fun MarkdownText(text: String, modifier: Modifier = Modifier, linkColor: Color? = null) {
    val blocks = remember(text) { parseMarkdown(text) }
    val codeBg = Elevated
    val link = linkColor ?: Link
    val fg = Fg
    SelectionContainer(modifier) {
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            blocks.forEach { block ->
                when (block) {
                    is MdBlock.Paragraph -> Text(inlineMarkdown(block.text, codeBg, link), color = fg, fontSize = 16.sp, lineHeight = 25.sp)
                    is MdBlock.Heading -> Text(
                        inlineMarkdown(block.text, codeBg, link),
                        color = fg,
                        fontSize = when (block.level) { 1 -> 21.sp; 2 -> 19.sp; else -> 17.sp },
                        fontWeight = FontWeight.SemiBold,
                        lineHeight = 27.sp,
                    )
                    is MdBlock.Bullet -> Row(Modifier.fillMaxWidth()) {
                        Text(block.marker, color = FgSoft, fontSize = 16.sp, lineHeight = 25.sp, modifier = Modifier.width(22.dp))
                        Text(inlineMarkdown(block.text, codeBg, link), color = fg, fontSize = 16.sp, lineHeight = 25.sp)
                    }
                    is MdBlock.Quote -> Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min)) {
                        Box(Modifier.width(3.dp).fillMaxHeight().clip(RoundedCornerShape(2.dp)).background(Line))
                        Text(inlineMarkdown(block.text, codeBg, link), color = FgSoft, fontSize = 16.sp, lineHeight = 25.sp, modifier = Modifier.padding(start = 12.dp))
                    }
                    is MdBlock.Code -> Box(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(Raised).horizontalScroll(rememberScrollState()).padding(14.dp),
                    ) {
                        Text(block.text, color = fg, fontFamily = FontFamily.Monospace, fontSize = 13.sp, lineHeight = 20.sp)
                    }
                }
            }
        }
    }
}
