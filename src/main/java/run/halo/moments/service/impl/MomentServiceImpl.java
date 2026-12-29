package run.halo.moments.service.impl;

import static run.halo.app.extension.index.query.Queries.and;
import static run.halo.app.extension.index.query.Queries.equal;
import static run.halo.app.extension.index.query.Queries.isNull;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.TreeMap;
import lombok.RequiredArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springframework.data.domain.Sort;
import org.springframework.lang.Nullable;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.util.Assert;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import run.halo.app.core.extension.Counter;
import run.halo.app.core.extension.User;
import run.halo.app.extension.ExtensionUtil;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.ListResult;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.app.extension.router.selector.FieldSelector;
import run.halo.moments.Contributor;
import run.halo.moments.ListedMoment;
import run.halo.moments.Moment;
import run.halo.moments.MomentQuery;
import run.halo.moments.MomentSummary;
import run.halo.moments.Stats;
import run.halo.moments.exception.NotFoundException;
import run.halo.moments.service.MomentService;
import run.halo.moments.util.MeterUtils;

/**
 * Listed moment.
 *
 * @author LIlGG
 * @author guqing
 * @since 1.0.0
 */
@Component
@RequiredArgsConstructor
public class MomentServiceImpl implements MomentService {

    private final ReactiveExtensionClient client;

    @Override
    public Mono<ListResult<ListedMoment>> listMoment(MomentQuery query) {
        return client.listBy(Moment.class, query.toListOptions(), query.toPageRequest())
            .flatMap(listResult -> Flux.fromStream(listResult.get())
                .concatMap(this::toListedMoment)
                .collectList()
                .map(list -> new ListResult<>(listResult.getPage(), listResult.getSize(),
                    listResult.getTotal(), list)
                )
            );
    }

    @Override
    public Mono<Moment> create(Moment moment) {
        moment.getSpec().setFollowUps(null);
        if (Objects.isNull(moment.getSpec().getReleaseTime())) {
            moment.getSpec().setReleaseTime(Instant.now());
        }

        if (Objects.isNull(moment.getSpec().getVisible())) {
            moment.getSpec().setVisible(Moment.MomentVisible.PUBLIC);
        }

        return getContextUser()
            .flatMap(user -> {
                moment.getSpec().setOwner(user.getMetadata().getName());
                return client.create(moment);
            });
    }

    @Override
    public Flux<String> listAllTags(MomentQuery query) {
        return client.listAll(Moment.class, query.toListOptions(),
                Sort.by("metadata.name").descending())
            .flatMapIterable(moment -> {
                var tags = moment.getSpec().getTags();
                return Objects.requireNonNullElseGet(tags, List::of);
            })
            .distinct();
    }

    @Override
    public Mono<ListedMoment> findMomentByName(String name) {
        return client.fetch(Moment.class, name)
            .switchIfEmpty(Mono.error(new NotFoundException("Moment not found.")))
            .flatMap(this::toListedMoment);
    }

    @Override
    public Mono<Moment> getByUsername(String momentName, String username) {
        return client.get(Moment.class, momentName)
            .filter(post -> post.getSpec() != null)
            .filter(post -> Objects.equals(username, post.getSpec().getOwner()));
    }

    @Override
    public Mono<Moment> deleteBy(Moment moment) {
        return client.delete(moment);
    }

    @Override
    public Mono<Moment> updateBy(Moment moment) {
        return client.update(moment);
    }

    @Override
    public Mono<MomentSummary> getSummary(int days, ZoneId zoneId, @Nullable String ownerName,
        @Nullable LocalDate endDate) {
        var safeDays = Math.min(Math.max(days, 1), 366);
        var effectiveZone = zoneId == null ? ZoneId.of("UTC") : zoneId;
        var effectiveEndDay = endDate == null ? LocalDate.now(effectiveZone) : endDate;
        var startDay = effectiveEndDay.minusDays(safeDays - 1L);
        var normalizedOwner = StringUtils.trimToNull(ownerName);

        var condition = isNull("metadata.deletionTimestamp");
        if (normalizedOwner != null) {
            condition = and(condition, equal("spec.owner", normalizedOwner));
        }

        var listOptions = new ListOptions();
        listOptions.setFieldSelector(FieldSelector.of(condition));

        return client.listAll(Moment.class, listOptions, Sort.unsorted())
            .filter(moment -> !ExtensionUtil.isDeleted(moment))
            .filter(moment -> normalizedOwner == null
                || (moment.getSpec() != null && normalizedOwner.equals(moment.getSpec().getOwner())))
            .collectList()
            .map(moments -> aggregateSummary(moments, startDay, effectiveEndDay, effectiveZone));
    }

