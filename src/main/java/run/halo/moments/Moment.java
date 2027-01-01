package run.halo.moments;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import com.fasterxml.jackson.annotation.JsonFormat;
import com.fasterxml.jackson.annotation.JsonIgnore;
import io.swagger.v3.oas.annotations.media.ArraySchema;
import io.swagger.v3.oas.annotations.media.Schema;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.ToString;
import run.halo.app.extension.AbstractExtension;
import run.halo.app.extension.GVK;
import run.halo.app.extension.GroupVersionKind;

@GVK(group = "moment.halo.run", version = "v1alpha1", kind = "Moment",
    plural = "moments", singular = "moment")
@Data
@EqualsAndHashCode(callSuper = true)
@ToString(callSuper = true)
public class Moment extends AbstractExtension {
    public static final GroupVersionKind GVK = GroupVersionKind.fromExtension(Moment.class);
    public static final String REQUIRE_SYNC_ON_STARTUP_INDEX_NAME = "requireSyncOnStartup";

    @Schema(requiredMode = REQUIRED)
    private MomentSpec spec;

    private Status status;

    @Data
    public static class MomentSpec {

        @Schema(requiredMode = REQUIRED)
        private MomentContent content;

        @Schema(description = "Release timestamp. This field can be customized by owner")
        private Instant releaseTime;

        @Schema(description = "Pin this moment to the top of the list", defaultValue = "false")
        private Boolean pinned;

        @Schema(description = "Visible indicates when to show publicly. Default is public",
            defaultValue = "PUBLIC")
        private MomentVisible visible;

        @Schema(requiredMode = REQUIRED, description = "Owner of the moment")
        private String owner;

        @Schema(description = "Tags of the moment")
        private Set<String> tags;

        @Schema(description = "Optional mood, weather and location captured with the moment")
        private MomentEmotion emotion;

        @ArraySchema(arraySchema = @Schema(description = "Follow-ups, in append order"),
            maxItems = 100)
        private List<MomentFollowUp> followUps;

        @Schema(defaultValue = "false")
        private Boolean approved;

        private Instant approvedTime;
    }

    @Data
    public static class MomentFollowUp {

        @Schema(requiredMode = REQUIRED, description = "Server-generated identifier")
        private String id;

        @Schema(requiredMode = REQUIRED,
            description = "Plain-text representation of the follow-up")
        private String content;

        @Schema(description = "Rendered HTML content of the follow-up")
        private String html;

        @JsonFormat(shape = JsonFormat.Shape.STRING)
        @Schema(requiredMode = REQUIRED, description = "Publication time of the follow-up")
        private Instant createdAt;
    }

    @Data
    public static class MomentEmotion {

        @Schema(description = "Selected mood, including its emoji", maxLength = 32)
        private String mood;

        @Schema(description = "City or locality name. Exact coordinates are not stored",
            maxLength = 100)
        private String location;

        @Schema(description = "Weather snapshot, including temperature when available",
            maxLength = 64)
        private String weather;

        @Schema(description = "Attribution for automatically retrieved weather",
            allowableValues = {"open-meteo"})
        private String weatherSource;
    }

    @Data
    @Schema(name = "MomentStatus")
    public static class Status {
        private long observedVersion;

        private String permalink;

        @Schema(description = "Plain-text excerpt derived from moment content")
        private String excerpt;
    }

    @Data
    public static class MomentContent {

        @Schema(description = "Raw of content")
        private String raw;

        @Schema(description = "Rendered result with HTML format")
        private String html;

        @ArraySchema(
            uniqueItems = true,
            arraySchema = @Schema(description = "Medium of moment"),
            schema = @Schema(description = "Media item of moment"))
        private List<MomentMedia> medium;
    }

    @Data
    public static class MomentMedia {

        @Schema(description = "Type of media")
        private MomentMediaType type;

        @Schema(description = "External URL of media")
        private String url;

        @Schema(description = "Origin type of media.")
        private String originType;
    }

    public enum MomentMediaType {
        PHOTO,
        VIDEO,
        POST,
        AUDIO,
        // TODO Might add more types here in the future
    }

    public enum MomentVisible {
        /**
         * Public is default visible of moment.
         */
        PUBLIC,

        /**
         * Private visible is only for view for self.
         */
        PRIVATE;
        // TODO Might add more visibles here in the future.

        /**
         * Convert value string to {@link MomentVisible}.
         *
         * @param value enum value string
         * @return {@link MomentVisible} if found, otherwise null
         */
        public static MomentVisible from(String value) {
            for (MomentVisible visible : MomentVisible.values()) {
                if (visible.name().equalsIgnoreCase(value)) {
                    return visible;
                }
            }
            return null;
        }
    }

    @JsonIgnore
    public boolean isApproved() {
        return Boolean.TRUE.equals(this.getSpec().getApproved());
    }

    @JsonIgnore
    public boolean isPubliclyVisible() {
        return MomentVisible.PUBLIC.equals(this.getSpec().getVisible());
    }
}
