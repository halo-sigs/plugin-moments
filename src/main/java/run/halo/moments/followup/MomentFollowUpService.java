package run.halo.moments.followup;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;
import org.jsoup.Jsoup;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.server.ServerWebInputException;
import reactor.core.publisher.Mono;
import reactor.util.retry.Retry;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.app.infra.AnonymousUserConst;
import run.halo.moments.Moment;

@Component
@RequiredArgsConstructor
public class MomentFollowUpService {

    private static final int MAX_PLAIN_TEXT_LENGTH = 1000;
    private static final int MAX_HTML_LENGTH = 65_535;
    private static final int MAX_FOLLOW_UPS = 100;

    private final ReactiveExtensionClient client;

    /**
     * Execution policy for follow-up mutations.
     *
     * @param username authenticated operator username
     * @param requireOwner whether the operator must be the moment owner ({@code true} for UC,
     *     {@code false} for Console managers)
     * @param needsReview whether the mutation resets the moment to pending review
     */
    public record FollowUpPolicy(String username, boolean requireOwner, boolean needsReview) {

        /**
         * Creates a policy for a Console manager who can manage follow-ups on any active moment.
         *
         * @param username authenticated Console manager username
         * @return Console manager policy
         */
        public static FollowUpPolicy forConsoleManager(String username) {
            return new FollowUpPolicy(username, false, false);
        }

        /**
         * Creates an owner-scoped policy for User Center operations.
         *
         * @param username authenticated moment owner username
         * @param needsReview whether the mutation resets approval state
         * @return owner-scoped policy
         */
        public static FollowUpPolicy forOwner(String username, boolean needsReview) {
            return new FollowUpPolicy(username, true, needsReview);
        }
    }

    /**
     * Appends a new follow-up (HTML or plain text) to an active moment according to {@code policy}.
     * HTML content is sanitized with {@link FollowUpHtmlSanitizer} before persisting and inline
     * {@code <a class="tag">} tags are synchronized into {@code moment.spec.tags}.
     *
     * <pre>{@code
     * followUpService.append("moment-1", new FollowUpRequest(null, "<p>更新</p>", null),
     *     MomentFollowUpService.FollowUpPolicy.forConsoleManager("admin"));
     * }</pre>
     *
     * @param name moment metadata name
     * @param request follow-up payload containing {@code html} or {@code content} and optional time
     * @param policy operator identity, ownership requirement, and review policy
     * @return updated {@link Moment}
     * @throws ServerWebInputException (400) when payload is empty, oversized, has a future time, or
     *     exceeds 100 follow-ups
     * @throws ResponseStatusException (401/404/409) when unauthenticated, target is missing or
     *     unauthorized, or optimistic-lock retries are exhausted
     */
    public Mono<Moment> append(String name, FollowUpRequest request, FollowUpPolicy policy) {
        if (request == null) {
            return Mono.error(new ServerWebInputException("请输入后续内容"));
        }
        ResolvedBody resolved;
        try {
            resolved = resolveBody(request.content(), request.html(), true);
        } catch (ServerWebInputException error) {
            return Mono.error(error);
        }
        var createdAt = request.createdAt();
        if (createdAt != null && createdAt.isAfter(Instant.now())) {
            return Mono.error(new ServerWebInputException("发布时间不能晚于当前时间"));
        }
        var followUp = new Moment.MomentFollowUp();
        followUp.setId(UUID.randomUUID().toString());
        followUp.setContent(resolved.content());
        followUp.setHtml(resolved.html());
        followUp.setCreatedAt(createdAt == null ? Instant.now() : createdAt);
        return updateFollowUps(name, policy, followUps -> {
            if (followUps.size() >= MAX_FOLLOW_UPS) {
                throw new ServerWebInputException("每条瞬间最多追加 100 条后续");
            }
            followUps.add(followUp);
        });
    }

