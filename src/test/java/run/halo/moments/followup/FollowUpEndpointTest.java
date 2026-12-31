package run.halo.moments.followup;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.test.web.reactive.server.WebTestClient;
import reactor.core.publisher.Mono;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.moments.Moment;
import run.halo.moments.MomentEndpoint;
import run.halo.moments.service.MomentService;
import run.halo.moments.service.RoleService;
import run.halo.moments.uc.UcMomentEndpoint;

class FollowUpEndpointTest {

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void appendUsesRequestedTimeAndPreservesTheOriginal(boolean uc) {
        var client = mock(ReactiveExtensionClient.class);
        var moment = new Moment();
        var metadata = new Metadata();
        metadata.setName("one");
        moment.setMetadata(metadata);
        moment.setSpec(new Moment.MomentSpec());
        moment.getSpec().setOwner("alice");
        moment.getSpec().setApproved(true);
        moment.getSpec().setContent(new Moment.MomentContent());
        moment.getSpec().getContent().setRaw("original");
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));
        var api = api(uc, new MomentFollowUpService(client), false, true);

        api.post().uri("/moments/one/follow-ups")
            .header("Content-Type", "application/json")
            .bodyValue("""
                {"content":"后来放下了", "createdAt":"1900-01-01T00:00:00Z", "id":"forged"}
                """)
            .exchange().expectStatus().isOk()
            .expectBody()
            .jsonPath("$.spec.content.raw").isEqualTo("original")
            .jsonPath("$.spec.followUps[0].content").isEqualTo("后来放下了")
            .jsonPath("$.spec.followUps[0].createdAt").value(time ->
                assertThat(time.toString()).isEqualTo("1900-01-01T00:00:00Z"))
            .jsonPath("$.spec.followUps[0].id").value(id ->
                assertThat(id).isNotEqualTo("forged"))
            .jsonPath("$.spec.approved").isEqualTo(!uc);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void anonymousRequestsAreRejected(boolean uc) {
        var api = api(uc, mock(MomentFollowUpService.class), false, false);
        api.post().uri("/moments/one/follow-ups")
            .bodyValue(new FollowUpRequest("later"))
            .exchange().expectStatus().isUnauthorized();
        api.patch().uri("/moments/one/follow-ups/target")
            .bodyValue(new UpdateFollowUpRequest("changed", null))
            .exchange().expectStatus().isUnauthorized();
        api.delete().uri("/moments/one/follow-ups/target")
            .exchange().expectStatus().isUnauthorized();
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void editsOneFollowUpAndAppliesTheAppendReviewPolicy(boolean uc) {
        var client = mock(ReactiveExtensionClient.class);
        var moment = new Moment();
        var metadata = new Metadata();
        metadata.setName("one");
        moment.setMetadata(metadata);
        var spec = new Moment.MomentSpec();
        moment.setSpec(spec);
        spec.setOwner("alice");
        spec.setApproved(true);
        spec.setApprovedTime(Instant.now());
        var target = new Moment.MomentFollowUp();
        target.setId("target");
        target.setCreatedAt(Instant.parse("2025-02-02T00:00:00Z"));
        target.setContent("first");
        spec.setFollowUps(List.of(target));
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));
        var api = api(uc, new MomentFollowUpService(client), false, true);
        var path = "/moments/one/follow-ups/target";
        api.patch().uri(path)
            .header("Content-Type", "application/json")
            .bodyValue("""
                {"content":"  改正  ","createdAt":"2025-02-01T11:30:00+08:00","id":"ignored"}
                """)
            .exchange().expectStatus().isOk().expectBody()
            .jsonPath("$.spec.followUps[0].id").isEqualTo("target")
            .jsonPath("$.spec.followUps[0].content").isEqualTo("改正")
            .jsonPath("$.spec.followUps[0].createdAt").isEqualTo("2025-02-01T03:30:00Z")
            .jsonPath("$.spec.approved").isEqualTo(!uc);
        assertThat(spec.getApprovedTime() == null).isEqualTo(uc);

        api.patch().uri(path).exchange().expectStatus().isBadRequest();
        api.patch().uri(path).header("Content-Type", "application/json")
            .bodyValue("{\"createdAt\":\"invalid\"}")
            .exchange().expectStatus().isBadRequest();
        api.patch().uri("/moments/one/follow-ups/missing")
            .bodyValue(new UpdateFollowUpRequest("later", null))
            .exchange().expectStatus().isNotFound();
        verify(client).update(any(Moment.class));
    }

    @Test
    void ucApprovalRoleCanEditWithoutAnotherReview() {
        var service = mock(MomentFollowUpService.class);
        var patch = new UpdateFollowUpRequest("edited", null);
        var policy = MomentFollowUpService.FollowUpPolicy.forOwner("alice", false);
        when(service.update("one", "target", patch, policy))
            .thenReturn(Mono.just(new Moment()));
        api(true, service, true, true).patch().uri("/moments/one/follow-ups/target")
            .bodyValue(patch).exchange().expectStatus().isOk();
        verify(service).update("one", "target", patch, policy);
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void deletesOnlyTheRequestedFollowUpAndReturnsTheUpdatedMoment(boolean uc) {
        var client = mock(ReactiveExtensionClient.class);
        var moment = new Moment();
        var metadata = new Metadata();
        metadata.setName("one");
        moment.setMetadata(metadata);
        var spec = new Moment.MomentSpec();
        moment.setSpec(spec);
        spec.setOwner("alice");
        spec.setApproved(true);
        spec.setContent(new Moment.MomentContent());
        spec.getContent().setRaw("original");
        var target = new Moment.MomentFollowUp();
        target.setId("target");
        var other = new Moment.MomentFollowUp();
        other.setId("other");
        spec.setFollowUps(List.of(target, other));
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));
        var api = api(uc, new MomentFollowUpService(client), false, true);

        api.delete().uri("/moments/one/follow-ups/target")
            .exchange().expectStatus().isOk()
            .expectBody()
            .jsonPath("$.spec.content.raw").isEqualTo("original")
            .jsonPath("$.spec.approved").isEqualTo(true)
            .jsonPath("$.spec.followUps.length()").isEqualTo(1)
            .jsonPath("$.spec.followUps[0].id").isEqualTo("other");
        api.delete().uri("/moments/one/follow-ups/target")
            .exchange().expectStatus().isNotFound();
        verify(client).update(any(Moment.class));
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void returns409AfterConcurrentUpdateRetriesAreExhausted(boolean uc) {
        var client = mock(ReactiveExtensionClient.class);
        when(client.fetch(Moment.class, "one")).thenAnswer(invocation -> {
            var moment = new Moment();
            var metadata = new Metadata();
            metadata.setName("one");
            moment.setMetadata(metadata);
            moment.setSpec(new Moment.MomentSpec());
            moment.getSpec().setOwner("alice");
            return Mono.just(moment);
        });
        when(client.update(any(Moment.class)))
            .thenReturn(Mono.error(new OptimisticLockingFailureException("conflict")));

        api(uc, new MomentFollowUpService(client), false, true)
            .post().uri("/moments/one/follow-ups")
            .bodyValue(new FollowUpRequest("补充内容"))
            .exchange().expectStatus().isEqualTo(409);

        verify(client, times(4)).update(any(Moment.class));
    }

    @ParameterizedTest
    @ValueSource(booleans = {false, true})
    void appendsHtmlFollowUpViaEndpoint(boolean uc) {
        var client = mock(ReactiveExtensionClient.class);
        var moment = new Moment();
        var metadata = new Metadata();
        metadata.setName("one");
        moment.setMetadata(metadata);
        moment.setSpec(new Moment.MomentSpec());
        moment.getSpec().setOwner("alice");
        moment.getSpec().setApproved(true);
        moment.getSpec().setContent(new Moment.MomentContent());
        moment.getSpec().getContent().setRaw("original");
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));
        var api = api(uc, new MomentFollowUpService(client), false, true);

        api.post().uri("/moments/one/follow-ups")
            .header("Content-Type", "application/json")
            .bodyValue("""
                {"html":"<p>后来<strong>放下了</strong></p>", "createdAt":"2025-01-01T00:00:00Z"}
                """)
            .exchange().expectStatus().isOk()
            .expectBody()
            .jsonPath("$.spec.followUps[0].html").isEqualTo("<p>后来<strong>放下了</strong></p>")
            .jsonPath("$.spec.followUps[0].content").isEqualTo("后来放下了")
            .jsonPath("$.spec.followUps[0].createdAt").isEqualTo("2025-01-01T00:00:00Z");
    }

    @Test
    void ucApprovalRoleCanAppendWithoutAnotherReview() {
        var service = mock(MomentFollowUpService.class);
        var result = new Moment();
        result.setSpec(new Moment.MomentSpec());
        var request = new FollowUpRequest("later");
        var policy = MomentFollowUpService.FollowUpPolicy.forOwner("alice", false);
        when(service.append("one", request, policy)).thenReturn(Mono.just(result));
        api(true, service, true, true).post().uri("/moments/one/follow-ups")
            .bodyValue(request)
            .exchange().expectStatus().isOk();
        verify(service).append("one", request, policy);
    }

    @Test
    void consoleEndpointAllowsManagingAnotherAuthorsFollowUpsWhileUcEnforcesOwnership() {
        var client = mock(ReactiveExtensionClient.class);
        var moment = new Moment();
        var metadata = new Metadata();
        metadata.setName("other-moment");
        moment.setMetadata(metadata);
        var spec = new Moment.MomentSpec();
        spec.setOwner("bob");
        spec.setApproved(true);
        spec.setContent(new Moment.MomentContent());
        spec.getContent().setRaw("bob's moment");
        var existing = new Moment.MomentFollowUp();
        existing.setId("fu-1");
        existing.setContent("old");
        existing.setCreatedAt(Instant.parse("2025-02-01T00:00:00Z"));
        spec.setFollowUps(List.of(existing));
        moment.setSpec(spec);
        when(client.fetch(Moment.class, "other-moment")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));

        var service = new MomentFollowUpService(client);
        var ucApi = api(true, service, true, true);
        ucApi.post().uri("/moments/other-moment/follow-ups")
            .bodyValue(new FollowUpRequest("uc try"))
            .exchange().expectStatus().isNotFound();
        ucApi.patch().uri("/moments/other-moment/follow-ups/fu-1")
            .bodyValue(new UpdateFollowUpRequest("uc edit", null))
            .exchange().expectStatus().isNotFound();
        ucApi.delete().uri("/moments/other-moment/follow-ups/fu-1")
            .exchange().expectStatus().isNotFound();

        var consoleApi = api(false, service, false, true);
        consoleApi.post().uri("/moments/other-moment/follow-ups")
            .bodyValue(new FollowUpRequest(null, "<p>console append</p>", null))
            .exchange().expectStatus().isOk()
            .expectBody()
            .jsonPath("$.spec.followUps.length()").isEqualTo(2);
        consoleApi.patch().uri("/moments/other-moment/follow-ups/fu-1")
            .bodyValue(new UpdateFollowUpRequest(null, "<p>console edit</p>", null))
            .exchange().expectStatus().isOk()
            .expectBody()
            .jsonPath("$.spec.followUps[0].content").isEqualTo("console edit");
        consoleApi.delete().uri("/moments/other-moment/follow-ups/fu-1")
            .exchange().expectStatus().isOk()
            .expectBody()
            .jsonPath("$.spec.followUps.length()").isEqualTo(1);
    }

    private WebTestClient api(boolean uc, MomentFollowUpService service,
        boolean approvedRole, boolean authenticated) {
        var roles = mock(RoleService.class);
        when(roles.joint(any(), any())).thenReturn(Mono.just(approvedRole));
        var routes = uc
            ? new UcMomentEndpoint(mock(MomentService.class), roles, service).endpoint()
            : new MomentEndpoint(mock(MomentService.class), service).endpoint();
        return WebTestClient.bindToRouterFunction(routes)
            .webFilter((exchange, chain) -> authenticated
                ? chain.filter(exchange).contextWrite(ReactiveSecurityContextHolder.withAuthentication(
                    new UsernamePasswordAuthenticationToken("alice", "")))
                : chain.filter(exchange))
            .build();
    }
}
