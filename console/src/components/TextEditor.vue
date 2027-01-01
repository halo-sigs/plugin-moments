<script lang="ts" setup>
import TextEditorSkeleton, { type TextEditorMinHeight } from "@/components/TextEditorSkeleton.vue";
import type { useTagQueryFetchProps } from "@/composables/use-tag";
import { TagsExtension } from "@/extensions/tags";
import { consoleApiClient, ucApiClient } from "@halo-dev/api-client";
import {
  ExtensionsKit,
  RichTextEditor,
  VueEditor,
  type Extensions,
} from "@halo-dev/richtext-editor";
import { utils, type PluginModule } from "@halo-dev/ui-shared";
import type { UseQueryReturnType } from "@tanstack/vue-query";
import type { AxiosRequestConfig } from "axios";
import { onBeforeUnmount, onMounted, shallowRef, watch } from "vue";

const props = withDefaults(
  defineProps<{
    html?: string;
    raw?: string;
    isEmpty?: boolean;
    showToolbar?: boolean;
    showLoadingSkeleton?: boolean;
    autofocus?: boolean | "start" | "end";
    minHeight?: TextEditorMinHeight;
    placeholder?: string;
    tagQueryFetch: (props: useTagQueryFetchProps) => UseQueryReturnType<unknown, unknown>;
    summaryQueryKey?: string;
  }>(),
  {
    html: "",
    raw: "",
    isEmpty: true,
    showToolbar: false,
    showLoadingSkeleton: true,
    autofocus: false,
    minHeight: "default",
    placeholder: "记录此刻的想法… 输入 # 添加标签",
    summaryQueryKey: undefined,
  }
);

const emit = defineEmits<{
  (event: "update:raw", value: string): void;
  (event: "update:html", value: string): void;
  (event: "update", value: string): void;
  (event: "update:isEmpty", value: boolean | undefined): void;
  (event: "ready", initialHtml: string): void;
}>();

const editor = shallowRef<VueEditor>();

const supportedPluginNames = ["editor-hyperlink-card", "hybrid-edit-block", "shiki"];

const customExtensions = [
  TagsExtension.configure({
    tagQueryFetch: props.tagQueryFetch,
    summaryQueryKey: props.summaryQueryKey,
  }),
];

const isInitialized = shallowRef(false);
let isUnmounted = false;

/**
 * Halo may need to expose all active plugin modules. This is a temporary workaround.
 */
async function fetchPluginModules() {
  try {
    const { data } = await consoleApiClient.uiPlugin.fetchUiPluginProviders();

    const result: PluginModule[] = [];

    for (const element of data.providers) {
      if (!supportedPluginNames.includes(element.name)) {
        continue;
      }

      if (element.kind === "legacy") {
        const pluginModule = window[element.name as keyof Window];
        if (pluginModule) {
          result.push(pluginModule as PluginModule);
        }
      }
      if (element.kind === "esm" && element.entry) {
        try {
          const { default: pluginModule } = await import(element.entry);
          result.push(pluginModule as PluginModule);
        } catch (error) {
          console.error(`Failed to load plugin module from ${element.entry}`, error);
        }
      }
    }
    return result;
  } catch (error) {
    console.error("Failed to fetch plugin modules", error);
    return [];
  }
}

onMounted(async () => {
  const pluginModules = await fetchPluginModules();

  const extensionsFromPlugins: Extensions = [];

  for (const pluginModule of pluginModules) {
    const callbackFunction = pluginModule?.extensionPoints?.["default:editor:extension:create"];

    if (typeof callbackFunction !== "function") {
      continue;
    }

    const extensions = await callbackFunction();

    extensionsFromPlugins.push(...extensions);
  }

  if (isUnmounted) {
    return;
  }

  editor.value = new VueEditor({
    content: props.raw,
    extensions: [
      ExtensionsKit.configure({
        placeholder: {
          placeholder: props.placeholder,
        },
        image: {
          uploadImage: handleUpload,
        },
        video: {
          uploadVideo: handleUpload,
        },
        audio: {
          uploadAudio: handleUpload,
        },
        gallery: {
          uploadImage: handleUpload,
        },
        customExtensions: [...customExtensions, ...extensionsFromPlugins],
      }),
    ],
    autofocus: props.autofocus,
    onUpdate: () => {
      const nextHtml = editor.value?.getHTML() || "";
      emit("update:raw", nextHtml);
      emit("update:html", nextHtml);
      emit("update:isEmpty", editor.value?.isEmpty);
      emit("update", nextHtml);
    },
    onCreate: () => {
      isInitialized.value = true;
      emit("update:isEmpty", editor.value?.isEmpty);
      emit("ready", editor.value?.getHTML() || "");
    },
  });
});

