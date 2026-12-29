package run.halo.moments;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.test.web.reactive.server.WebTestClient;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.moments.followup.MomentFollowUpService;
import run.halo.moments.service.MomentService;
import run.halo.moments.service.impl.MomentServiceImpl;

class MomentSummaryEndpointTest {

    @Test
    void aggregatesCountsTagsAndDailyActivityWithTimezone() {
        var client = mock(ReactiveExtensionClient.class);
        var zone = ZoneId.of("Asia/Shanghai");
        var today = LocalDate.now(zone);
        var yesterday = today.minusDays(1);
        var outsideRange = today.minusDays(100);

        var publicWithMedia = createMoment("m-1", true, Moment.MomentVisible.PUBLIC,
            today.atTime(10, 0).atZone(zone).toInstant(), Set.of("开发/Halo", "设计"), true);
        var privateMoment = createMoment("m-2", true, Moment.MomentVisible.PRIVATE,
            today.atTime(12, 0).atZone(zone).toInstant(), Set.of("开发/Halo"), false);
        var pendingMoment = createMoment("m-3", false, Moment.MomentVisible.PUBLIC,
            yesterday.atTime(20, 0).atZone(zone).toInstant(), Set.of("随笔"), false);
        var oldMoment = createMoment("m-4", true, Moment.MomentVisible.PUBLIC,
            outsideRange.atTime(9, 0).atZone(zone).toInstant(), Set.of("随笔"), false);
        var deletedMoment = createMoment("m-5", true, Moment.MomentVisible.PUBLIC,
            today.atTime(11, 0).atZone(zone).toInstant(), Set.of("已删除"), true);
        deletedMoment.getMetadata().setDeletionTimestamp(Instant.now());

        when(client.listAll(eq(Moment.class), any(), any()))
            .thenReturn(Flux.just(publicWithMedia, privateMoment, pendingMoment, oldMoment,
                deletedMoment));

        var service = new MomentServiceImpl(client);
        var summary = service.getSummary(84, zone).block();

        assertThat(summary).isNotNull();
        assertThat(summary.total()).isEqualTo(4L);
        assertThat(summary.publicCount()).isEqualTo(2L);
        assertThat(summary.privateCount()).isEqualTo(1L);
        assertThat(summary.pendingCount()).isEqualTo(1L);
        assertThat(summary.mediaCount()).isEqualTo(1L);
        assertThat(summary.activeDays()).isEqualTo(2L);
        assertThat(summary.dailyCounts()).containsEntry(today.toString(), 2L)
            .containsEntry(yesterday.toString(), 1L)
            .doesNotContainKey(outsideRange.toString());
        assertThat(summary.tags()).containsExactly(
            new MomentSummary.TagStat("开发/Halo", 2L),
            new MomentSummary.TagStat("随笔", 2L),
            new MomentSummary.TagStat("设计", 1L)
        );
    }

    @Test
    void aggregatesSummaryScopedToSingleOwner() {
        var client = mock(ReactiveExtensionClient.class);
        var zone = ZoneId.of("Asia/Shanghai");
        var today = LocalDate.now(zone);

        var aliceMoment = createMoment("m-a", false, Moment.MomentVisible.PUBLIC,
            today.atTime(10, 0).atZone(zone).toInstant(), Set.of("随笔"), false);
        aliceMoment.getSpec().setOwner("alice");
        var bobMoment = createMoment("m-b", true, Moment.MomentVisible.PUBLIC,
            today.atTime(11, 0).atZone(zone).toInstant(), Set.of("开发"), true);
        bobMoment.getSpec().setOwner("bob");

        when(client.listAll(eq(Moment.class), any(), any()))
            .thenReturn(Flux.just(aliceMoment, bobMoment));

        var service = new MomentServiceImpl(client);
        var summary = service.getSummary(84, zone, "alice").block();

        assertThat(summary).isNotNull();
        assertThat(summary.total()).isEqualTo(1L);
        assertThat(summary.pendingCount()).isEqualTo(1L);
        assertThat(summary.mediaCount()).isEqualTo(0L);
        assertThat(summary.tags()).containsExactly(new MomentSummary.TagStat("随笔", 1L));
    }

    @Test
    void summaryRouteHandlesValidAndFallbackParameters() {
        var momentService = mock(MomentService.class);
        var followUpService = mock(MomentFollowUpService.class);
        var expected = new MomentSummary(3, 2, 1, 0, 1, 2, Map.of("2026-12-26", 2L), List.of());
        when(momentService.getSummary(any(Integer.class), any(ZoneId.class), eq(null), any()))
            .thenReturn(Mono.just(expected));

        var webClient = WebTestClient.bindToRouterFunction(
            new MomentEndpoint(momentService, followUpService).endpoint()
        ).build();

        webClient.get().uri("/moments/summary?days=500&timezone=Invalid/Zone&endDate=2025-12-31")
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.total").isEqualTo(3)
            .jsonPath("$.mediaCount").isEqualTo(1);

        verify(momentService).getSummary(366, ZoneOffset.UTC, null, LocalDate.of(2025, 12, 31));
    }