    private MomentSummary aggregateSummary(List<Moment> moments, LocalDate startDay,
        LocalDate endDay, ZoneId zoneId) {
        long total = 0L;
        long publicCount = 0L;
        long privateCount = 0L;
        long pendingCount = 0L;
        long mediaCount = 0L;
        Map<String, Long> tagCounts = new HashMap<>();
        Map<String, Long> dailyCounts = new TreeMap<>();

        for (var moment : moments) {
            if (moment == null || moment.getSpec() == null) {
                continue;
            }
            var spec = moment.getSpec();
            total++;

            if (!moment.isApproved()) {
                pendingCount++;
            } else if (moment.isPubliclyVisible()) {
                publicCount++;
            }

            if (Moment.MomentVisible.PRIVATE.equals(spec.getVisible())) {
                privateCount++;
            }

            if (hasMedia(spec)) {
                mediaCount++;
            }

            collectTags(spec, tagCounts);
            collectDailyCount(moment, startDay, endDay, zoneId, dailyCounts);
        }

        var sortedTags = tagCounts.entrySet().stream()
            .map(entry -> new MomentSummary.TagStat(entry.getKey(), entry.getValue()))
            .sorted(Comparator.comparingLong(MomentSummary.TagStat::count).reversed()
                .thenComparing(MomentSummary.TagStat::name))
            .toList();

        return new MomentSummary(
            total,
            publicCount,
            privateCount,
            pendingCount,
            mediaCount,
            dailyCounts.size(),
            dailyCounts,
            sortedTags
        );
    }

    private boolean hasMedia(Moment.MomentSpec spec) {
        var content = spec.getContent();
        if (content == null || content.getMedium() == null) {
            return false;
        }
        return !content.getMedium().isEmpty();
    }

    private void collectTags(Moment.MomentSpec spec, Map<String, Long> tagCounts) {
        var tags = spec.getTags();
        if (tags == null || tags.isEmpty()) {
            return;
        }
        for (var tag : tags) {
            if (StringUtils.isBlank(tag)) {
                continue;
            }
            tagCounts.merge(tag.trim(), 1L, Long::sum);
        }
    }

    private void collectDailyCount(Moment moment, LocalDate startDay, LocalDate endDay,
        ZoneId zoneId, Map<String, Long> dailyCounts) {
        var timestamp = moment.getSpec().getReleaseTime();
        if (timestamp == null && moment.getMetadata() != null) {
            timestamp = moment.getMetadata().getCreationTimestamp();
        }
        if (timestamp == null) {
            return;
        }
        var day = timestamp.atZone(zoneId).toLocalDate();
        if (day.isBefore(startDay) || day.isAfter(endDay)) {
            return;
        }
        dailyCounts.merge(day.toString(), 1L, Long::sum);
    }

    private Mono<ListedMoment> toListedMoment(Moment moment) {
        ListedMoment.ListedMomentBuilder momentBuilder = ListedMoment.builder()
            .moment(moment);
        return Mono.just(momentBuilder)
            .map(ListedMoment.ListedMomentBuilder::build)
            .flatMap(lm -> fetchStats(moment)
                .doOnNext(lm::setStats)
                .thenReturn(lm))
            .flatMap(lm -> setOwner(moment.getSpec().getOwner(), lm));
    }

    private Mono<ListedMoment> setOwner(String owner, ListedMoment moment) {
        return client.fetch(User.class, owner)
            .map(user -> {
                Contributor contributor = new Contributor();
                contributor.setName(user.getMetadata().getName());
                contributor.setDisplayName(user.getSpec().getDisplayName());
                contributor.setAvatar(user.getSpec().getAvatar());
                return contributor;
            })
            .doOnNext(moment::setOwner)
            .thenReturn(moment);
    }

    private Mono<Stats> fetchStats(Moment moment) {
        Assert.notNull(moment, "The moment must not be null.");
        String name = moment.getMetadata().getName();
        return client.fetch(Counter.class, MeterUtils.nameOf(Moment.class, name))
            .map(counter -> Stats.builder()
                .upvote(counter.getUpvote())
                .totalComment(counter.getTotalComment())
                .approvedComment(counter.getApprovedComment())
                .build())
            .defaultIfEmpty(Stats.empty());

    }

    protected Mono<User> getContextUser() {
        return ReactiveSecurityContextHolder.getContext()
            .flatMap(ctx -> {
                var name = ctx.getAuthentication().getName();
                return client.fetch(User.class, name);
            });
    }
}
