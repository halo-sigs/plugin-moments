package run.halo.moments.followup;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.function.Consumer;
import lombok.RequiredArgsConstructor;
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

    private final ReactiveExtensionClient client;

    public Mono<Moment> append(String name, String content, String username, boolean needsReview) {
        return append(name, content, null, username, needsReview);
    }

    public Mono<Moment> append(String name, String content, Instant createdAt, String username,
        boolean needsReview) {
        if (!validContent(content)) {
            return Mono.error(new ServerWebInputException("后续内容须为 1～1000 个字符"));
        }
        if (createdAt != null && createdAt.isAfter(Instant.now())) {
            return Mono.error(new ServerWebInputException("发布时间不能晚于当前时间"));
        }
        var followUp = new Moment.MomentFollowUp();
        followUp.setId(UUID.randomUUID().toString());
        followUp.setContent(content.strip());
        followUp.setCreatedAt(createdAt == null ? Instant.now() : createdAt);
        return updateFollowUps(name, username, needsReview, followUps -> {
            if (followUps.size() >= 100) {
                throw new ServerWebInputException("每条瞬间最多追加 100 条后续");
            }
            followUps.add(followUp);
        });
    }

    public Mono<Moment> update(String name, String followUpId, UpdateFollowUpRequest request,
        String username, boolean needsReview) {
        var content = request.content();
        var createdAt = request.createdAt();
        if (content == null && createdAt == null) {
            return Mono.error(new ServerWebInputException("请提供后续内容或发布时间"));
        }
        if (content != null && !validContent(content)) {
            return Mono.error(new ServerWebInputException("后续内容须为 1～1000 个字符"));
        }
        if (createdAt != null && createdAt.isAfter(Instant.now())) {
            return Mono.error(new ServerWebInputException("发布时间不能晚于当前时间"));
        }
        return updateFollowUps(name, username, needsReview, followUps -> {
            var target = findFollowUp(followUps, followUpId);
            if (content != null) {
                target.setContent(content.strip());
            }
            if (createdAt != null) {
                target.setCreatedAt(createdAt);
            }
        });
    }

    public Mono<Moment> delete(String name, String followUpId, String username) {
        return updateFollowUps(name, username, false,
            followUps -> followUps.remove(findFollowUp(followUps, followUpId)));
    }

    private static boolean validContent(String content) {
        return content != null && !content.isBlank() && content.strip().length() <= 1000;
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

    private Mono<Moment> updateFollowUps(String name, String username, boolean needsReview,
        Consumer<List<Moment.MomentFollowUp>> change) {
        if (username == null || username.isBlank() || AnonymousUserConst.isAnonymousUser(username)) {
            return Mono.error(new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        }
        return Mono.defer(() -> client.fetch(Moment.class, name)
                .filter(moment -> moment.getMetadata().getDeletionTimestamp() == null)
                .filter(moment -> moment.getSpec() != null
                    && Objects.equals(username, moment.getSpec().getOwner()))
                .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.NOT_FOUND,
                    "瞬间不存在或不属于当前用户")))
                .flatMap(moment -> {
                    var followUps = moment.getSpec().getFollowUps() == null
                        ? new ArrayList<Moment.MomentFollowUp>()
                        : new ArrayList<>(moment.getSpec().getFollowUps());
                    change.accept(followUps);
                    moment.getSpec().setFollowUps(followUps);
                    if (needsReview) {
                        moment.getSpec().setApproved(false);
                        moment.getSpec().setApprovedTime(null);
                    }
                    return client.update(moment);
                }))
            .retryWhen(Retry.max(3).filter(OptimisticLockingFailureException.class::isInstance)
                .onRetryExhaustedThrow((spec, signal) -> signal.failure()))
            .onErrorMap(OptimisticLockingFailureException.class,
                error -> new ResponseStatusException(HttpStatus.CONFLICT,
                    "瞬间已被修改，更新后续失败，请重试", error));
    }
}
