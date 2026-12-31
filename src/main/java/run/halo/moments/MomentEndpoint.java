package run.halo.moments;

import static org.springdoc.core.fn.builders.apiresponse.Builder.responseBuilder;
import static org.springdoc.core.fn.builders.content.Builder.contentBuilder;
import static org.springdoc.core.fn.builders.parameter.Builder.parameterBuilder;
import static org.springdoc.core.fn.builders.requestbody.Builder.requestBodyBuilder;

import io.swagger.v3.oas.annotations.enums.ParameterIn;
import java.time.Instant;
import lombok.AllArgsConstructor;
import org.apache.commons.lang3.StringUtils;
import org.springdoc.core.fn.builders.schema.Builder;
import org.springdoc.webflux.core.fn.SpringdocRouteBuilder;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.stereotype.Component;
import org.springframework.web.reactive.function.server.RouterFunction;
import org.springframework.web.reactive.function.server.ServerRequest;
import org.springframework.web.reactive.function.server.ServerResponse;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.server.ServerWebInputException;
import reactor.core.publisher.Mono;
import run.halo.app.core.extension.endpoint.CustomEndpoint;
import run.halo.app.extension.GroupVersion;
import run.halo.app.extension.ListResult;
import run.halo.moments.followup.FollowUpRequest;
import run.halo.moments.followup.MomentFollowUpService;
import run.halo.moments.followup.UpdateFollowUpRequest;
import run.halo.moments.service.MomentService;

/**
 * A custom endpoint for {@link run.halo.moments.Moment}.
 *
 * @author LIlGG
 * @since 1.0.0
 */
@Component
@AllArgsConstructor
public class MomentEndpoint implements CustomEndpoint {

    private final MomentService momentService;

    private final MomentFollowUpService followUpService;

    @Override
    public RouterFunction<ServerResponse> endpoint() {
        final var tag = "console.api.moment.halo.run/v1alpha1/Moment";
        return SpringdocRouteBuilder.route()
            .POST("moments/{name}/follow-ups", this::appendFollowUp,
                builder -> builder.operationId("AppendMomentFollowUp")
                    .description("Append a follow-up to a moment.")
                    .tag(tag)
                    .parameter(parameterBuilder().name("name").in(ParameterIn.PATH)
                        .required(true).implementation(String.class))
                    .requestBody(requestBodyBuilder().required(true)
                        .implementation(FollowUpRequest.class))
                    .response(responseBuilder().responseCode("200").implementation(Moment.class))
                    .response(responseBuilder().responseCode("409")
                        .description("Concurrent updates exhausted follow-up retries. Retry the request.")))
            .PATCH("moments/{name}/follow-ups/{followUpId}", this::updateFollowUp,
                builder -> builder.operationId("UpdateMomentFollowUp")
                    .description("Edit the content or publication time of a moment follow-up.")
                    .tag(tag)
                    .parameter(parameterBuilder().name("name").in(ParameterIn.PATH)
                        .required(true).implementation(String.class))
                    .parameter(parameterBuilder().name("followUpId").in(ParameterIn.PATH)
                        .required(true).implementation(String.class))
                    .requestBody(requestBodyBuilder().required(true)
                        .implementation(UpdateFollowUpRequest.class))
                    .response(responseBuilder().responseCode("400")
                        .description("Invalid content or publication time."))
                    .response(responseBuilder().responseCode("200").implementation(Moment.class))
                    .response(responseBuilder().responseCode("404")
                        .description("Moment or follow-up not found."))
                    .response(responseBuilder().responseCode("409")
                        .description("Concurrent updates exhausted follow-up retries.")))
            .DELETE("moments/{name}/follow-ups/{followUpId}", this::deleteFollowUp,
                builder -> builder.operationId("DeleteMomentFollowUp")
                    .description("Delete a follow-up from a moment.")
                    .tag(tag)
                    .parameter(parameterBuilder().name("name").in(ParameterIn.PATH)
                        .required(true).implementation(String.class))
                    .parameter(parameterBuilder().name("followUpId").in(ParameterIn.PATH)
                        .required(true).implementation(String.class))
                    .response(responseBuilder().responseCode("200").implementation(Moment.class))
                    .response(responseBuilder().responseCode("404")
                        .description("Moment or follow-up not found."))
                    .response(responseBuilder().responseCode("409")
                        .description("Concurrent updates exhausted follow-up retries.")))
            .GET("moments", this::listMoment, builder -> {
                builder.operationId("ListMoments")
                    .description("List moments.")
                    .tag(tag)
                    .response(responseBuilder()
                        .implementation(ListResult.generateGenericClass(ListedMoment.class))
                    );
                MomentQuery.buildParameters(builder);
            })
            .GET("moments/summary", this::getSummary,
                builder -> builder.operationId("GetMomentsSummary")
                    .description("Get aggregated console summary for moments.")
                    .tag(tag)
                    .parameter(parameterBuilder()
                        .name("days")
                        .in(ParameterIn.QUERY)
                        .description("Number of trailing days for daily activity counts (1-366).")
                        .required(false)
                        .implementation(Integer.class)
                    )
                    .parameter(parameterBuilder()
                        .name("timezone")
                        .in(ParameterIn.QUERY)
                        .description("IANA time zone identifier for grouping daily counts.")
                        .required(false)
                        .implementation(String.class)
                    )
                    .parameter(parameterBuilder()
                        .name("endDate")
                        .in(ParameterIn.QUERY)
                        .description("Optional inclusive window end date in YYYY-MM-DD format.")
                        .required(false)
                        .implementation(String.class)
                    )
                    .response(responseBuilder()
                        .implementation(MomentSummary.class)
                    ))
            .GET("moments/{name}", this::getMoment,
                builder -> builder.operationId("GetMoment")
                    .description("Get a moment by name.")
                    .tag(tag)
                    .parameter(parameterBuilder()
                        .name("name")
                        .in(ParameterIn.PATH)
                        .description("Moment name")
                        .required(true)
                        .implementation(String.class)
                    )
                    .response(responseBuilder()
                        .implementation(ListedMoment.class)
                    ))
            .GET("tags", this::listMyTags,
                builder -> builder.operationId("ListTags")
                    .description("List all moment tags.")
                    .tag(tag)
                    .parameter(parameterBuilder()
                        .name("name")
                        .in(ParameterIn.QUERY)
                        .description("Tag name to query")
                        .required(false)
                        .implementation(String.class)
                    )
                    .response(responseBuilder()
                        .implementationArray(String.class)
                    ))
            .POST("moments", this::createMoment,
                builder -> builder.operationId("CreateMoment")
                    .description("Create a Moment.")
                    .tag(tag)
                    .requestBody(requestBodyBuilder()
                        .required(true)
                        .content(contentBuilder()
                            .mediaType(MediaType.APPLICATION_JSON_VALUE)
                            .schema(Builder.schemaBuilder()
                                .implementation(Moment.class))
                        ))
                    .response(responseBuilder()
                        .implementation(Moment.class))
            )
            .build();
    }

