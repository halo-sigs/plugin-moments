package run.halo.moments.sitemap;

import static org.springframework.data.domain.Sort.Order.desc;
import static run.halo.app.extension.ExtensionUtil.notDeleting;
import static run.halo.app.extension.index.query.Queries.equal;

import java.time.Instant;
import org.springframework.data.domain.Sort;
import reactor.core.publisher.Mono;
import run.halo.app.extension.ListOptions;
import run.halo.app.extension.PageRequestImpl;
import run.halo.app.extension.ReactiveExtensionClient;
import run.halo.moments.Moment;
import run.halo.sitemap.SitemapEntry;
import run.halo.sitemap.SitemapPage;
import run.halo.sitemap.SitemapSource;

public class MomentSitemapSource implements SitemapSource {

    private static final Sort SORT = Sort.by(desc("spec.releaseTime"), desc("metadata.name"));

    private final ReactiveExtensionClient client;

    public MomentSitemapSource(ReactiveExtensionClient client) {
        this.client = client;
    }

    @Override
    public String name() {
        return "moments";
    }

    @Override
    public Mono<SitemapPage> list(int page, int size) {
        var listOptions = ListOptions.builder()
            .andQuery(notDeleting())
            .andQuery(equal("spec.approved", Boolean.TRUE))
            .andQuery(equal("spec.visible", Moment.MomentVisible.PUBLIC.name()))
            .build();
        return client.listBy(Moment.class, listOptions, PageRequestImpl.of(page, size, SORT))
            .map(result -> new SitemapPage(
                result.getItems().stream()
                    .map(moment -> new SitemapEntry(
                        "/moments/" + moment.getMetadata().getName(),
                        lastModified(moment)))
                    .toList(),
                result.hasNext()));
    }

    private static Instant lastModified(Moment moment) {
        var spec = moment.getSpec();
        if (spec != null && spec.getReleaseTime() != null) {
            return spec.getReleaseTime();
        }
        return moment.getMetadata().getCreationTimestamp();
    }
}
