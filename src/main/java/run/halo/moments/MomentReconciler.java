package run.halo.moments;

import static run.halo.app.extension.index.query.Queries.equal;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import lombok.RequiredArgsConstructor;
import org.jsoup.Jsoup;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import org.springframework.web.util.UriUtils;
import run.halo.app.core.extension.notification.Subscription;
import run.halo.app.extension.DefaultExtensionMatcher;
import run.halo.app.extension.ExtensionClient;
import run.halo.app.extension.ExtensionUtil;
import run.halo.app.extension.controller.Controller;
import run.halo.app.extension.controller.ControllerBuilder;
import run.halo.app.extension.controller.Reconciler;
import run.halo.app.extension.router.selector.FieldSelector;
import run.halo.app.notification.NotificationCenter;
import run.halo.moments.event.MomentDeletedEvent;
import run.halo.moments.event.MomentUpdatedEvent;

/**
 * {@link Reconciler} for {@link Moment}.
 *
 * @author guqing
 * @since 1.1.0
 */
@Component
@RequiredArgsConstructor
public class MomentReconciler implements Reconciler<Reconciler.Request> {

    private static final String FINALIZER = "moment-protection";
    private static final int MAX_EXCERPT_CODE_POINTS = 100;
    private final ExtensionClient client;
    private final NotificationCenter notificationCenter;
    private final ApplicationEventPublisher eventPublisher;

    @Override
    public Result reconcile(Request request) {
        client.fetch(Moment.class, request.name()).ifPresent(moment -> {
            if (ExtensionUtil.isDeleted(moment)) {
                if (ExtensionUtil.removeFinalizers(moment.getMetadata(), Set.of(FINALIZER))) {
                    client.update(moment);
                    eventPublisher.publishEvent(new MomentDeletedEvent(this, request.name()));
                }
                return;
            }
            if (ExtensionUtil.addFinalizers(moment.getMetadata(), Set.of(FINALIZER))) {
                // auto subscribe to new comment on moment
                createCommentSubscriptionForMoment(moment);
            }
            var status = moment.getStatus();
            if (status == null) {
                status = new Moment.Status();
                moment.setStatus(status);
            }
            var version = Optional.ofNullable(moment.getMetadata().getVersion()).orElse(0L);
            status.setObservedVersion(version + 1);
            status.setPermalink(permalink(moment));
            status.setExcerpt(excerpt(moment));
            // add approved marks to the old data by default.
            if (moment.getSpec().getApproved() == null) {
                moment.getSpec().setApproved(true);
            }
            if (moment.getSpec().getApproved() && moment.getSpec().getApprovedTime() == null) {
                moment.getSpec().setApprovedTime(Instant.now());
            }
            client.update(moment);

            eventPublisher.publishEvent(new MomentUpdatedEvent(this, request.name()));
        });
        return Result.doNotRetry();
    }

    static String permalink(Moment moment) {
        var name = moment.getMetadata().getName();
        return "/moments/" + UriUtils.encodePathSegment(name, StandardCharsets.UTF_8);
    }

    static String excerpt(Moment moment) {
        var spec = moment.getSpec();
        if (spec == null) {
            return moment.getMetadata().getName();
        }
        var contentExcerpt = contentExcerpt(spec.getContent());
        if (StringUtils.hasText(contentExcerpt)) {
            return contentExcerpt;
        }
        var emotionExcerpt = emotionExcerpt(spec.getEmotion());
        if (StringUtils.hasText(emotionExcerpt)) {
            return emotionExcerpt;
        }
        var followUpExcerpt = followUpExcerpt(spec.getFollowUps());
        if (StringUtils.hasText(followUpExcerpt)) {
            return followUpExcerpt;
        }
        return moment.getMetadata().getName();
    }

    private static String contentExcerpt(Moment.MomentContent content) {
        if (content == null) {
            return null;
        }
        var htmlText = extractHtmlText(content.getHtml());
        if (StringUtils.hasText(htmlText)) {
            return truncate(htmlText);
        }
        var rawText = extractHtmlText(content.getRaw());
        if (StringUtils.hasText(rawText)) {
            return truncate(rawText);
        }
        return null;
    }

    private static String extractHtmlText(String html) {
        if (!StringUtils.hasText(html)) {
            return null;
        }
        var text = Jsoup.parse(html).text().replace('\u00a0', ' ').trim();
        return StringUtils.hasText(text) ? text : null;
    }

    private static String emotionExcerpt(Moment.MomentEmotion emotion) {
        if (emotion == null) {
            return null;
        }
        var parts = new ArrayList<String>(3);
        if (StringUtils.hasText(emotion.getMood())) {
            parts.add(emotion.getMood().trim());
        }
        if (StringUtils.hasText(emotion.getWeather())) {
            parts.add(emotion.getWeather().trim());
        }
        if (StringUtils.hasText(emotion.getLocation())) {
            parts.add(emotion.getLocation().trim());
        }
        if (parts.isEmpty()) {
            return null;
        }
        return truncate(String.join(" · ", parts));
    }

    private static String followUpExcerpt(List<Moment.MomentFollowUp> followUps) {
        if (followUps == null || followUps.isEmpty()) {
            return null;
        }
        for (var followUp : followUps) {
            if (followUp == null) {
                continue;
            }
            if (StringUtils.hasText(followUp.getContent())) {
                var normalized = followUp.getContent().trim().replaceAll("\\s+", " ");
                return truncate(normalized);
            }
            var htmlText = extractHtmlText(followUp.getHtml());
            if (StringUtils.hasText(htmlText)) {
                return truncate(htmlText);
            }
        }
        return null;
    }

    private static String truncate(String text) {
        if (text.codePointCount(0, text.length()) <= MAX_EXCERPT_CODE_POINTS) {
            return text;
        }
        var endIndex = text.offsetByCodePoints(0, MAX_EXCERPT_CODE_POINTS);
        return text.substring(0, endIndex).trim() + "...";
    }

    void createCommentSubscriptionForMoment(Moment moment) {
        var owner = moment.getSpec().getOwner();
        var interestReason = new Subscription.InterestReason();
        interestReason.setReasonType("new-comment-on-moment");
        interestReason.setExpression("props.momentOwner == '%s'".formatted(owner));
        var subscriber = new Subscription.Subscriber();
        subscriber.setName(owner);
        notificationCenter.subscribe(subscriber, interestReason).block();
    }

    @Override
    public Controller setupWith(ControllerBuilder builder) {
        final var moment = new Moment();
        return builder
            .extension(moment)
            .workerCount(5)
            .onAddMatcher(DefaultExtensionMatcher.builder(client, moment.groupVersionKind())
                .fieldSelector(
                    FieldSelector.of(equal(Moment.REQUIRE_SYNC_ON_STARTUP_INDEX_NAME, Boolean.TRUE))
                )
                .build()
            )
            .build();
    }
}
