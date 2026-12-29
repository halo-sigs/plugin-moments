package run.halo.moments.service;

import java.time.LocalDate;
import java.time.ZoneId;
import org.springframework.lang.Nullable;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import run.halo.app.extension.ListResult;
import run.halo.moments.ListedMoment;
import run.halo.moments.Moment;
import run.halo.moments.MomentQuery;
import run.halo.moments.MomentSummary;

/**
 * Service for {@link run.halo.moments.Moment}.
 *
 * @author LIlGG
 * @since 1.0.0
 */
public interface MomentService {
    Mono<ListResult<ListedMoment>> listMoment(MomentQuery query);

    Mono<Moment> create(Moment moment);

    Flux<String> listAllTags(MomentQuery query);

    Mono<ListedMoment> findMomentByName(String name);

    Mono<Moment> getByUsername(String momentName, String username);

    Mono<Moment> updateBy(Moment moment);

    Mono<Moment> deleteBy(Moment moment);

    /**
     * Aggregates overview metrics, tag frequencies, and daily publishing counts.
     *
     * @param days number of trailing days to include in daily counts (inclusive of today)
     * @param zoneId time zone used to group timestamps by calendar date
     * @return aggregated {@link MomentSummary}
     */
    default Mono<MomentSummary> getSummary(int days, ZoneId zoneId) {
        return getSummary(days, zoneId, null, null);
    }

    /**
     * Aggregates overview metrics, tag frequencies, and daily publishing counts, optionally scoped
     * to a single owner.
     *
     * @param days number of trailing days to include in daily counts (inclusive of today)
     * @param zoneId time zone used to group timestamps by calendar date
     * @param ownerName optional owner username; when non-blank, only moments owned by this user
     *                  are aggregated
     * @return aggregated {@link MomentSummary}
     */
    default Mono<MomentSummary> getSummary(int days, ZoneId zoneId, @Nullable String ownerName) {
        return getSummary(days, zoneId, ownerName, null);
    }

    /**
     * Aggregates overview metrics, tag frequencies, and daily publishing counts for a custom window
     * ending on {@code endDate} (inclusive), optionally scoped to a single owner.
     *
     * @param days number of days in the window (clamped to 1..366)
     * @param zoneId time zone used to group timestamps by calendar date
     * @param ownerName optional owner username; when non-blank, only moments owned by this user
     *                  are aggregated
     * @param endDate optional inclusive end calendar date; defaults to today in {@code zoneId}
     * @return aggregated {@link MomentSummary}
     */
    Mono<MomentSummary> getSummary(int days, ZoneId zoneId, @Nullable String ownerName,
        @Nullable LocalDate endDate);
}
