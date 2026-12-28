package run.halo.moments;

import java.time.Instant;
import java.util.Optional;
import java.util.Set;
import org.springframework.context.ApplicationEventPublisher;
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
            indexSpecs.add(IndexSpecs.<Moment, String>single("spec.visible", String.class)
                .indexFunc(moment -> {
                    var visible = moment.getSpec().getVisible();
                    return visible == null ? null : visible.name();
                }));
            indexSpecs.add(IndexSpecs.<Moment, Boolean>single("spec.approved", Boolean.class)
                .indexFunc(moment -> moment.getSpec().getApproved()));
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
}