onBeforeUnmount(() => {
  isUnmounted = true;
  editor.value?.destroy();
});

async function handleUpload(file: File, options?: AxiosRequestConfig) {
  if (utils.permission.has(["system:attachments:manage"])) {
    const { data } = await consoleApiClient.storage.attachment.uploadAttachmentForConsole(
      {
        file,
      },
      options
    );
    return data;
  }
  if (utils.permission.has(["uc:attachments:manage"])) {
    const { data } = await ucApiClient.storage.attachment.uploadAttachmentForUc(
      {
        file,
      },
      options
    );
    return data;
  }
  throw new Error("Permission denied");
}

watch(
  () => props.raw,
  () => {
    if (!editor.value) {
      return;
    }
    const nextRaw = props.raw ?? "";
    if (nextRaw !== editor.value.getHTML()) {
      editor.value.commands.setContent(nextRaw);
      emit("update:isEmpty", editor.value.isEmpty);
    }
  }
);

function focus() {
  editor.value?.commands.focus("end");
}

function triggerTagSuggestion() {
  if (!editor.value) {
    return;
  }
  const { from } = editor.value.state.selection;
  const prevChar = from > 1 ? editor.value.state.doc.textBetween(from - 1, from) : "";
  const prefix = prevChar && !/\s/.test(prevChar) ? " #" : "#";
  editor.value.chain().focus().insertContent(prefix).run();
}

function getHTML() {
  return editor.value?.getHTML() || "";
}

defineExpose({
  focus,
  triggerTagSuggestion,
  getHTML,
});
</script>

<template>
  <div
    v-if="isInitialized || showLoadingSkeleton"
    class=":uno: halo-moment-editor relative"
    :class="[
      showToolbar ? ':uno: halo-moment-editor--toolbar-visible' : '',
      minHeight === 'compact' ? ':uno: halo-moment-editor--compact' : '',
    ]"
  >
    <TextEditorSkeleton v-if="!isInitialized" :min-height="minHeight" :show-toolbar="showToolbar" />
    <RichTextEditor v-else-if="editor" :editor="editor" locale="zh-CN" />
  </div>
</template>

<style lang="scss">
@layer halo-plugins.PluginMoments {
  .halo-moment-editor {
    .ProseMirror {
      padding: 0.75rem 0.875rem !important;
      min-height: 6.5rem;
    }

    @media (min-width: 640px) {
      .ProseMirror {
        padding: 0.875rem 1.25rem 0.875rem 4rem !important;
      }
    }

    &.halo-moment-editor--compact .ProseMirror {
      min-height: 5.25rem;
    }

    &.halo-moment-editor--fill {
      display: flex;
      flex: 1 1 0%;
      flex-direction: column;
      min-height: 0;

      .halo-moment-editor-skeleton {
        flex: 1 1 0%;
      }

      .halo-rich-text-editor,
      .editor-entry,
      .editor-main {
        display: flex;
        flex: 1 1 0%;
        flex-direction: column;
        min-height: 0;
      }

      .editor-header {
        flex: none;
      }

      .editor-main-content {
        display: flex;
        flex: 1 1 0%;
        flex-direction: column;
        min-height: 0;
        overflow: auto;
      }

      .editor-main-content > .ProseMirror {
        flex: 1 1 0%;
        width: 100%;
        max-width: none !important;
        margin: 0 !important;
        overflow: auto;
      }
    }
  }
}
</style>
