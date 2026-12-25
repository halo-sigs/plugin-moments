package run.halo.moments;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;
import org.yaml.snakeyaml.Yaml;

class MomentLocalizationManifestTest {

    private final Yaml yaml = new Yaml();

    @Test
    @SuppressWarnings("unchecked")
    void declaresValidMomentLocalizationManifest() throws IOException {
        var resource = new ClassPathResource("extensions/localization-manifest.yaml");
        assertThat(resource.exists()).isTrue();

        Map<String, Object> configMap;
        try (var stream = resource.getInputStream()) {
            configMap = yaml.load(stream);
        }

        assertThat(configMap.get("apiVersion")).isEqualTo("v1alpha1");
        assertThat(configMap.get("kind")).isEqualTo("ConfigMap");

        var metadata = (Map<String, Object>) configMap.get("metadata");
        assertThat(metadata.get("name")).isEqualTo("plugin-moments-localization-manifest");
        var labels = (Map<String, Object>) metadata.get("labels");
        assertThat(labels)
            .containsEntry("multilingual.halo.run/resource-manifest", "true")
            .containsEntry("plugin.halo.run/plugin-name", "PluginMoments");

        var data = (Map<String, Object>) configMap.get("data");
        assertThat(data).containsKey("moment.yaml");

        Map<String, Object> manifest = yaml.load(data.get("moment.yaml").toString());
        assertThat(manifest.get("apiVersion")).isEqualTo("moment.halo.run/v1alpha1");
        assertThat(manifest.get("kind")).isEqualTo("Moment");
        assertThat(manifest.get("displayName")).isEqualTo("瞬间");
        assertThat(manifest.get("category")).isEqualTo("PLUGIN");
        assertThat(manifest.get("titleField")).isEqualTo("excerpt");
        assertThat(manifest.get("permalinkPointer")).isEqualTo("/status/permalink");
        assertThat(manifest.get("updatedAtPointer")).isEqualTo("/spec/releaseTime");
        assertThat((List<String>) manifest.get("linkPointers"))
            .containsExactly("/status/permalink");

        var fields = (List<Map<String, Object>>) manifest.get("fields");
        assertThat(fields)
            .extracting(field -> field.get("key"))
            .containsExactly("excerpt", "content.html", "content.raw", "emotion", "followUps");

        var documents = (List<Map<String, Object>>) manifest.get("documents");
        assertThat(documents).hasSize(1);
        assertThat(documents.getFirst())
            .containsEntry("htmlField", "content.html")
            .containsEntry("rawField", "content.raw")
            .containsEntry("rawType", "HTML");

        var visibility = (Map<String, Object>) manifest.get("visibility");
        var publicRule = (Map<String, Object>) visibility.get("publicRule");
        var equalsRule = (Map<String, Object>) publicRule.get("equals");
        assertThat(equalsRule)
            .containsEntry("/spec/approved", "true")
            .containsEntry("/spec/visible", "PUBLIC");
    }
}
