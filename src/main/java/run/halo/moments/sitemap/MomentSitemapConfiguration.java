package run.halo.moments.sitemap;

import org.springframework.boot.autoconfigure.condition.ConditionalOnClass;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import run.halo.app.extension.ReactiveExtensionClient;

@Configuration
@ConditionalOnClass(name = "run.halo.sitemap.SitemapSource")
public class MomentSitemapConfiguration {

    @Bean
    public MomentSitemapSource momentSitemapSource(ReactiveExtensionClient client) {
        return new MomentSitemapSource(client);
    }
}
