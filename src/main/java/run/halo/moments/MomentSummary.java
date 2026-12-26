package run.halo.moments;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import io.swagger.v3.oas.annotations.media.Schema;
import java.util.List;
import java.util.Map;

/**
 * Aggregated console summary for moments, including status counts, tag frequencies, and daily
 * publishing activity for heatmap rendering.
 */
@Schema(name = "MomentSummary", description = "Console summary metrics for moments.")
public record MomentSummary(
    @Schema(requiredMode = REQUIRED, description = "Total number of active moments.")
    long total,

    @Schema(requiredMode = REQUIRED, description = "Number of approved public moments.")
    long publicCount,

    @Schema(requiredMode = REQUIRED, description = "Number of private moments.")
    long privateCount,

    @Schema(requiredMode = REQUIRED, description = "Number of moments awaiting review.")
    long pendingCount,

    @Schema(requiredMode = REQUIRED, description = "Number of moments containing media attachments.")
    long mediaCount,

    @Schema(requiredMode = REQUIRED, description = "Number of days with at least one moment in range.")
    long activeDays,

    @Schema(requiredMode = REQUIRED, description = "Daily moment counts keyed by YYYY-MM-DD.")
    Map<String, Long> dailyCounts,

    @Schema(requiredMode = REQUIRED, description = "Tags sorted by descending usage count.")
    List<TagStat> tags
) {

    /**
     * Aggregated usage count for a single moment tag.
     */
    @Schema(name = "MomentTagStat", description = "Usage count for a single moment tag.")
    public record TagStat(
        @Schema(requiredMode = REQUIRED, description = "Tag name.")
        String name,

        @Schema(requiredMode = REQUIRED, description = "Number of moments using this tag.")
        long count
    ) {
    }
}
