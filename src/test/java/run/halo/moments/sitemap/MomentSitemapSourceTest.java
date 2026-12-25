package run.halo.moments.sitemap;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.data.domain.Sort.Order.desc;
import static run.halo.app.extension.ExtensionUtil.notDeleting;
import static run.halo.app.extension.index.query.Queries.equal;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import reactor.core.publisher.Mono;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.ListResult;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.PageRequest;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.moments.Moment;
import run.halo.sitemap.SitemapEntry;

class MomentSitemapSourceTest {

    private ReactiveExtensionClient client;
    private MomentSitemapSource source;

    @BeforeEach
    void setUp() {
        client = mock(ReactiveExtensionClient.class);
        source = new MomentSitemapSource(client);
    }

    @Test
    void shouldMapPublicApprovedMomentsWithPagination() {
        var releaseTime = Instant.parse("2026-12-20T08:00:00Z");
        var createdTime = Instant.parse("2026-12-18T08:00:00Z");
        var momentWithReleaseTime = moment("moment-1", releaseTime, createdTime);
        var momentWithoutReleaseTime = moment("moment-2", null, createdTime);
        when(client.listBy(eq(Moment.class), any(ListOptions.class), any(PageRequest.class)))
            .thenReturn(Mono.just(new ListResult<>(2, 10, 25,
                List.of(momentWithReleaseTime, momentWithoutReleaseTime))));

        var page = source.list(2, 10).block();

        assertThat(source.name()).isEqualTo("moments");
        assertThat(page).isNotNull();
        assertThat(page.hasNext()).isTrue();
        assertThat(page.entries()).containsExactly(
            new SitemapEntry("/moments/moment-1", releaseTime),
            new SitemapEntry("/moments/moment-2", createdTime));

        var optionsCaptor = ArgumentCaptor.forClass(ListOptions.class);
        var pageCaptor = ArgumentCaptor.forClass(PageRequest.class);
        verify(client).listBy(eq(Moment.class), optionsCaptor.capture(), pageCaptor.capture());

        var expectedOptions = ListOptions.builder()
            .andQuery(notDeleting())
            .andQuery(equal("spec.approved", Boolean.TRUE))
            .andQuery(equal("spec.visible", Moment.MomentVisible.PUBLIC.name()))
            .build();
        assertThat(optionsCaptor.getValue()).isEqualTo(expectedOptions);
        assertThat(pageCaptor.getValue().getPageNumber()).isEqualTo(2);
        assertThat(pageCaptor.getValue().getPageSize()).isEqualTo(10);
        assertThat(pageCaptor.getValue().getSort().getOrderFor("spec.releaseTime"))
            .isEqualTo(desc("spec.releaseTime"));
        assertThat(pageCaptor.getValue().getSort().getOrderFor("metadata.name"))
            .isEqualTo(desc("metadata.name"));
    }

    @Test
    void shouldReturnLastPageWithoutNextPage() {
        var releaseTime = Instant.parse("2026-12-20T08:00:00Z");
        var moment = moment("moment-1", releaseTime, Instant.parse("2026-12-18T08:00:00Z"));
        when(client.listBy(eq(Moment.class), any(ListOptions.class), any(PageRequest.class)))
            .thenReturn(Mono.just(new ListResult<>(3, 10, 21, List.of(moment))));

        var page = source.list(3, 10).block();

        assertThat(page).isNotNull();
        assertThat(page.hasNext()).isFalse();
        assertThat(page.entries()).containsExactly(
            new SitemapEntry("/moments/moment-1", releaseTime));
    }

    private static Moment moment(String name, Instant releaseTime, Instant creationTimestamp) {
        var metadata = new Metadata();
        metadata.setName(name);
        metadata.setCreationTimestamp(creationTimestamp);
        var spec = new Moment.MomentSpec();
        spec.setReleaseTime(releaseTime);
        spec.setApproved(Boolean.TRUE);
        spec.setVisible(Moment.MomentVisible.PUBLIC);
        var moment = new Moment();
        moment.setMetadata(metadata);
        moment.setSpec(spec);
        return moment;
    }
}
