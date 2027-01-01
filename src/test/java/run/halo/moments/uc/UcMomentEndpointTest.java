package run.halo.moments.uc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.test.web.reactive.server.WebTestClient;
import reactor.core.publisher.Mono;
import run.halo.app.extension.Metadata;
import run.halo.app.infra.AnonymousUserConst;
import run.halo.moments.Moment;
import run.halo.moments.MomentSummary;
import run.halo.moments.followup.MomentFollowUpService;
import run.halo.moments.service.MomentService;
import run.halo.moments.service.RoleService;

class UcMomentEndpointTest {

    @Test
    void cannotPinAMomentOnCreationEvenWithAutomaticApproval() {
        var service = mock(MomentService.class);
        when(service.create(any())).thenAnswer(invocation -> Mono.just(invocation.getArgument(0)));
        var roles = mock(RoleService.class);
        when(roles.joint(any(), any())).thenReturn(Mono.just(true));
        var endpoint = new UcMomentEndpoint(service, roles, mock(MomentFollowUpService.class));
        var client = WebTestClient.bindToRouterFunction(endpoint.endpoint())
            .webFilter((exchange, chain) -> chain.filter(exchange).contextWrite(
                ReactiveSecurityContextHolder.withAuthentication(
                    new UsernamePasswordAuthenticationToken("alice", ""))))
            .build();

        client.post().uri("/moments")
            .header("Content-Type", "application/json")
            .bodyValue("""
                {"apiVersion":"moment.halo.run/v1alpha1","kind":"Moment",
                 "metadata":{"name":"moment-test"},
                 "spec":{"content":{"raw":"new"},"owner":"alice","pinned":true}}
                """)
            .exchange().expectStatus().isOk()
            .expectBody().jsonPath("$.spec.pinned").isEqualTo(false);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = "2026-08-01T00:00:00Z")
    void shouldPreserveOmittedReleaseTimeAndAcceptExplicitChanges(String releaseTime) {
        var service = mock(MomentService.class);
        var original = new Moment();
        original.setSpec(new Moment.MomentSpec());
        original.getSpec().setOwner("alice");
        var latestReleaseTime = Instant.parse("2026-09-01T00:00:00Z");
        original.getSpec().setReleaseTime(latestReleaseTime);
        original.getSpec().setPinned(true);
        var later = new Moment.MomentFollowUp();
        later.setId("latest-follow-up");
        later.setContent("最新的后续不能被旧编辑器覆盖");
        later.setHtml("<p>最新的后续 <a class=\"tag\" href=\"/moments?tag=%E5%90%8E%E7%BB%AD%E6%A0%87%E7%AD%BE\">后续标签</a></p>");
        original.getSpec().setFollowUps(java.util.List.of(later));
        when(service.getByUsername("moment-test", "alice")).thenReturn(Mono.just(original));
        when(service.updateBy(any())).thenAnswer(invocation -> Mono.just(invocation.getArgument(0)));

        var endpoint = new UcMomentEndpoint(service, mock(RoleService.class),
            mock(MomentFollowUpService.class));
        var client = WebTestClient.bindToRouterFunction(endpoint.endpoint())
            .webFilter((exchange, chain) -> chain.filter(exchange).contextWrite(
                ReactiveSecurityContextHolder.withAuthentication(
                    new UsernamePasswordAuthenticationToken("alice", ""))))
            .build();
        var update = new Moment();
        var metadata = new Metadata();
        metadata.setName("moment-test");
        update.setMetadata(metadata);
        update.setSpec(new Moment.MomentSpec());
        update.getSpec().setContent(new Moment.MomentContent());
        update.getSpec().setOwner("other-user");
        update.getSpec().setApproved(true);
        update.getSpec().setPinned(false);
        update.getSpec().setReleaseTime(releaseTime == null ? null : Instant.parse(releaseTime));
        var emotion = new Moment.MomentEmotion();
        emotion.setMood("😌 平静");
        emotion.setLocation("杭州市");
        emotion.setWeather("晴 · 22°C");
        emotion.setWeatherSource("open-meteo");
        update.getSpec().setEmotion(emotion);
        update.getSpec().setFollowUps(java.util.List.of());

        client.put().uri("/moments/moment-test").bodyValue(update).exchange()
            .expectStatus().isOk();

        var saved = ArgumentCaptor.forClass(Moment.class);
        verify(service).updateBy(saved.capture());
        assertThat(saved.getValue().getSpec().getReleaseTime())
            .isEqualTo(releaseTime == null ? latestReleaseTime : Instant.parse(releaseTime));
        assertThat(saved.getValue().getSpec().getOwner()).isEqualTo("alice");
        assertThat(saved.getValue().getSpec().getApproved()).isFalse();
        assertThat(saved.getValue().getSpec().getPinned()).isTrue();
        assertThat(saved.getValue().getSpec().getEmotion()).isEqualTo(emotion);
        assertThat(saved.getValue().getSpec().getFollowUps()).containsExactly(later);
        assertThat(saved.getValue().getSpec().getTags()).contains("后续标签");
    }

