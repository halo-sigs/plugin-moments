import presetHaloDesignTokens from "@halo-dev/design-tokens/unocss";
import { defineConfig, presetWind4, transformerCompileClass } from "unocss";

const haloTheme = presetHaloDesignTokens({ preset: "wind4" });

export default defineConfig({
  presets: [
    presetWind4({
      dark: { dark: '[data-theme="dark"]' },
      preflights: {
        reset: false,
        theme: false,
        property: { selector: ":where([data-theme])" },
      },
      variablePrefix: "PluginMoments-",
    }),
    haloTheme,
  ],
  transformers: [transformerCompileClass()],
  outputToCssLayers: {
    cssLayerName: (layer) =>
      layer === "default" ? "halo-plugins.PluginMoments" : `halo-plugins.PluginMoments.${layer}`,
  },
  blocklist: ["transform", "inline"],
});
