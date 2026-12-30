package run.halo.moments.followup;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;

@Schema(description = "Supply content, publication time or both. Omitted fields are preserved.")
public record UpdateFollowUpRequest(
    @Schema(description = "Plain-text follow-up", minLength = 1, maxLength = 1000)
    String content,
    @Schema(description = "Publication time of this follow-up, no later than now")
    Instant createdAt
) {
}
