package run.halo.moments.followup;

import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.safety.Safelist;

/**
 * Sanitizes rich-text follow-up HTML produced by Halo's Tiptap editor while preserving safe
 * formatting, tags, embedded media, and supported editor extension blocks.
 *
 * <pre>{@code
 * var sanitized = FollowUpHtmlSanitizer.sanitize("<p>更新 <script>alert(1)</script></p>");
 * // "<p>更新 </p>"
 * }</pre>
 */
public final class FollowUpHtmlSanitizer {

    private static final String PLACEHOLDER_BASE_URI = "https://halo.local/";
    private static final String EMBEDDED_CONTENT_SELECTOR =
        "img[src], video[src], video source[src], audio[src], audio source[src], "
            + "iframe[src], hr, hyperlink-card[href]";
    private static final Pattern UNSAFE_STYLE_VALUE =
        Pattern.compile("(?i)(url\\s*\\(|expression\\s*\\(|@import|behavior\\s*:|javascript\\s*:)");
    private static final Set<String> ALLOWED_STYLE_PROPERTIES = Set.of(
        "text-align",
        "color",
        "background-color",
        "font-size",
        "width",
        "height",
        "max-width",
        "min-width",
        "margin-left",
        "margin-right",
        "display"
    );

    private static final Safelist SAFELIST = createSafelist();
    private static final Document.OutputSettings OUTPUT_SETTINGS =
        new Document.OutputSettings().prettyPrint(false);

    private FollowUpHtmlSanitizer() {
    }

    /**
     * Cleans untrusted HTML using an allowlist tailored for Halo's rich-text editor.
     * Preserves relative URLs (such as {@code /moments?tag=...} and {@code /upload/...}) while
     * stripping scripts, event handlers, dangerous URL schemes, and unsafe inline styles.
     *
     * @param html raw HTML fragment, may be null or blank
     * @return sanitized HTML fragment, or empty string when {@code html} is null or blank
     */
    public static String sanitize(String html) {
        if (html == null || html.isBlank()) {
            return "";
        }
        var cleaned = Jsoup.clean(html.strip(), PLACEHOLDER_BASE_URI, SAFELIST, OUTPUT_SETTINGS);
        var doc = Jsoup.parseBodyFragment(cleaned, PLACEHOLDER_BASE_URI);
        doc.outputSettings(OUTPUT_SETTINGS);
        sanitizeInlineStyles(doc.body());
        sanitizeCheckboxInputs(doc.body());
        return doc.body().html().strip();
    }

    /**
     * Checks whether the parsed document fragment contains non-empty visible text or a supported
     * embedded media/block element.
     *
     * @param doc parsed Jsoup document fragment
     * @param plainText extracted plain text from {@code doc}
     * @return {@code true} when meaningful content is present
     */
    public static boolean hasMeaningfulContent(Document doc, String plainText) {
        if (plainText != null && !plainText.isEmpty()) {
            return true;
        }
        if (doc == null) {
            return false;
        }
        return doc.selectFirst(EMBEDDED_CONTENT_SELECTOR) != null;
    }

    private static void sanitizeInlineStyles(Element root) {
        for (var element : root.select("[style]")) {
            var filtered = filterStyleDeclarations(element.attr("style"));
            if (filtered.isEmpty()) {
                element.removeAttr("style");
            } else {
                element.attr("style", filtered);
            }
        }
    }

    private static String filterStyleDeclarations(String rawStyle) {
        if (rawStyle == null || rawStyle.isBlank()) {
            return "";
        }
        var kept = new ArrayList<String>();
        for (var declaration : rawStyle.split(";")) {
            var colonIndex = declaration.indexOf(':');
            if (colonIndex <= 0) {
                continue;
            }
            var property = declaration.substring(0, colonIndex).trim().toLowerCase(Locale.ROOT);
            var value = declaration.substring(colonIndex + 1).trim();
            if (!ALLOWED_STYLE_PROPERTIES.contains(property) || value.isEmpty()) {
                continue;
            }
            if (UNSAFE_STYLE_VALUE.matcher(value).find()) {
                continue;
            }
            kept.add(property + ": " + value);
        }
        return String.join("; ", kept);
    }

    private static void sanitizeCheckboxInputs(Element root) {
        for (var input : root.select("input")) {
            var type = input.attr("type").trim().toLowerCase(Locale.ROOT);
            if (!"checkbox".equals(type)) {
                input.remove();
            }
        }
    }

    private static Safelist createSafelist() {
        var safelist = Safelist.relaxed()
            .preserveRelativeLinks(true)
            .addTags(
                "hr", "s", "del", "ins", "mark", "kbd", "abbr", "small",
                "figure", "figcaption", "details", "summary",
                "video", "audio", "source", "iframe",
                "label", "input",
                "hyperlink-card"
            )
            .addAttributes(":all", "class", "style", "title", "dir", "lang", "data-type")
            .addAttributes("a", "target", "rel", "data-pjax")
            .addAttributes("img", "loading", "data-display-name")
            .addAttributes("video", "src", "poster", "controls", "preload", "width", "height")
            .addAttributes("audio", "src", "controls", "preload")
            .addAttributes("source", "src", "type")
            .addAttributes("iframe",
                "src", "width", "height", "frameborder", "allow", "allowfullscreen",
                "loading", "sandbox")
            .addAttributes("ul", "data-type")
            .addAttributes("li", "data-type", "data-checked")
            .addAttributes("input", "type", "checked", "disabled")
            .addAttributes("pre", "data-language", "data-theme")
            .addAttributes("code", "data-language")
            .addAttributes("div", "data-type", "data-group-size", "data-layout", "data-gap")
            .addAttributes("span", "data-color")
            .addAttributes("mark", "data-color")
            .addAttributes("td", "colspan", "rowspan", "colwidth")
            .addAttributes("th", "colspan", "rowspan", "colwidth")
            .addAttributes("hyperlink-card",
                "href", "target", "theme", "title", "description", "icon", "image")
            .addProtocols("a", "href", "http", "https", "mailto", "tel")
            .addProtocols("img", "src", "http", "https")
            .addProtocols("video", "src", "http", "https")
            .addProtocols("video", "poster", "http", "https")
            .addProtocols("audio", "src", "http", "https")
            .addProtocols("source", "src", "http", "https")
            .addProtocols("iframe", "src", "http", "https")
            .addProtocols("hyperlink-card", "href", "http", "https")
            .addProtocols("hyperlink-card", "icon", "http", "https")
            .addProtocols("hyperlink-card", "image", "http", "https");
        return safelist;
    }
}
