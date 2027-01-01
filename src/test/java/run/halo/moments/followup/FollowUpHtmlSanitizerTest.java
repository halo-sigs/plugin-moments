package run.halo.moments.followup;

import static org.assertj.core.api.Assertions.assertThat;

import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class FollowUpHtmlSanitizerTest {

    @Test
    void stripsScriptsEventHandlersDangerousProtocolsAndUnsafeStyles() {
        var malicious = """
            <p style="text-align: center; position: fixed; background: url(javascript:alert(1))">
              正常文字<script>alert(1)</script>
              <img src="/upload/ok.png" onerror="alert(2)">
              <img src="javascript:alert(3)" onclick="alert(4)">
              <a href="javascript:alert(5)" onclick="alert(6)">坏链接</a>
              <hybrid-edit-block type="html" content="<script>alert(7)</script>"></hybrid-edit-block>
              <input type="text" value="bad">
            </p>
            """;

        var sanitized = FollowUpHtmlSanitizer.sanitize(malicious);

        assertThat(sanitized)
            .contains("正常文字")
            .contains("src=\"/upload/ok.png\"")
            .contains("style=\"text-align: center\"")
            .doesNotContain("<script")
            .doesNotContain("onerror")
            .doesNotContain("onclick")
            .doesNotContain("javascript:")
            .doesNotContain("position: fixed")
            .doesNotContain("hybrid-edit-block")
            .doesNotContain("type=\"text\"");
    }

    @Test
    void preservesHaloEditorTagsMediaTaskListsAndHyperlinkCards() {
        var editorHtml = """
            <p style="color: #047857">进度 <a class="tag" href="/moments?tag=%E6%B5%8B%E8%AF%95" data-pjax="">测试</a></p>
            <ul data-type="taskList"><li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked="checked"></label><div><p>已完成</p></div></li></ul>
            <pre><code class="language-java">var x = 1;</code></pre>
            <hyperlink-card href="https://halo.run" title="Halo"></hyperlink-card>
            """;

        var sanitized = FollowUpHtmlSanitizer.sanitize(editorHtml);

        assertThat(sanitized)
            .contains("class=\"tag\"")
            .contains("href=\"/moments?tag=%E6%B5%8B%E8%AF%95\"")
            .contains("data-pjax=\"\"")
            .contains("style=\"color: #047857\"")
            .contains("data-type=\"taskList\"")
            .contains("type=\"checkbox\"")
            .contains("class=\"language-java\"")
            .contains("<hyperlink-card href=\"https://halo.run\" title=\"Halo\"></hyperlink-card>");
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "<script>alert(1)</script>",
        "<img src=\"javascript:alert(1)\" onerror=\"alert(1)\">",
        "<hyperlink-card href=\"javascript:alert(1)\"></hyperlink-card>",
        "<hybrid-edit-block type=\"html\" content=\"<p>x</p>\"></hybrid-edit-block>"
    })
    void treatsStrippedUnsafeMarkupAsEmpty(String raw) {
        var sanitized = FollowUpHtmlSanitizer.sanitize(raw);
        var doc = Jsoup.parseBodyFragment(sanitized);
        var plainText = doc.text().replace('\u00a0', ' ').trim();

        assertThat(FollowUpHtmlSanitizer.hasMeaningfulContent(doc, plainText)).isFalse();
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "<p><img src=\"/upload/a.png\"></p>",
        "<hr>",
        "<hyperlink-card href=\"https://halo.run\"></hyperlink-card>",
        "<video controls><source src=\"/upload/demo.mp4\" type=\"video/mp4\"></video>"
    })
    void acceptsSafeNonTextBlocks(String raw) {
        var sanitized = FollowUpHtmlSanitizer.sanitize(raw);
        var doc = Jsoup.parseBodyFragment(sanitized);
        var plainText = doc.text().replace('\u00a0', ' ').trim();

        assertThat(FollowUpHtmlSanitizer.hasMeaningfulContent(doc, plainText)).isTrue();
    }
}
