package run.halo.moments.uc;

import static org.springdoc.core.fn.builders.apiresponse.Builder.responseBuilder;
import static org.springdoc.core.fn.builders.content.Builder.contentBuilder;
import static org.springdoc.core.fn.builders.parameter.Builder.parameterBuilder;
import static org.springdoc.core.fn.builders.requestbody.Builder.requestBodyBuilder;

import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;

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

import io.swagger.v3.oas.annotations.enums.ParameterIn;
import lombok.AllArgsConstructor;
import reactor.core.publisher.Mono;
import run.halo.app.core.extension.endpoint.CustomEndpoint;
import run.halo.app.extension.GroupVersion;
import run.halo.app.extension.ListResult;
import run.halo.app.infra.AnonymousUserConst;
import run.halo.moments.ListedMoment;
import run.halo.moments.Moment;
import run.halo.moments.MomentQuery;
import run.halo.moments.MomentSummary;
import run.halo.moments.MomentSummaryParams;
import run.halo.moments.followup.FollowUpRequest;
import run.halo.moments.followup.MomentFollowUpService;
import run.halo.moments.followup.UpdateFollowUpRequest;
import run.halo.moments.service.MomentService;
import run.halo.moments.service.RoleService;
import run.halo.moments.util.AuthorityUtils;

/**
 * A custom endpoint for {@link run.halo.moments.Moment}.
 *
 * @author LIlGG
 * @since 1.0.0
 */
@Component
@AllArgsConstructor
public class UcMomentEndpoint implements CustomEndpoint {

    private final MomentService momentService;

    private final RoleService roleService;

    private final MomentFollowUpService followUpService;

