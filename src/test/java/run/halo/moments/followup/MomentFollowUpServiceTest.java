package run.halo.moments.followup;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.server.ServerWebInputException;
import reactor.core.publisher.Mono;
import run.halo.app.core.extension.User;
import run.halo.app.extension.ExtensionClient;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.app.extension.controller.Reconciler;
import run.halo.moments.Moment;
import run.halo.moments.MomentMigration;
import run.halo.moments.followup.MomentFollowUpService.FollowUpPolicy;
import run.halo.moments.service.impl.MomentServiceImpl;

class MomentFollowUpServiceTest {
    private static final FollowUpPolicy ALICE_NO_REVIEW = FollowUpPolicy.forOwner("alice", false);
    private static final FollowUpPolicy ALICE_NEEDS_REVIEW = FollowUpPolicy.forOwner("alice", true);

    private final ReactiveExtensionClient client = mock(ReactiveExtensionClient.class);
    private final MomentFollowUpService service = new MomentFollowUpService(client);

    @Test
    void appendsWithoutChangingOriginalContentTimeVisibilityOrEmotion() {
        var moment = moment("alice");
        moment.getSpec().setEmotion(new Moment.MomentEmotion());
        moment.getSpec().getEmotion().setMood("😌 平静");
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));
        var before = Instant.now();

        var saved = service.append("one", new FollowUpRequest("  活动已结束。  "),
            ALICE_NO_REVIEW).block();

        assertThat(saved.getSpec().getContent().getRaw()).isEqualTo("原始内容");
        assertThat(saved.getSpec().getReleaseTime()).isEqualTo(Instant.parse("2020-01-01T00:00:00Z"));
        assertThat(saved.getSpec().getVisible()).isEqualTo(Moment.MomentVisible.PRIVATE);
        assertThat(saved.getSpec().getEmotion().getMood()).isEqualTo("😌 平静");
        assertThat(saved.getSpec().getApproved()).isTrue();
        assertThat(saved.getSpec().getFollowUps()).singleElement().satisfies(item -> {
            assertThat(item.getId()).isNotBlank();
            assertThat(item.getContent()).isEqualTo("活动已结束。");
            assertThat(item.getHtml()).isNull();
            assertThat(item.getCreatedAt()).isBetween(before, Instant.now());
        });
    }

    @Test
    void appendsSanitizedHtmlFollowUpAndExtractsPlainText() {
        var moment = moment("alice");
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));
        var customTime = Instant.parse("2025-05-01T10:00:00Z");

        var saved = service.append("one",
            new FollowUpRequest(null,
                "  <p>补充<strong>一条</strong>富文本<script>alert(1)</script></p>  ", customTime),
            ALICE_NO_REVIEW).block();

        assertThat(saved.getSpec().getFollowUps()).singleElement().satisfies(item -> {
            assertThat(item.getHtml()).isEqualTo("<p>补充<strong>一条</strong>富文本</p>");
            assertThat(item.getContent()).isEqualTo("补充一条富文本");
            assertThat(item.getCreatedAt()).isEqualTo(customTime);
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "<p><img src=\"/upload/photo.png\"></p>",
        "<hyperlink-card href=\"https://halo.run\"></hyperlink-card>",
        "<hr>"
    })
    void appendsMediaAndSafeBlockOnlyHtmlFollowUp(String html) {
        var moment = moment("alice");
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));

        var saved = service.append("one", new FollowUpRequest(null, html, null),
            ALICE_NO_REVIEW).block();

        assertThat(saved.getSpec().getFollowUps()).singleElement().satisfies(item -> {
            assertThat(item.getHtml()).isEqualTo(html);
            assertThat(item.getContent()).isEmpty();
        });
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "",
        "  ",
        "<p></p>",
        "<p>&nbsp;</p>",
        "<p><br></p>",
        "<script>alert(1)</script>",
        "<img src=\"javascript:alert(1)\" onerror=\"alert(1)\">"
    })
    void rejectsEmptyOrPureUnsafeHtmlFollowUp(String html) {
        assertThatThrownBy(() -> service.append("one",
            new FollowUpRequest(null, html, null), ALICE_NO_REVIEW).block())
            .isInstanceOf(ServerWebInputException.class);
        verify(client, never()).update(any(Moment.class));
    }

    @Test
    void rejectsOversizedHtmlFollowUp() {
        var hugeHtml = "<p>" + "a".repeat(65_536) + "</p>";
        assertThatThrownBy(() -> service.append("one",
            new FollowUpRequest(null, hugeHtml, null), ALICE_NO_REVIEW).block())
            .isInstanceOf(ServerWebInputException.class);
        verify(client, never()).update(any(Moment.class));
    }

    @Test
    void updatingHtmlFollowUpReplacesHtmlAndPlainTextWhileTimeOnlyPreservesHtml() {
        var moment = moment("alice");
        var existing = followUp("target");
        existing.setHtml("<p>旧的<strong>富文本</strong></p>");
        existing.setContent("旧的富文本");
        moment.getSpec().setFollowUps(List.of(existing));
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));
        var newTime = Instant.parse("2025-03-01T08:00:00Z");

        var timeUpdated = service.update("one", "target",
            new UpdateFollowUpRequest(null, null, newTime), ALICE_NO_REVIEW).block();
        var afterTime = timeUpdated.getSpec().getFollowUps().getFirst();
        assertThat(afterTime.getHtml()).isEqualTo("<p>旧的<strong>富文本</strong></p>");
        assertThat(afterTime.getContent()).isEqualTo("旧的富文本");
        assertThat(afterTime.getCreatedAt()).isEqualTo(newTime);

        var htmlUpdated = service.update("one", "target",
            new UpdateFollowUpRequest(null, "<p>新的<em>内容</em></p>", null),
            ALICE_NO_REVIEW).block();
        var afterHtml = htmlUpdated.getSpec().getFollowUps().getFirst();
        assertThat(afterHtml.getHtml()).isEqualTo("<p>新的<em>内容</em></p>");
        assertThat(afterHtml.getContent()).isEqualTo("新的内容");
        assertThat(afterHtml.getCreatedAt()).isEqualTo(newTime);

        var plainUpdated = service.update("one", "target",
            new UpdateFollowUpRequest("纯文本覆盖", null, null), ALICE_NO_REVIEW).block();
        var afterPlain = plainUpdated.getSpec().getFollowUps().getFirst();
        assertThat(afterPlain.getContent()).isEqualTo("纯文本覆盖");
        assertThat(afterPlain.getHtml()).isNull();
    }

    @Test
    void syncsInlineTagsAcrossAppendUpdateAndDeleteWithoutDroppingMainOrManualTags() {
        var moment = moment("alice");
        moment.getSpec().getContent().setHtml(
            "<p>正文 <a class=\"tag\" href=\"/moments?tag=%E5%85%B1%E4%BA%AB\">共享</a></p>");
        moment.getSpec().setTags(java.util.Set.of("手动标签", "共享"));
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));

        var afterAppend = service.append("one", new FollowUpRequest(
            null,
            "<p>追加 <a class=\"tag\" href=\"/moments?tag=%E5%85%B1%E4%BA%AB\">共享</a> "
                + "<a class=\"tag\" href=\"/moments?tag=%E5%90%8E%E7%BB%AD1\">后续1</a></p>",
            null), ALICE_NO_REVIEW).block();
        assertThat(afterAppend.getSpec().getTags())
            .containsExactlyInAnyOrder("手动标签", "共享", "后续1");

        var followUpId = afterAppend.getSpec().getFollowUps().getFirst().getId();
        var afterEdit = service.update("one", followUpId, new UpdateFollowUpRequest(
            null,
            "<p>改标签 <a class=\"tag\" href=\"/moments?tag=%E5%90%8E%E7%BB%AD2\">后续2</a></p>",
            null), ALICE_NO_REVIEW).block();
        assertThat(afterEdit.getSpec().getTags())
            .containsExactlyInAnyOrder("手动标签", "共享", "后续2");

        var afterDelete = service.delete("one", followUpId, ALICE_NO_REVIEW).block();
        assertThat(afterDelete.getSpec().getTags())
            .containsExactlyInAnyOrder("手动标签", "共享");
    }

    @Test
    void normalUcAuthorMustBeReviewedAgain() {
        var moment = moment("alice");
        moment.getSpec().setApprovedTime(Instant.now());
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));

        var saved = service.append("one", new FollowUpRequest("后来"), ALICE_NEEDS_REVIEW).block();
        var migrationClient = mock(ExtensionClient.class);
        when(migrationClient.fetch(Moment.class, "one")).thenReturn(Optional.of(saved));

        new MomentMigration(migrationClient).reconcile(new Reconciler.Request("one"));

        assertThat(saved.getSpec().getApproved()).isFalse();
        assertThat(saved.getSpec().getApprovedTime()).isNull();
        verify(migrationClient, never()).update(any(Moment.class));
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {"", "  ", "\n\t"})
    void rejectsEmptyContent(String content) {
        assertThatThrownBy(() -> service.append("one", new FollowUpRequest(content),
            ALICE_NO_REVIEW).block())
            .isInstanceOf(ServerWebInputException.class);
        verify(client, never()).update(any(Moment.class));
    }

    @Test
    void rejectsOversizedContentAndTooManyFollowUps() {
        assertThatThrownBy(() -> service.append("one", new FollowUpRequest("x".repeat(1001)),
            ALICE_NO_REVIEW).block())
            .isInstanceOf(ServerWebInputException.class);
        var moment = moment("alice");
        moment.getSpec().setFollowUps(
            java.util.Collections.nCopies(100, new Moment.MomentFollowUp()));
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        assertThatThrownBy(() -> service.append("one", new FollowUpRequest("后来"),
            ALICE_NO_REVIEW).block())
            .isInstanceOf(ServerWebInputException.class);
        verify(client, never()).update(any(Moment.class));
    }

    @Test
    void cannotAppendToAnotherAuthorsOrDeletedMoment() {
        var other = moment("bob");
        var deleted = moment("alice");
        deleted.getMetadata().setDeletionTimestamp(Instant.now());
        when(client.fetch(Moment.class, "one"))
            .thenReturn(Mono.just(other), Mono.just(deleted), Mono.empty());
        for (int i = 0; i < 3; i++) {
            assertThatThrownBy(() -> service.append("one", new FollowUpRequest("后来"),
                ALICE_NO_REVIEW).block())
                .isInstanceOfSatisfying(ResponseStatusException.class, error ->
                    assertThat(error.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
        }
        verify(client, never()).update(any(Moment.class));
    }

    @Test
    void deletingTheLastFollowUpPreservesPendingReviewAndReleaseTime() {
        var moment = moment("alice");
        moment.getSpec().setApproved(false);
        moment.getSpec().setFollowUps(List.of(followUp("last")));
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));

        var saved = service.delete("one", "last", ALICE_NO_REVIEW).block();

        assertThat(saved.getSpec().getFollowUps()).isEmpty();
        assertThat(saved.getSpec().getApproved()).isFalse();
        assertThat(saved.getSpec().getApprovedTime()).isNull();
        assertThat(saved.getSpec().getReleaseTime()).isEqualTo(Instant.parse("2020-01-01T00:00:00Z"));
    }

    @Test
    void cannotDeleteFromAnotherAuthorsDeletedOrMissingMomentOrMissingFollowUp() {
        var other = moment("bob");
        other.getSpec().setFollowUps(List.of(followUp("target")));
        var deleted = moment("alice");
        deleted.getMetadata().setDeletionTimestamp(Instant.now());
        deleted.getSpec().setFollowUps(List.of(followUp("target")));
        when(client.fetch(Moment.class, "one")).thenReturn(
            Mono.just(other), Mono.just(deleted), Mono.empty(), Mono.just(moment("alice")));

        for (int i = 0; i < 4; i++) {
            assertThatThrownBy(() -> service.delete("one", "target", ALICE_NO_REVIEW).block())
                .isInstanceOfSatisfying(ResponseStatusException.class, error ->
                    assertThat(error.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
        }
        verify(client, never()).update(any(Moment.class));
    }

    @Test
    void contentEditPreservesTimestampOrderAndOriginalMomentAtCapacity() {
        var moment = moment("alice");
        var items = java.util.stream.IntStream.range(0, 100)
            .mapToObj(i -> followUp(String.valueOf(i))).toList();
        var originalTime = Instant.parse("2023-06-01T10:01:02.123456789Z");
        items.get(42).setCreatedAt(originalTime);
        moment.getSpec().setFollowUps(items);
        moment.getSpec().setApproved(false);
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));

        var saved = service.update("one", "42", new UpdateFollowUpRequest("  补充  ", null),
            ALICE_NO_REVIEW).block().getSpec();

        assertThat(saved.getFollowUps()).hasSize(100);
        assertThat(saved.getFollowUps().get(42).getId()).isEqualTo("42");
        assertThat(saved.getFollowUps().get(42).getContent()).isEqualTo("补充");
        assertThat(saved.getFollowUps().get(42).getCreatedAt()).isEqualTo(originalTime);
        assertThat(saved.getFollowUps().get(41).getContent()).isEqualTo("相同内容");
        assertThat(saved.getContent().getRaw()).isEqualTo("原始内容");
        assertThat(saved.getReleaseTime()).isEqualTo(Instant.parse("2020-01-01T00:00:00Z"));
        assertThat(saved.getApproved()).isFalse();
    }

    @Test
    void changingOnlyTimeRetriesAgainstTheLatestTextAndRequiresReview() {
        var first = moment("alice");
        first.getSpec().setFollowUps(List.of(followUp("target")));
        var latest = moment("alice");
        var target = followUp("target");
        target.setContent("另一窗口的编辑");
        latest.getSpec().setFollowUps(List.of(followUp("other"), target));
        latest.getSpec().setApprovedTime(Instant.now());
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(first), Mono.just(latest));
        when(client.update(any(Moment.class))).thenReturn(
            Mono.error(new OptimisticLockingFailureException("conflict")), Mono.just(latest));
        var time = Instant.parse("2021-01-01T12:00:00Z");

        var saved = service.update("one", "target", new UpdateFollowUpRequest(null, time),
            ALICE_NEEDS_REVIEW).block().getSpec();

        assertThat(saved.getFollowUps()).extracting(Moment.MomentFollowUp::getId)
            .containsExactly("other", "target");
        assertThat(saved.getFollowUps().getLast().getContent()).isEqualTo("另一窗口的编辑");
        assertThat(saved.getFollowUps().getLast().getCreatedAt()).isEqualTo(time);
        assertThat(saved.getApproved()).isFalse();
        assertThat(saved.getApprovedTime()).isNull();
    }

    @Test
    void rejectsInvalidEditsBeforeWriting() {
        for (var edit : List.of(new UpdateFollowUpRequest(null, null, null),
            new UpdateFollowUpRequest("  ", null, Instant.now()),
            new UpdateFollowUpRequest("a".repeat(1001), null, null),
            new UpdateFollowUpRequest(null, "<p>&nbsp;</p>", null),
            new UpdateFollowUpRequest(null, "<script>alert(1)</script>", null),
            new UpdateFollowUpRequest(null, "<p>" + "a".repeat(65_536) + "</p>", null),
            new UpdateFollowUpRequest(null, null, Instant.now().plusSeconds(3600)))) {
            assertThatThrownBy(() -> service.update("one", "target", edit, ALICE_NO_REVIEW).block())
                .isInstanceOf(ServerWebInputException.class);
        }
        verify(client, never()).update(any(Moment.class));
    }

    @Test
    void cannotEditSomeoneElsesOrDeletedMoment() {
        var other = moment("bob");
        var deleted = moment("alice");
        deleted.getMetadata().setDeletionTimestamp(Instant.now());
        for (var item : List.of(other, deleted)) {
            item.getSpec().setFollowUps(List.of(followUp("target")));
            when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(item));
            var edit = new UpdateFollowUpRequest("changed", null);
            assertThatThrownBy(() -> service.update("one", "target", edit, ALICE_NO_REVIEW).block())
                .isInstanceOfSatisfying(ResponseStatusException.class, error ->
                    assertThat(error.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
        }
        verify(client, never()).update(any(Moment.class));
    }

    @Test
    void consoleManagerPolicyCanManageAnotherAuthorsActiveMomentButNotDeletedOnes() {
        var other = moment("bob");
        var policy = FollowUpPolicy.forConsoleManager("admin");
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(other));
        when(client.update(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));

        var appended = service.append("one",
            new FollowUpRequest(null, "<p>管理员补充</p>", null), policy).block();
        assertThat(appended.getSpec().getFollowUps()).singleElement().satisfies(item -> {
            assertThat(item.getHtml()).isEqualTo("<p>管理员补充</p>");
            assertThat(item.getContent()).isEqualTo("管理员补充");
        });

        var followUpId = appended.getSpec().getFollowUps().getFirst().getId();
        var updated = service.update("one", followUpId,
            new UpdateFollowUpRequest(null, "<p>管理员修订</p>", null), policy).block();
        assertThat(updated.getSpec().getFollowUps()).singleElement()
            .extracting(Moment.MomentFollowUp::getContent)
            .isEqualTo("管理员修订");

        var deletedFollowUp = service.delete("one", followUpId, policy).block();
        assertThat(deletedFollowUp.getSpec().getFollowUps()).isEmpty();

        var deletedMoment = moment("bob");
        deletedMoment.getMetadata().setDeletionTimestamp(Instant.now());
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(deletedMoment));
        assertThatThrownBy(() -> service.append("one",
            new FollowUpRequest("已删"), policy).block())
            .isInstanceOfSatisfying(ResponseStatusException.class, error ->
                assertThat(error.getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    @Test
    void deletionRetriesByIdAgainstTheLatestFollowUps() {
        var first = moment("alice");
        first.getSpec().setFollowUps(List.of(followUp("earlier"), followUp("target")));
        var latest = moment("alice");
        latest.getSpec().setFollowUps(List.of(followUp("target"), followUp("new")));
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(first), Mono.just(latest));
        when(client.update(any(Moment.class))).thenReturn(
            Mono.error(new OptimisticLockingFailureException("conflict")), Mono.just(latest));

        var saved = service.delete("one", "target", ALICE_NO_REVIEW).block();

        assertThat(saved.getSpec().getFollowUps()).extracting(Moment.MomentFollowUp::getId)
            .containsExactly("new");
        verify(client, times(2)).fetch(Moment.class, "one");
    }

    private static Moment.MomentFollowUp followUp(String id) {
        var followUp = new Moment.MomentFollowUp();
        followUp.setId(id);
        followUp.setContent("相同内容");
        followUp.setCreatedAt(Instant.now());
        return followUp;
    }

    @Test
    void retriesAgainstLatestVersionWithoutLosingAConcurrentReflection() {
        var first = moment("alice");
        var latest = moment("alice");
        var concurrent = new Moment.MomentFollowUp();
        concurrent.setId("concurrent");
        concurrent.setContent("另一条后续");
        concurrent.setCreatedAt(Instant.now());
        latest.getSpec().setFollowUps(List.of(concurrent));
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(first), Mono.just(latest));
        when(client.update(any(Moment.class))).thenReturn(
            Mono.error(new OptimisticLockingFailureException("conflict")), Mono.just(latest));

        var saved = service.append("one", new FollowUpRequest("我的后续"), ALICE_NO_REVIEW).block();

        assertThat(saved.getSpec().getFollowUps()).extracting(Moment.MomentFollowUp::getContent)
            .containsExactly("另一条后续", "我的后续");
        verify(client, times(2)).fetch(Moment.class, "one");
    }

    @Test
    void returnsConflictWhenOptimisticLockRetriesAreExhausted() {
        var conflict = new OptimisticLockingFailureException("conflict");
        when(client.fetch(Moment.class, "one"))
            .thenAnswer(invocation -> Mono.just(moment("alice")));
        when(client.update(any(Moment.class))).thenReturn(Mono.error(conflict));

        assertThatThrownBy(() -> service.append("one", new FollowUpRequest("补充内容"),
            ALICE_NO_REVIEW).block())
            .isInstanceOfSatisfying(ResponseStatusException.class, error -> {
                assertThat(error.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
                assertThat(error.getCause()).isSameAs(conflict);
            });

        verify(client, times(4)).fetch(Moment.class, "one");
        var updates = org.mockito.ArgumentCaptor.forClass(Moment.class);
        verify(client, times(4)).update(updates.capture());
        assertThat(updates.getAllValues()).allSatisfy(moment ->
            assertThat(moment.getSpec().getFollowUps()).hasSize(1));
        assertThat(updates.getAllValues())
            .extracting(moment -> moment.getSpec().getFollowUps().getFirst().getId())
            .containsOnly(updates.getValue().getSpec().getFollowUps().getFirst().getId());
    }

    @Test
    void doesNotRetryOrConvertOtherFailuresToConflict() {
        var failure = new IllegalStateException("storage unavailable");
        when(client.fetch(Moment.class, "one")).thenReturn(Mono.just(moment("alice")));
        when(client.update(any(Moment.class))).thenReturn(Mono.error(failure));

        assertThatThrownBy(() -> service.append("one", new FollowUpRequest("补充内容"),
            ALICE_NO_REVIEW).block())
            .isSameAs(failure);

        verify(client).fetch(Moment.class, "one");
        verify(client).update(any(Moment.class));
    }

    @Test
    void creationCannotInjectReflectionsBeforeAMomentExists() {
        var moment = moment("alice");
        moment.getSpec().setFollowUps(List.of(new Moment.MomentFollowUp()));
        var user = new User();
        var metadata = new Metadata();
        metadata.setName("alice");
        user.setMetadata(metadata);
        when(client.fetch(User.class, "alice")).thenReturn(Mono.just(user));
        when(client.create(any(Moment.class))).thenAnswer(i -> Mono.just(i.getArgument(0)));

        var created = new MomentServiceImpl(client).create(moment)
            .contextWrite(ReactiveSecurityContextHolder.withAuthentication(
                new UsernamePasswordAuthenticationToken("alice", ""))).block();

        assertThat(created.getSpec().getFollowUps()).isNull();
        assertThat(created.getSpec().getContent().getRaw()).isEqualTo("原始内容");
    }

    private static Moment moment(String owner) {
        var moment = new Moment();
        var metadata = new Metadata();
        metadata.setName("one");
        metadata.setVersion(1L);
        moment.setMetadata(metadata);
        var spec = new Moment.MomentSpec();
        spec.setOwner(owner);
        spec.setContent(new Moment.MomentContent());
        spec.getContent().setRaw("原始内容");
        spec.setApproved(true);
        spec.setVisible(Moment.MomentVisible.PRIVATE);
        spec.setReleaseTime(Instant.parse("2020-01-01T00:00:00Z"));
        moment.setSpec(spec);
        return moment;
    }
}