    /**
     * Updates the body and/or publication time of an existing follow-up according to {@code policy}.
     * HTML content is sanitized with {@link FollowUpHtmlSanitizer} and inline tag changes are
     * synchronized into {@code moment.spec.tags}.
     *
     * <pre>{@code
     * followUpService.update("moment-1", "fu-1",
     *     new UpdateFollowUpRequest(null, "<p>修订内容</p>", null),
     *     MomentFollowUpService.FollowUpPolicy.forOwner("alice", true));
     * }</pre>
     *
     * @param name moment metadata name
     * @param followUpId identifier of the follow-up to update
     * @param request partial update payload
     * @param policy operator identity, ownership requirement, and review policy
     * @return updated {@link Moment}
     * @throws ServerWebInputException (400) when no valid field is provided, body is invalid, or
     *     timestamp is in the future
     * @throws ResponseStatusException (401/404/409) when unauthenticated, moment/follow-up is not
     *     found, or optimistic-lock retries are exhausted
     */
    public Mono<Moment> update(String name, String followUpId, UpdateFollowUpRequest request,
        FollowUpPolicy policy) {
        if (request == null) {
            return Mono.error(new ServerWebInputException("请提供后续内容或发布时间"));
        }
        var createdAt = request.createdAt();
        if (request.content() == null && request.html() == null && createdAt == null) {
            return Mono.error(new ServerWebInputException("请提供后续内容或发布时间"));
        }
        ResolvedBody resolved;
        try {
            resolved = resolveBody(request.content(), request.html(), false);
        } catch (ServerWebInputException error) {
            return Mono.error(error);
        }
        if (createdAt != null && createdAt.isAfter(Instant.now())) {
            return Mono.error(new ServerWebInputException("发布时间不能晚于当前时间"));
        }
        return updateFollowUps(name, policy, followUps -> {
            var target = findFollowUp(followUps, followUpId);
            if (resolved != null) {
                target.setContent(resolved.content());
                target.setHtml(resolved.html());
            }
            if (createdAt != null) {
                target.setCreatedAt(createdAt);
            }
        });
    }

    /**
     * Deletes an existing follow-up from an active moment according to {@code policy} and removes
     * tags that were only referenced by the deleted follow-up.
     *
     * <pre>{@code
     * followUpService.delete("moment-1", "fu-1",
     *     MomentFollowUpService.FollowUpPolicy.forConsoleManager("admin"));
     * }</pre>
     *
     * @param name moment metadata name
     * @param followUpId identifier of the follow-up to delete
     * @param policy operator identity and ownership requirement
     * @return updated {@link Moment}
     * @throws ServerWebInputException (400) when {@code followUpId} is blank
     * @throws ResponseStatusException (401/404/409) when unauthenticated, moment/follow-up is not
     *     found, or optimistic-lock retries are exhausted
     */
    public Mono<Moment> delete(String name, String followUpId, FollowUpPolicy policy) {
        return updateFollowUps(name, policy,
            followUps -> followUps.remove(findFollowUp(followUps, followUpId)));
    }

    private record ResolvedBody(String content, String html) {
    }

    private static ResolvedBody resolveBody(String content, String html, boolean required) {
        if (html != null) {
            var trimmedHtml = html.strip();
            if (trimmedHtml.isEmpty() || trimmedHtml.length() > MAX_HTML_LENGTH) {
                throw new ServerWebInputException("后续内容不能为空且不能超过 65535 个字符");
            }
            var sanitizedHtml = FollowUpHtmlSanitizer.sanitize(trimmedHtml);
            if (sanitizedHtml.isEmpty() || sanitizedHtml.length() > MAX_HTML_LENGTH) {
                throw new ServerWebInputException("请输入后续内容");
            }
            var doc = Jsoup.parseBodyFragment(sanitizedHtml);
            var plainText = doc.text().replace('\u00a0', ' ').trim();
            if (!FollowUpHtmlSanitizer.hasMeaningfulContent(doc, plainText)) {
                throw new ServerWebInputException("请输入后续内容");
            }
            return new ResolvedBody(plainText, sanitizedHtml);
        }
        if (content != null) {
            if (!validPlainText(content)) {
                throw new ServerWebInputException("后续内容须为 1～1000 个字符");
            }
            return new ResolvedBody(content.strip(), null);
        }
        if (required) {
            throw new ServerWebInputException("请输入后续内容");
        }
        return null;
    }

    private static boolean validPlainText(String content) {
        return !content.isBlank() && content.strip().length() <= MAX_PLAIN_TEXT_LENGTH;
    }

