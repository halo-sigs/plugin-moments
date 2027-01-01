package run.halo.moments;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.data.domain.Sort.Order.asc;
import static org.springframework.data.domain.Sort.Order.desc;

import java.util.List;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import run.halo.moments.finders.impl.MomentFinderImpl;

class MomentPinningTest {

    @ParameterizedTest
    @ValueSource(strings = {"", "&sort=&sort="})
    void sortsPinnedMomentsBeforePaginatingByReleaseTime(String sortParams) {
        var exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/moments?page=2&size=5" + sortParams).build());
        var finderQuery = new MomentFinderImpl.MomentQuery();
        finderQuery.setPage(2);
        finderQuery.setSize(5);

        for (var request : List.of(new MomentQuery(exchange).toPageRequest(),
            new MomentPublicQuery(exchange).toPageRequest(), finderQuery.toPageRequest())) {
            assertThat(request.getPageNumber()).isEqualTo(2);
            assertThat(request.getPageSize()).isEqualTo(5);
            assertThat(request.getSort()).startsWith(desc("spec.pinned"), desc("spec.releaseTime"));
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"sort=spec.releaseTime,asc", "sort=&sort=spec.releaseTime,asc"})
    void honorsExplicitSortOrder(String sortParams) {
        var exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/moments?" + sortParams).build());
        var finderQuery = new MomentFinderImpl.MomentQuery();
        finderQuery.setSort(List.of("spec.releaseTime,asc"));

        for (var request : List.of(new MomentQuery(exchange).toPageRequest(),
            new MomentPublicQuery(exchange).toPageRequest(), finderQuery.toPageRequest())) {
            assertThat(request.getSort()).startsWith(asc("spec.releaseTime"));
        }
    }
}
