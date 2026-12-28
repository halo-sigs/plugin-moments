package run.halo.moments;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import java.net.URI;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.springframework.data.domain.Sort;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import org.springframework.web.reactive.function.server.RenderingResponse;
import org.springframework.web.reactive.function.server.ServerRequest;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import run.halo.app.core.extension.Counter;
import run.halo.app.core.extension.User;
import run.halo.app.core.user.service.UserService;
import run.halo.app.extension.GroupVersionKind;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.ListResult;
import run.halo.app.extension.Metadata;
import run.halo.app.extension.PageRequestImpl;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.app.extension.ReactivePresentationExtensionClient;
import run.halo.app.extension.Ref;
import run.halo.app.extension.index.query.Queries;
import run.halo.app.infra.ExternalUrlSupplier;
import run.halo.app.localization.ResourcePresentationService;
import run.halo.app.plugin.ReactiveSettingFetcher;
import run.halo.app.theme.TemplateNameResolver;
import run.halo.app.theme.router.ModelConst;
import run.halo.app.theme.router.UrlContextListResult;
import run.halo.moments.finders.MomentFinder;
import run.halo.moments.finders.MomentPublicQueryService;
import run.halo.moments.finders.impl.MomentFinderImpl;
import run.halo.moments.finders.impl.MomentPublicQueryServiceImpl;
import run.halo.moments.search.DocumentConverter;
import run.halo.moments.search.MomentHaloDocumentsProvider;
import run.halo.moments.vo.MomentVo;

class MomentLocalizationSupportTest {

    @Test
    void publicQueryServicePresentsMomentsAndOwner() {
        var presentationClient = mock(ReactivePresentationExtensionClient.class);
        var userService = mock(UserService.class);
        var presentationService = mock(ResourcePresentationService.class);
        var predicateResolver = mock(ReactiveQueryMomentPredicateResolver.class);

        var localizedMoment = moment("m1", "<p>Hello world</p>", true, Moment.MomentVisible.PUBLIC);
        var sourceUser = user("admin", "管理员");
        var localizedUser = user("admin", "Admin");

        when(predicateResolver.getListOptions())
            .thenReturn(Mono.just(ListOptions.builder().andQuery(Queries.empty()).build()));
        when(presentationClient.listBy(eq(Moment.class), any(ListOptions.class), any()))
            .thenReturn(Mono.just(new ListResult<>(1, 10, 1L, List.of(localizedMoment))));
        when(presentationClient.fetch(eq(Counter.class), any())).thenReturn(Mono.empty());
        when(userService.getUserOrGhost("admin")).thenReturn(Mono.just(sourceUser));
        when(presentationService.present(sourceUser)).thenReturn(Mono.just(localizedUser));

        var service = new MomentPublicQueryServiceImpl(
            presentationClient, userService, presentationService, predicateResolver);

        var result = service.list(new ListOptions(), PageRequestImpl.of(1, 10)).block();

        assertThat(result).isNotNull();
        assertThat(result.getItems()).hasSize(1);
        assertThat(result.getItems().getFirst().getSpec().getContent().getHtml())
            .isEqualTo("<p>Hello world</p>");
        assertThat(result.getItems().getFirst().getOwner().getDisplayName()).isEqualTo("Admin");
        verify(presentationService).present(sourceUser);
    }

    @Test
    void finderAuthorizesBeforePresentingSingleMomentAndLocalizesTagPermalinks() {
        var client = mock(ReactiveExtensionClient.class);
        var presentationClient = mock(ReactivePresentationExtensionClient.class);
        var presentationService = mock(ResourcePresentationService.class);
        var publicQueryService = mock(MomentPublicQueryService.class);
        var predicateResolver = mock(ReactiveQueryMomentPredicateResolver.class);

        var privateMoment = moment("m-private", "<p>Secret</p>", true, Moment.MomentVisible.PRIVATE);
        var publicMoment = moment("m-public", "<p>源文</p>", true, Moment.MomentVisible.PUBLIC);
        publicMoment.getSpec().setTags(Set.of("生活"));
        var localizedMoment = moment("m-public", "<p>Localized</p>", true, Moment.MomentVisible.PUBLIC);

        when(predicateResolver.getPredicate()).thenReturn(Mono.just(Moment::isPubliclyVisible));
        when(predicateResolver.getListOptions())
            .thenReturn(Mono.just(ListOptions.builder().andQuery(Queries.empty()).build()));
        when(client.get(Moment.class, "m-private")).thenReturn(Mono.just(privateMoment));
        when(client.get(Moment.class, "m-public")).thenReturn(Mono.just(publicMoment));
        when(presentationService.present(publicMoment)).thenReturn(Mono.just(localizedMoment));
        when(publicQueryService.getMomentVo(localizedMoment))
            .thenReturn(Mono.just(MomentVo.from(localizedMoment)));
        when(client.listAll(eq(Moment.class), any(ListOptions.class), any(Sort.class)))
            .thenReturn(Flux.just(publicMoment));
        when(presentationService.presentUrl("/moments?tag=%E7%94%9F%E6%B4%BB"))
            .thenReturn(Mono.just("/en/moments?tag=%E7%94%9F%E6%B4%BB"));

        var finder = new MomentFinderImpl(
            client, presentationClient, presentationService, publicQueryService, predicateResolver);

        assertThat(finder.get("m-private").block()).isNull();
        verify(presentationService, never()).present(privateMoment);

        var fetched = finder.get("m-public").block();
        assertThat(fetched).isNotNull();
        assertThat(fetched.getSpec().getContent().getHtml()).isEqualTo("<p>Localized</p>");

        var tags = finder.listAllTags().collectList().block();
        assertThat(tags).hasSize(1);
        assertThat(tags.getFirst().getPermalink()).isEqualTo("/en/moments?tag=%E7%94%9F%E6%B4%BB");
    }

