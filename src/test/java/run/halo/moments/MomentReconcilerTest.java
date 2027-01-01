package run.halo.moments;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.context.ApplicationEventPublisher;
import reactor.core.publisher.Mono;
import run.halo.app.extension.ExtensionClient;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.controller.Reconciler;
import run.halo.app.notification.NotificationCenter;

class MomentReconcilerTest {

    private final ExtensionClient client = mock(ExtensionClient.class);
    private final NotificationCenter notificationCenter = mock(NotificationCenter.class);
    private final ApplicationEventPublisher eventPublisher = mock(ApplicationEventPublisher.class);
    private final MomentReconciler reconciler =
        new MomentReconciler(client, notificationCenter, eventPublisher);

    @Test
    void populatesPermalinkAndPlainTextExcerptOnReconcile() {
        var moment = moment("moment-hello");
        moment.getMetadata().setVersion(2L);
        var content = new Moment.MomentContent();
        content.setHtml("<p>今天天气很好 <a class=\"tag\" href=\"/moments?tag=生活\">生活</a></p>");
        content.setRaw(content.getHtml());
        moment.getSpec().setContent(content);
        when(client.fetch(Moment.class, "moment-hello")).thenReturn(Optional.of(moment));
        when(notificationCenter.subscribe(any(), any())).thenReturn(Mono.empty());

        reconciler.reconcile(new Reconciler.Request("moment-hello"));

        verify(client).update(moment);
        assertThat(moment.getStatus().getPermalink()).isEqualTo("/moments/moment-hello");
        assertThat(moment.getStatus().getExcerpt()).isEqualTo("今天天气很好 生活");
        assertThat(moment.getStatus().getObservedVersion()).isEqualTo(3L);
    }

    @Test
    void fallsBackToEmotionThenFollowUpThenMetadataNameForExcerpt() {
        var emotionMoment = moment("moment-emotion");
        var emotion = new Moment.MomentEmotion();
        emotion.setMood("😊 开心");
        emotion.setWeather("晴 · 22°C");
        emotion.setLocation("成都市");
        emotionMoment.getSpec().setEmotion(emotion);
        assertThat(MomentReconciler.excerpt(emotionMoment)).isEqualTo("😊 开心 · 晴 · 22°C · 成都市");

        var followUpMoment = moment("moment-follow-up");
        var followUp = new Moment.MomentFollowUp();
        followUp.setId("f1");
        followUp.setContent("补充一条最新进展");
        followUp.setCreatedAt(Instant.parse("2026-12-25T00:00:00Z"));
        followUpMoment.getSpec().setFollowUps(List.of(followUp));
        assertThat(MomentReconciler.excerpt(followUpMoment)).isEqualTo("补充一条最新进展");

        var htmlFollowUpMoment = moment("moment-html-follow-up");
        var htmlFollowUp = new Moment.MomentFollowUp();
        htmlFollowUp.setId("f2");
        htmlFollowUp.setHtml("<p>富文本<strong>后续</strong>进展</p>");
        htmlFollowUp.setCreatedAt(Instant.parse("2026-12-25T00:00:00Z"));
        htmlFollowUpMoment.getSpec().setFollowUps(List.of(htmlFollowUp));
        assertThat(MomentReconciler.excerpt(htmlFollowUpMoment)).isEqualTo("富文本后续进展");

        var mediaOnlyMoment = moment("moment-media-only");
        assertThat(MomentReconciler.excerpt(mediaOnlyMoment)).isEqualTo("moment-media-only");

        var nbspMoment = moment("moment-nbsp");
        var nbspContent = new Moment.MomentContent();
        nbspContent.setHtml("<p>&nbsp;</p>");
        nbspMoment.getSpec().setContent(nbspContent);
        assertThat(MomentReconciler.excerpt(nbspMoment)).isEqualTo("moment-nbsp");
    }

    @Test
    void truncatesLongExcerptWithoutSplittingSurrogatePairs() {
        var moment = moment("moment-long");
        var content = new Moment.MomentContent();
        content.setHtml("<p>" + "😊".repeat(120) + "</p>");
        moment.getSpec().setContent(content);

        var excerpt = MomentReconciler.excerpt(moment);

        assertThat(excerpt).endsWith("...");
        assertThat(excerpt.codePointCount(0, excerpt.length())).isEqualTo(103);
    }

    private static Moment moment(String name) {
        var moment = new Moment();
        var metadata = new Metadata();
        metadata.setName(name);
        metadata.setVersion(0L);
        moment.setMetadata(metadata);
        var spec = new Moment.MomentSpec();
        spec.setOwner("admin");
        spec.setApproved(true);
        spec.setVisible(Moment.MomentVisible.PUBLIC);
        moment.setSpec(spec);
        return moment;
    }
}