    private static Moment.MomentFollowUp findFollowUp(List<Moment.MomentFollowUp> followUps,
        String followUpId) {
        if (followUpId == null || followUpId.isBlank()) {
            throw new ServerWebInputException("缺少后续编号");
        }
        return followUps.stream()
            .filter(item -> item != null && followUpId.equals(item.getId()))
            .findFirst()
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "后续不存在"));
    }

    /**
     * Extracts all inline tag names ({@code <a class="tag">...</a>}) from a list of follow-ups.
     *
     * @param followUps follow-up list, may be null or empty
     * @return ordered set of distinct tag names
     */
    public static Set<String> extractTagsFromFollowUps(List<Moment.MomentFollowUp> followUps) {
        if (followUps == null || followUps.isEmpty()) {
            return Set.of();
        }
        var tags = new LinkedHashSet<String>();
        for (var followUp : followUps) {
            if (followUp == null) {
                continue;
            }
            tags.addAll(extractTagsFromHtml(followUp.getHtml()));
        }
        return tags;
    }

    private static Set<String> extractTagsFromMomentContent(Moment.MomentContent content) {
        if (content == null) {
            return Set.of();
        }
        var tags = new LinkedHashSet<String>();
        tags.addAll(extractTagsFromHtml(content.getHtml()));
        tags.addAll(extractTagsFromHtml(content.getRaw()));
        return tags;
    }

    private static Set<String> extractTagsFromHtml(String html) {
        if (html == null || html.isBlank()) {
            return Set.of();
        }
        var tags = new LinkedHashSet<String>();
        var doc = Jsoup.parseBodyFragment(html);
        for (var element : doc.select("a.tag")) {
            var text = element.text().trim();
            if (!text.isEmpty()) {
                tags.add(text);
            }
        }
        return tags;
    }

    private static void syncFollowUpTags(Moment.MomentSpec spec,
        Set<String> previousFollowUpTags, Set<String> nextFollowUpTags) {
        if (previousFollowUpTags.equals(nextFollowUpTags)) {
            return;
        }
        var mainContentTags = extractTagsFromMomentContent(spec.getContent());
        var existingTags = spec.getTags();
        var mergedTags = existingTags == null
            ? new LinkedHashSet<String>()
            : new LinkedHashSet<>(existingTags);
        for (var removedTag : previousFollowUpTags) {
            if (!nextFollowUpTags.contains(removedTag) && !mainContentTags.contains(removedTag)) {
                mergedTags.remove(removedTag);
            }
        }
        mergedTags.addAll(nextFollowUpTags);
        spec.setTags(mergedTags);
    }

    private Mono<Moment> updateFollowUps(String name, FollowUpPolicy policy,
        Consumer<List<Moment.MomentFollowUp>> change) {
        if (policy == null || isUnauthenticated(policy.username())) {
            return Mono.error(new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        }
        var notFoundMessage = policy.requireOwner() ? "瞬间不存在或不属于当前用户" : "瞬间不存在";
        return Mono.defer(() -> client.fetch(Moment.class, name)
                .filter(moment -> isEditableTarget(moment, policy))
                .switchIfEmpty(Mono.error(
                    new ResponseStatusException(HttpStatus.NOT_FOUND, notFoundMessage)))
                .flatMap(moment -> {
                    var spec = moment.getSpec();
                    var followUps = spec.getFollowUps() == null
                        ? new ArrayList<Moment.MomentFollowUp>()
                        : new ArrayList<>(spec.getFollowUps());
                    var previousFollowUpTags = extractTagsFromFollowUps(followUps);
                    change.accept(followUps);
                    spec.setFollowUps(followUps);
                    var nextFollowUpTags = extractTagsFromFollowUps(followUps);
                    syncFollowUpTags(spec, previousFollowUpTags, nextFollowUpTags);
                    if (policy.needsReview()) {
                        spec.setApproved(false);
                        spec.setApprovedTime(null);
                    }
                    return client.update(moment);
                }))
            .retryWhen(Retry.max(3).filter(OptimisticLockingFailureException.class::isInstance)
                .onRetryExhaustedThrow((spec, signal) -> signal.failure()))
            .onErrorMap(OptimisticLockingFailureException.class,
                error -> new ResponseStatusException(HttpStatus.CONFLICT,
                    "瞬间已被修改，更新后续失败，请重试", error));
    }

    private static boolean isUnauthenticated(String username) {
        return username == null
            || username.isBlank()
            || AnonymousUserConst.isAnonymousUser(username);
    }

    private static boolean isEditableTarget(Moment moment, FollowUpPolicy policy) {
        if (moment.getMetadata().getDeletionTimestamp() != null) {
            return false;
        }
        if (moment.getSpec() == null) {
            return false;
        }
        if (!policy.requireOwner()) {
            return true;
        }
        return Objects.equals(policy.username(), moment.getSpec().getOwner());
    }
}