    @Test
    @SuppressWarnings("unchecked")
    void routerSetsResourceReferenceOnDetailAndLocalizesPaginationUrls() throws Exception {
        var momentFinder = mock(MomentFinder.class);
        var settingFetcher = mock(ReactiveSettingFetcher.class);
        var templateNameResolver = mock(TemplateNameResolver.class);
        var presentationService = mock(ResourcePresentationService.class);

        var baseSetting = new ObjectMapper().readTree("{\"title\":\"Moments\",\"pageSize\":1}");
        when(settingFetcher.get("base")).thenReturn(Mono.just(baseSetting));
        when(templateNameResolver.resolveTemplateNameOrDefault(any(), eq("moment")))
            .thenReturn(Mono.just("moment"));
        when(templateNameResolver.resolveTemplateNameOrDefault(any(), eq("moments")))
            .thenReturn(Mono.just("moments"));
        var vo = MomentVo.from(moment("m1", "<p>Hi</p>", true, Moment.MomentVisible.PUBLIC));
        when(momentFinder.get("m1")).thenReturn(Mono.just(vo));
        when(momentFinder.listAllTags()).thenReturn(Flux.empty());
        when(momentFinder.listByTag(1, 1, null))
            .thenReturn(Mono.just(new ListResult<>(1, 1, 2L, List.of(vo))));
        when(presentationService.presentUrl(any())).thenAnswer(invocation -> {
            String url = invocation.getArgument(0);
            return Mono.just(url.startsWith("/") ? "/en" + url : url);
        });

        var router = new MomentRouter(
            momentFinder, settingFetcher, templateNameResolver, presentationService);
        var routeFunction = router.momentRouterFunction();

        var detailExchange = MockServerWebExchange.from(MockServerHttpRequest.get("/moments/m1"));
        var detailRequest = ServerRequest.create(detailExchange, List.of());
        var detailResponse = (RenderingResponse) routeFunction.route(detailRequest)
            .flatMap(handler -> handler.handle(detailRequest))
            .block();

        assertThat(detailResponse).isNotNull();
        assertThat(detailResponse.model())
            .containsEntry(ModelConst.TEMPLATE_ID, "moment")
            .containsEntry(ModelConst.RESOURCE_REFERENCE, Ref.of("m1", Moment.GVK));

        var listExchange = MockServerWebExchange.from(MockServerHttpRequest.get("/moments"));
        var listRequest = ServerRequest.create(listExchange, List.of());
        var listResponse = (RenderingResponse) routeFunction.route(listRequest)
            .flatMap(handler -> handler.handle(listRequest))
            .block();

        assertThat(listResponse).isNotNull();
        assertThat(listResponse.model()).doesNotContainKey(ModelConst.RESOURCE_REFERENCE);
        var page = ((Mono<UrlContextListResult<MomentVo>>) listResponse.model().get("moments"))
            .block();
        assertThat(page).isNotNull();
        assertThat(page.getNextUrl()).isEqualTo("/en/moments/page/2");

        assertThat(router.appendTagParamIfPresent("/moments/page/2", "Hello World"))
            .isEqualTo("/moments/page/2?tag=Hello%20World");
        assertThat(router.appendTagParamIfPresent("", "生活")).isEmpty();
    }