    @Test
    void shouldRemoveEmotionWithoutChangingOwnershipOrApprovalRules() {
        var service = mock(MomentService.class);
        var original = new Moment();
        original.setSpec(new Moment.MomentSpec());
        original.getSpec().setOwner("alice");
        original.getSpec().setEmotion(new Moment.MomentEmotion());
        when(service.getByUsername("moment-test", "alice")).thenReturn(Mono.just(original));
        when(service.updateBy(any())).thenAnswer(invocation -> Mono.just(invocation.getArgument(0)));
        var endpoint = new UcMomentEndpoint(service, mock(RoleService.class),
            mock(MomentFollowUpService.class));
        var client = WebTestClient.bindToRouterFunction(endpoint.endpoint())
            .webFilter((exchange, chain) -> chain.filter(exchange).contextWrite(
                ReactiveSecurityContextHolder.withAuthentication(
                    new UsernamePasswordAuthenticationToken("alice", ""))))
            .build();

        client.put().uri("/moments/moment-test")
            .header("Content-Type", "application/json")
            .bodyValue("""
                {"apiVersion":"moment.halo.run/v1alpha1","kind":"Moment",
                 "metadata":{"name":"moment-test"},
                 "spec":{"content":{"raw":"edited"},"owner":"other","approved":true}}
                """)
            .exchange().expectStatus().isOk();

        var saved = ArgumentCaptor.forClass(Moment.class);
        verify(service).updateBy(saved.capture());
        assertThat(saved.getValue().getSpec().getEmotion()).isNull();
        assertThat(saved.getValue().getSpec().getOwner()).isEqualTo("alice");
        assertThat(saved.getValue().getSpec().getApproved()).isFalse();
    }

    @Test
    void summaryScopesStrictlyToCurrentUser() {
        var service = mock(MomentService.class);
        var expected = new MomentSummary(2, 1, 0, 1, 0, 1, Map.of("2026-12-26", 2L), List.of());
        when(service.getSummary(84, ZoneId.of("Asia/Shanghai"), "alice", LocalDate.of(2025, 12, 31)))
            .thenReturn(Mono.just(expected));

        var endpoint = new UcMomentEndpoint(service, mock(RoleService.class),
            mock(MomentFollowUpService.class));
        var client = WebTestClient.bindToRouterFunction(endpoint.endpoint())
            .webFilter((exchange, chain) -> chain.filter(exchange).contextWrite(
                ReactiveSecurityContextHolder.withAuthentication(
                    new UsernamePasswordAuthenticationToken("alice", ""))))
            .build();

        client.get().uri("/moments/summary?days=84&timezone=Asia/Shanghai&endDate=2025-12-31")
            .exchange()
            .expectStatus().isOk()
            .expectBody()
            .jsonPath("$.total").isEqualTo(2)
            .jsonPath("$.pendingCount").isEqualTo(1);

        verify(service).getSummary(84, ZoneId.of("Asia/Shanghai"), "alice",
            LocalDate.of(2025, 12, 31));
    }

    @Test
    void summaryRejectsAnonymousUser() {
        var endpoint = new UcMomentEndpoint(mock(MomentService.class), mock(RoleService.class),
            mock(MomentFollowUpService.class));
        var client = WebTestClient.bindToRouterFunction(endpoint.endpoint()).build();

        client.get().uri("/moments/summary?timezone=Invalid/Zone")
            .exchange()
            .expectStatus().isUnauthorized();
    }

    @Test
    void summaryRejectsBlankUsername() {
        var endpoint = new UcMomentEndpoint(mock(MomentService.class), mock(RoleService.class),
            mock(MomentFollowUpService.class));
        var client = WebTestClient.bindToRouterFunction(endpoint.endpoint())
            .webFilter((exchange, chain) -> chain.filter(exchange).contextWrite(
                ReactiveSecurityContextHolder.withAuthentication(
                    new UsernamePasswordAuthenticationToken("   ", ""))))
            .build();

        client.get().uri("/moments/summary")
            .exchange()
            .expectStatus().isUnauthorized();
    }

    @Test
    void summaryRejectsAnonymousUserPrincipal() {
        var endpoint = new UcMomentEndpoint(mock(MomentService.class), mock(RoleService.class),
            mock(MomentFollowUpService.class));
        var client = WebTestClient.bindToRouterFunction(endpoint.endpoint())
            .webFilter((exchange, chain) -> chain.filter(exchange).contextWrite(
                ReactiveSecurityContextHolder.withAuthentication(
                    new UsernamePasswordAuthenticationToken(AnonymousUserConst.PRINCIPAL, ""))))
            .build();

        client.get().uri("/moments/summary")
            .exchange()
            .expectStatus().isUnauthorized();
    }
}
