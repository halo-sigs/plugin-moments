package run.halo.moments.followup;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;

/**
 * Request payload for updating an existing follow-up.
 * Supply {@code html}, {@code content}, {@code createdAt}, or a combination; omitted fields are
 * preserved.
 */
@Schema(description = "Supply html, content, publication time or a combination. Omitted fields "
    + "are preserved.")
public record UpdateFollowUpRequest(
    @Schema(description = "Plain-text follow-up when html is not provided",
        minLength = 1, maxLength = 1000)
    String content,
    @Schema(description = "Rendered HTML content of this follow-up", maxLength = 65535)
    String html,
    @Schema(description = "Publication time of this follow-up, no later than now")
    Instant createdAt
) {
    public UpdateFollowUpRequest(String content, Instant createdAt) {
        this(content, null, createdAt);
    }
}