    @Test
    void aggregatesHistoricalEndDateWindowWhilePreservingTotalCounts() {
        var client = mock(ReactiveExtensionClient.class);
        var zone = ZoneId.of("Asia/Shanghai");

        var year2025 = createMoment("m-2025", true, Moment.MomentVisible.PUBLIC,
            LocalDate.of(2025, 6, 15).atTime(10, 0).atZone(zone).toInstant(), Set.of("归档"), false);
        var year2026 = createMoment("m-2026", true, Moment.MomentVisible.PUBLIC,
            LocalDate.of(2026, 3, 2).atTime(10, 0).atZone(zone).toInstant(), Set.of("开发"), false);

        when(client.listAll(eq(Moment.class), any(), any()))
            .thenReturn(Flux.just(year2025, year2026));

        var service = new MomentServiceImpl(client);
        var summary = service.getSummary(365, zone, null, LocalDate.of(2025, 12, 31)).block();

        assertThat(summary).isNotNull();
        assertThat(summary.total()).isEqualTo(2L);
        assertThat(summary.activeDays()).isEqualTo(1L);
        assertThat(summary.dailyCounts()).containsExactly(Map.entry("2025-06-15", 1L));
    }

    @Test
    void queryParsesHasMediaAndKeywordFilters() {
        var exchange = MockServerWebExchange.from(
            MockServerHttpRequest.get("/moments?hasMedia=true&keyword=halo&tag=开发").build()
        );
        var query = new MomentQuery(exchange);

        assertThat(query.getHasMedia()).isTrue();
        assertThat(query.getKeyword()).isEqualTo("halo");
        assertThat(query.getTag()).isEqualTo("开发");
        assertThat(query.toListOptions().getFieldSelector()).isNotNull();
        var releaseTimeOrder = query.toPageRequest().getSort().getOrderFor("spec.releaseTime");
        assertThat(releaseTimeOrder).isNotNull();
        assertThat(releaseTimeOrder.isDescending()).isTrue();
    }

    @Test
    void extractsHierarchicalTagPrefixesWithoutFalseMatches() {
        var prefixes = MomentsPlugin.extractTagPrefixes(Set.of("开发/Halo/UI", "移动端", " "));
        assertThat(prefixes).containsExactlyInAnyOrder("开发", "开发/Halo", "开发/Halo/UI", "移动端");

        var malformed = MomentsPlugin.extractTagPrefixes(Set.of("开发//Halo", "笔记/"));
        assertThat(malformed)
            .containsExactlyInAnyOrder("开发//Halo", "开发", "开发/Halo", "笔记/", "笔记")
            .doesNotContain("开发/");

        assertThat(MomentsPlugin.extractTagPrefixes(null)).isEmpty();
    }

    @Test
    void extractsPlainContentTextForKeywordSearch() {
        var content = new Moment.MomentContent();
        content.setHtml("<p>Hello&nbsp;<strong>Halo</strong> 瞬间</p>");
        assertThat(MomentsPlugin.extractContentText(content)).isEqualTo("Hello Halo 瞬间");

        var rawOnly = new Moment.MomentContent();
        rawOnly.setRaw("<p>Fallback raw</p>");
        assertThat(MomentsPlugin.extractContentText(rawOnly)).isEqualTo("Fallback raw");
        assertThat(MomentsPlugin.extractContentText(null)).isNull();
    }

    private static Moment createMoment(String name, boolean approved,
        Moment.MomentVisible visible, Instant releaseTime, Set<String> tags, boolean hasMedia) {
        var moment = new Moment();
        var metadata = new Metadata();
        metadata.setName(name);
        moment.setMetadata(metadata);

        var content = new Moment.MomentContent();
        content.setRaw("<p>test</p>");
        content.setHtml("<p>test</p>");
        if (hasMedia) {
            var media = new Moment.MomentMedia();
            media.setType(Moment.MomentMediaType.PHOTO);
            media.setUrl("/upload/demo.jpg");
            content.setMedium(List.of(media));
        }

        var spec = new Moment.MomentSpec();
        spec.setOwner("admin");
        spec.setApproved(approved);
        spec.setVisible(visible);
        spec.setReleaseTime(releaseTime);
        spec.setTags(tags);
        spec.setContent(content);
        moment.setSpec(spec);
        return moment;
    }
}
