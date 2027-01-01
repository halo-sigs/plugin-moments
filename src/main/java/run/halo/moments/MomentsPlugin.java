package run.halo.moments;

import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Optional;
import java.util.Set;
import org.jsoup.Jsoup;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.lang.Nullable;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;
import run.halo.app.extension.Scheme;
import run.halo.app.extension.SchemeManager;
import run.halo.app.extension.index.IndexSpecs;
import run.halo.app.plugin.BasePlugin;
import run.halo.app.plugin.PluginContext;

@Component
public class MomentsPlugin extends BasePlugin {

    private final SchemeManager schemeManager;
    private final ApplicationEventPublisher eventPublisher;

    public MomentsPlugin(PluginContext pluginContext, SchemeManager schemeManager,
        ApplicationEventPublisher eventPublisher) {
        super(pluginContext);
        this.schemeManager = schemeManager;
        this.eventPublisher = eventPublisher;
    }

    @Override
    public void start() {
        schemeManager.unregister(Scheme.buildFromType(Moment.class));
        schemeManager.register(Moment.class, indexSpecs -> {
            indexSpecs.add(IndexSpecs.<Moment, String>multi("spec.tags", String.class)
                .indexFunc(moment -> {
                    var tags = moment.getSpec().getTags();
                    return tags == null ? Set.of() : tags;
                }));
            indexSpecs.add(IndexSpecs.<Moment, String>single("spec.owner", String.class)
                .indexFunc(moment -> moment.getSpec().getOwner()));
            indexSpecs.add(IndexSpecs.<Moment, Instant>single("spec.releaseTime", Instant.class)
                .indexFunc(moment -> moment.getSpec().getReleaseTime()));
            indexSpecs.add(IndexSpecs.<Moment, Boolean>single("spec.pinned", Boolean.class)
                .indexFunc(moment -> Boolean.TRUE.equals(moment.getSpec().getPinned())));
            indexSpecs.add(IndexSpecs.<Moment, String>single("spec.visible", String.class)
                .indexFunc(moment -> {
                    var visible = moment.getSpec().getVisible();
                    return visible == null ? null : visible.name();
                }));
            indexSpecs.add(IndexSpecs.<Moment, Boolean>single("spec.approved", Boolean.class)
                .indexFunc(moment -> moment.getSpec().getApproved()));
            indexSpecs.add(IndexSpecs.<Moment, String>single("spec.contentText", String.class)
                .indexFunc(moment -> {
                    var spec = moment.getSpec();
                    return spec == null ? null : extractContentText(spec.getContent());
                }));
            indexSpecs.add(IndexSpecs.<Moment, String>multi("spec.tagPrefixes", String.class)
                .indexFunc(moment -> {
                    var spec = moment.getSpec();
                    if (spec == null) {
                        return Set.of();
                    }
                    return extractTagPrefixes(spec.getTags());
                }));
            indexSpecs.add(IndexSpecs.<Moment, String>single("spec.tagsText", String.class)
                .indexFunc(moment -> {
                    var spec = moment.getSpec();
                    var tags = spec == null ? null : spec.getTags();
                    if (tags == null || tags.isEmpty()) {
                        return null;
                    }
                    return String.join(" ", tags);
                }));
            indexSpecs.add(IndexSpecs.<Moment, Boolean>single("spec.hasMedia", Boolean.class)
                .indexFunc(moment -> {
                    var spec = moment.getSpec();
                    var content = spec == null ? null : spec.getContent();
                    if (content == null || content.getMedium() == null) {
                        return Boolean.FALSE;
                    }
                    return !content.getMedium().isEmpty();
                }));
            indexSpecs.add(
                IndexSpecs.<Moment, Boolean>single(
                        Moment.REQUIRE_SYNC_ON_STARTUP_INDEX_NAME, Boolean.class)
                    .indexFunc(moment -> {
                        var status = moment.getStatus();
                        var observedVersion = Optional.ofNullable(status)
                            .map(Moment.Status::getObservedVersion)
                            .orElse(-1L);
                        var version = moment.getMetadata().getVersion();
                        if (version == null || observedVersion < version) {
                            return Boolean.TRUE;
                        }
                        if (status == null
                            || !StringUtils.hasText(status.getPermalink())
                            || !StringUtils.hasText(status.getExcerpt())) {
                            return Boolean.TRUE;
                        }
                        // don't care about the false case
                        return null;
                    }));
        });
        eventPublisher.publishEvent(new SchemeRegistered(this));
    }

    @Override
    public void stop() {
        schemeManager.unregister(Scheme.buildFromType(Moment.class));
    }

    /**
     * Extracts plain searchable text from a moment's HTML (or raw) content for keyword indexing.
     *
     * @param content moment content payload; may be {@code null}
     * @return trimmed plain text, or {@code null} if no searchable text is present
     */
    @Nullable
    static String extractContentText(@Nullable Moment.MomentContent content) {
        if (content == null) {
            return null;
        }
        var source = StringUtils.hasText(content.getHtml()) ? content.getHtml() : content.getRaw();
        if (!StringUtils.hasText(source)) {
            return null;
        }
        var text = Jsoup.parse(source).text().replace('\u00a0', ' ').trim();
        return StringUtils.hasText(text) ? text : null;
    }

    /**
     * Expands slash-delimited tags (e.g. {@code 开发/Halo/UI}) into all ancestor prefixes plus the
     * full tag so hierarchical tag navigation matches both exact tags and descendant tags.
     *
     * @param tags raw tags stored on a moment; may be {@code null} or empty
     * @return set of normalized tag prefixes and full tags
     */
    static Set<String> extractTagPrefixes(@Nullable Set<String> tags) {
        if (tags == null || tags.isEmpty()) {
            return Set.of();
        }
        var prefixes = new LinkedHashSet<String>();
        for (var rawTag : tags) {
            if (!StringUtils.hasText(rawTag)) {
                continue;
            }
            var normalized = rawTag.trim();
            prefixes.add(normalized);
            var builder = new StringBuilder();
            for (var segment : normalized.split("/")) {
                var cleanSegment = segment.trim();
                if (!StringUtils.hasText(cleanSegment)) {
                    continue;
                }
                if (!builder.isEmpty()) {
                    builder.append('/');
                }
                builder.append(cleanSegment);
                prefixes.add(builder.toString());
            }
        }
        return prefixes;
    }
}
