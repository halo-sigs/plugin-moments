package run.halo.moments.followup;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;

public record FollowUpRequest(
    @Schema(requiredMode = REQUIRED, description = "Plain-text follow-up",
        minLength = 1, maxLength = 1000)
    String content,
    @Schema(description = "Publication time of this follow-up, no later than now")
    Instant createdAt
) {
    public FollowUpRequest(String content) {
        this(content, null);
    }
}