    @Override
    public RouterFunction<ServerResponse> endpoint() {
        final var tag = groupVersion() + "/moment";
        return SpringdocRouteBuilder.route()
            .POST("moments/{name}/follow-ups", this::appendMyFollowUp,
                builder -> builder.operationId("AppendMyMomentFollowUp")
                    .description("Append a follow-up to the current user's moment.")
                    .tag(tag)
                    .parameter(parameterBuilder().name("name").in(ParameterIn.PATH)
                        .required(true).implementation(String.class))
                    .requestBody(requestBodyBuilder().required(true)
                        .implementation(FollowUpRequest.class))
                    .response(responseBuilder().responseCode("200").implementation(Moment.class))
                    .response(responseBuilder().responseCode("409")
                        .description("Concurrent updates exhausted follow-up retries. Retry the request.")))
            .PATCH("moments/{name}/follow-ups/{followUpId}", this::updateMyFollowUp,
                builder -> builder.operationId("UpdateMyMomentFollowUp")
                    .description("Edit the content or publication time of an owned follow-up.")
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
            .DELETE("moments/{name}/follow-ups/{followUpId}", this::deleteMyFollowUp,
                builder -> builder.operationId("DeleteMyMomentFollowUp")
                    .description("Delete a follow-up from an owned moment.")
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
            .GET("moments", this::listMyMoment, builder -> {
                builder.operationId("ListMyMoments")
                    .description("List My moments.")
                    .tag(tag)
                    .response(responseBuilder()
                        .implementation(ListResult.generateGenericClass(ListedMoment.class))
                    );
                MomentQuery.buildParameters(builder);
            })
            .GET("moments/summary", this::getMySummary,
                builder -> builder.operationId("GetMyMomentsSummary")
                    .description("Get aggregated summary for the current user's moments.")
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
            .GET("moments/{name}", this::getMyMoment,
                builder -> builder.operationId("GetMyMoment")
                    .description("Get a My Moment.")
                    .tag(tag)
                    .parameter(parameterBuilder()
                        .name("name")
                        .in(ParameterIn.PATH)
                        .required(true)
                        .implementation(String.class)
                    )
                    .response(responseBuilder()
                        .implementation(Moment.class))
            )
            .POST("moments", this::createMyMoment,
                builder -> builder.operationId("CreateMyMoment")
                    .description("Create a My Moment.")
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
            .PUT("moments/{name}", this::updateMyMoment,
                builder -> builder.operationId("UpdateMyMoment")
                    .description("Update a My Moment.")
                    .tag(tag)
                    .parameter(parameterBuilder()
                        .name("name")
                        .in(ParameterIn.PATH)
                        .required(true)
                        .implementation(String.class)
                    )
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
            .DELETE("moments/{name}", this::deleteMyMoment,
                builder -> builder.operationId("DeleteMyMoment")
                    .description("Delete a My Moment.")
                    .tag(tag)
                    .parameter(parameterBuilder()
                        .name("name")
                        .in(ParameterIn.PATH)
                        .required(true)
                        .implementation(String.class)
                    )
                    .response(responseBuilder()
                        .implementation(Moment.class))
            )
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
            .build();
    }

    private Mono<ServerResponse> appendMyFollowUp(ServerRequest request) {
        return getCurrentUser()
            .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.UNAUTHORIZED)))
            .flatMap(user -> request.bodyToMono(FollowUpRequest.class)
                .switchIfEmpty(Mono.error(new ServerWebInputException("请输入后续内容")))
                .flatMap(body -> canSkipReview(user)
                    .flatMap(approved -> followUpService.append(request.pathVariable("name"),
                        body,
                        MomentFollowUpService.FollowUpPolicy.forOwner(user.getName(), !approved)))))
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> updateMyFollowUp(ServerRequest request) {
        return getCurrentUser()
            .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.UNAUTHORIZED)))
            .flatMap(user -> request.bodyToMono(UpdateFollowUpRequest.class)
                .switchIfEmpty(Mono.error(new ServerWebInputException("请提供后续内容或发布时间")))
                .flatMap(body -> canSkipReview(user)
                    .flatMap(approved -> followUpService.update(request.pathVariable("name"),
                        request.pathVariable("followUpId"), body,
                        MomentFollowUpService.FollowUpPolicy.forOwner(user.getName(), !approved)))))
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<Boolean> canSkipReview(Authentication user) {
        return roleService.joint(AuthorityUtils.authoritiesToRoles(user.getAuthorities()),
            Set.of(AuthorityUtils.MOMENT_PUBLISH_APPROVAL_ROLE_NAME, AuthorityUtils.SUPER_ROLE_NAME));
    }

    private Mono<ServerResponse> deleteMyFollowUp(ServerRequest request) {
        return getCurrentUser()
            .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.UNAUTHORIZED)))
            .flatMap(user -> followUpService.delete(request.pathVariable("name"),
                request.pathVariable("followUpId"),
                MomentFollowUpService.FollowUpPolicy.forOwner(user.getName(), false)))
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> deleteMyMoment(ServerRequest request) {
        var name = request.pathVariable("name");
        return getMyMoment(name)
            .flatMap(momentService::deleteBy)
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> updateMyMoment(ServerRequest request) {
        var name = request.pathVariable("name");
        return getMyMoment(name)
            .flatMap(oldMoment -> {
                Moment.MomentSpec oldSpec = oldMoment.getSpec();

                return request.bodyToMono(Moment.class)
                    .doOnNext(newMoment -> {
                        Moment.MomentSpec newSpec = newMoment.getSpec();
                        newSpec.setPinned(oldSpec.getPinned());
                        newSpec.setOwner(oldSpec.getOwner());
                        // Only the dedicated follow-up endpoints may change these records.
                        newSpec.setFollowUps(oldSpec.getFollowUps());
                        var followUpTags = MomentFollowUpService.extractTagsFromFollowUps(
                            oldSpec.getFollowUps());
                        if (!followUpTags.isEmpty()) {
                            var mergedTags = newSpec.getTags() == null
                                ? new LinkedHashSet<String>()
                                : new LinkedHashSet<>(newSpec.getTags());
                            mergedTags.addAll(followUpTags);
                            newSpec.setTags(mergedTags);
                        }
                        if (newSpec.getReleaseTime() == null) {
                            newSpec.setReleaseTime(oldSpec.getReleaseTime());
                        }
                        // Every update needs to be re-reviewed.
                        newSpec.setApproved(false);
                    })
                    .flatMap(momentService::updateBy);
            })
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> getMyMoment(ServerRequest request) {
        var name = request.pathVariable("name");
        return getMyMoment(name)
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<Moment> getMyMoment(String momentName) {
        return getCurrentUser()
            .flatMap(user -> momentService.getByUsername(momentName, user.getName())
                .switchIfEmpty(
                    Mono.error(() -> new ResponseStatusException(HttpStatus.NOT_FOUND,
                        "The moment was not found or deleted"))
                )
            );
    }

    private Mono<ServerResponse> createMyMoment(ServerRequest request) {
        return getCurrentUser()
            .flatMap(user -> request.bodyToMono(Moment.class)
                .flatMap(post -> {
                    post.getSpec().setApproved(false);
                    post.getSpec().setPinned(false);
                    post.getSpec().setOwner(user.getName());
                    var roles = AuthorityUtils.authoritiesToRoles(user.getAuthorities());
                    return roleService.joint(roles,
                            Set.of(AuthorityUtils.MOMENT_PUBLISH_APPROVAL_ROLE_NAME,
                                AuthorityUtils.SUPER_ROLE_NAME))
                        .doOnNext(result -> {
                            if (result) {
                                // If it is a user with audit authority, there is no need to review.
                                post.getSpec().setApproved(true);
                                post.getSpec().setApprovedTime(Instant.now());
                            }
                        })
                        .thenReturn(post);
                })
            )
            .flatMap(momentService::create)
            .flatMap(moment -> ServerResponse.ok().bodyValue(moment));
    }

    private Mono<ServerResponse> listMyMoment(ServerRequest request) {
        return getCurrentUser()
            .map(user -> new MomentQuery(request.exchange(), user.getName()))
            .flatMap(momentService::listMoment)
            .flatMap(listedMoments -> ServerResponse.ok().bodyValue(listedMoments));
    }

    private Mono<ServerResponse> getMySummary(ServerRequest request) {
        var params = MomentSummaryParams.from(request);
        return getCurrentUser()
            .filter(user -> StringUtils.isNotBlank(user.getName()))
            .filter(user -> !AnonymousUserConst.isAnonymousUser(user.getName()))
            .switchIfEmpty(Mono.error(new ResponseStatusException(HttpStatus.UNAUTHORIZED)))
            .flatMap(user -> momentService.getSummary(
                params.days(), params.zoneId(), user.getName(), params.endDate()))
            .flatMap(summary -> ServerResponse.ok().bodyValue(summary));
    }

    private Mono<Authentication> getCurrentUser() {
        return ReactiveSecurityContextHolder.getContext()
            .map(SecurityContext::getAuthentication);
    }

    private Mono<ServerResponse> listMyTags(ServerRequest request) {
        String name = request.queryParam("name").orElse(null);
        return getCurrentUser()
            .map(user -> new MomentQuery(request.exchange(), user.getName()))
            .flatMapMany(momentService::listAllTags)
            .filter(tagName -> StringUtils.isBlank(name) || StringUtils.containsIgnoreCase(tagName,
                name))
            .collectList()
            .flatMap(result -> ServerResponse.ok().bodyValue(result));
    }

    @Override
    public GroupVersion groupVersion() {
        return GroupVersion.parseAPIVersion("uc.api.moment.halo.run/v1alpha1");
    }
}