    @Test
    void searchProviderSetsResourceRefAndSupportsFetchByRef() {
        var client = mock(ReactiveExtensionClient.class);
        var externalUrlSupplier = mock(ExternalUrlSupplier.class);
        when(externalUrlSupplier.get()).thenReturn(URI.create("https://example.com/"));

        var approvedMoment = moment("m1", "<p>你好世界</p>", true, Moment.MomentVisible.PUBLIC);
        var unapprovedMoment = moment("m2", "<p>待审核</p>", false, Moment.MomentVisible.PUBLIC);
        var owner = user("admin", "Admin");

        when(client.fetch(User.class, "admin")).thenReturn(Mono.just(owner));
        when(client.fetch(Moment.class, "m1")).thenReturn(Mono.just(approvedMoment));
        when(client.fetch(Moment.class, "m2")).thenReturn(Mono.just(unapprovedMoment));

        var converter = new DocumentConverter(client, externalUrlSupplier);
        var provider = new MomentHaloDocumentsProvider(client, converter);

        var doc = provider.fetchByRef(Ref.of(approvedMoment)).block();
        assertThat(doc).isNotNull();
        assertThat(doc.getResourceRef()).isEqualTo(Ref.of(approvedMoment));
        assertThat(doc.getPermalink()).isEqualTo("https://example.com/moments/m1");

        assertThat(provider.fetchByRef(Ref.of(unapprovedMoment)).block()).isNull();
        assertThat(provider.fetchByRef(
            Ref.of("other", GroupVersionKind.fromExtension(User.class))).block()).isNull();
        assertThat(provider.fetchByRef(null).block()).isNull();
    }

    @Test
    void serializesFollowUpCreatedAtAsStringToPreservePrecisionInStructuredLocalization() {
        var followUp = new Moment.MomentFollowUp();
        followUp.setId("f1");
        followUp.setContent("后续进展");
        followUp.setCreatedAt(Instant.parse("2026-12-25T04:50:25.247233308Z"));

        var mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        var node = mapper.valueToTree(followUp);

        assertThat(node.path("createdAt").isTextual()).isTrue();
        assertThat(node.path("createdAt").asText()).isEqualTo("2026-12-25T04:50:25.247233308Z");
        var restored = mapper.convertValue(node, Moment.MomentFollowUp.class);
        assertThat(restored.getCreatedAt()).isEqualTo(followUp.getCreatedAt());
    }

    @Test
    void roundTripsMomentThroughStrictJacksonForTranslationProjection() {
        var moment = moment("m-roundtrip", "<p>你好</p>", true, Moment.MomentVisible.PUBLIC);
        var emotion = new Moment.MomentEmotion();
        emotion.setMood("😊 开心");
        emotion.setWeather("晴 · 22°C");
        emotion.setLocation("成都市");
        emotion.setWeatherSource("open-meteo");
        moment.getSpec().setEmotion(emotion);
        var followUp = new Moment.MomentFollowUp();
        followUp.setId("f1");
        followUp.setContent("后续进展");
        followUp.setCreatedAt(Instant.parse("2026-12-25T04:50:25.247233308Z"));
        moment.getSpec().setFollowUps(List.of(followUp));
        var status = new Moment.Status();
        status.setPermalink("/moments/m-roundtrip");
        status.setExcerpt("你好");
        moment.setStatus(status);

        var mapper = new ObjectMapper().registerModule(new JavaTimeModule());
        var tree = mapper.valueToTree(moment);

        assertThat(tree.has("approved")).isFalse();
        assertThat(tree.has("publiclyVisible")).isFalse();
        var copy = mapper.convertValue(tree, Moment.class);
        assertThat(copy.getMetadata().getName()).isEqualTo("m-roundtrip");
        assertThat(copy.getSpec().getEmotion().getWeatherSource()).isEqualTo("open-meteo");
        assertThat(copy.getSpec().getFollowUps().getFirst().getCreatedAt())
            .isEqualTo(followUp.getCreatedAt());
    }

    private static Moment moment(
        String name, String html, boolean approved, Moment.MomentVisible visible) {
        var moment = new Moment();
        var metadata = new Metadata();
        metadata.setName(name);
        metadata.setCreationTimestamp(Instant.parse("2026-12-25T00:00:00Z"));
        moment.setMetadata(metadata);

        var content = new Moment.MomentContent();
        content.setHtml(html);
        content.setRaw(html);

        var spec = new Moment.MomentSpec();
        spec.setContent(content);
        spec.setOwner("admin");
        spec.setApproved(approved);
        spec.setVisible(visible);
        spec.setReleaseTime(Instant.parse("2026-12-25T00:00:00Z"));
        moment.setSpec(spec);
        return moment;
    }

    private static User user(String name, String displayName) {
        var user = new User();
        var metadata = new Metadata();
        metadata.setName(name);
        user.setMetadata(metadata);
        var spec = new User.UserSpec();
        spec.setDisplayName(displayName);
        user.setSpec(spec);
        return user;
    }
}