    private Mono<ServerResponse> appendFollowUp(ServerRequest request) {
        return getCurrentUser()
            .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.UNAUTHORIZED)))
            .flatMap(username -> request.bodyToMono(FollowUpRequest.class)
                .switchIfEmpty(Mono.error(new ServerWebInputException("请输入后续内容")))
                .flatMap(body -> followUpService.append(request.pathVariable("name"),
                    body, MomentFollowUpService.FollowUpPolicy.forConsoleManager(username))))
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> updateFollowUp(ServerRequest request) {
        return getCurrentUser()
            .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.UNAUTHORIZED)))
            .flatMap(username -> request.bodyToMono(UpdateFollowUpRequest.class)
                .switchIfEmpty(Mono.error(new ServerWebInputException("请提供后续内容或发布时间")))
                .flatMap(body -> followUpService.update(request.pathVariable("name"),
                    request.pathVariable("followUpId"), body,
                    MomentFollowUpService.FollowUpPolicy.forConsoleManager(username))))
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> deleteFollowUp(ServerRequest request) {
        return getCurrentUser()
            .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.UNAUTHORIZED)))
            .flatMap(username -> followUpService.delete(request.pathVariable("name"),
                request.pathVariable("followUpId"),
                MomentFollowUpService.FollowUpPolicy.forConsoleManager(username)))
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> getMoment(ServerRequest request) {
        var name = request.pathVariable("name");
        return momentService.findMomentByName(name)
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> getSummary(ServerRequest request) {
        var params = MomentSummaryParams.from(request);
        return momentService.getSummary(params.days(), params.zoneId(), null, params.endDate())
            .flatMap(summary -> ServerResponse.ok().bodyValue(summary));
    }

    @Override
    public GroupVersion groupVersion() {
        return GroupVersion.parseAPIVersion("console.api.moment.halo.run/v1alpha1");
    }

    private Mono<ServerResponse> createMoment(ServerRequest serverRequest) {
        return serverRequest.bodyToMono(Moment.class)
            .map(moment -> {
                moment.getSpec().setApproved(true);
                moment.getSpec().setApprovedTime(Instant.now());
                return moment;
            })
            .flatMap(momentService::create)
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> listMoment(ServerRequest serverRequest) {
        MomentQuery query = new MomentQuery(serverRequest.exchange());
        return momentService.listMoment(query)
            .flatMap(listedMoments -> ServerResponse.ok().bodyValue(listedMoments));
    }

    private Mono<ServerResponse> listMyTags(ServerRequest request) {
        String name = request.queryParam("name").orElse(null);
        return getCurrentUser()
            .map(username -> new MomentQuery(request.exchange(), username))
            .flatMapMany(momentService::listAllTags)
            .filter(tagName -> StringUtils.isBlank(name) || StringUtils.containsIgnoreCase(tagName,
                name))
            .collectList()
            .flatMap(result -> ServerResponse.ok().bodyValue(result));
    }

    private Mono<String> getCurrentUser() {
        return ReactiveSecurityContextHolder.getContext()
            .map(SecurityContext::getAuthentication)
            .map(Authentication::getName);
    }
}
