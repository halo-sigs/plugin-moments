package run.halo.moments.followup;

import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;

/**
 * Request payload for appending a follow-up to an active moment.
 * Supply {@code html} for rich-text follow-ups or {@code content} for plain-text follow-ups.
 */
@Schema(description = "Supply html or content (plain text) to append a follow-up.")
public record FollowUpRequest(
    @Schema(description = "Plain-text follow-up when html is not provided",
        minLength = 1, maxLength = 1000)
    String content,
    @Schema(description = "Rendered HTML content of this follow-up", maxLength = 65535)
    String html,
    @Schema(description = "Publication time of this follow-up, no later than now")
    Instant createdAt
) {
    public FollowUpRequest(String content) {
        this(content, null, null);
    }

    public FollowUpRequest(String content, Instant createdAt) {
        this(content, null, createdAt);
    }
}
