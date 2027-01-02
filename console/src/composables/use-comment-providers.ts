import DefaultMomentCommentEditor from "@/components/DefaultMomentCommentEditor.vue";
import { consoleApiClient, type UiPluginProvider } from "@halo-dev/api-client";
import { stores, type PluginModule } from "@halo-dev/ui-shared";
import { useQuery } from "@tanstack/vue-query";
import { computed, defineAsyncComponent, markRaw, type Component, type Raw } from "vue";

const SELF_PLUGIN_NAME = "PluginMoments";

export interface ResolvedCommentContentProvider {
  component: Raw<Component>;
  isCustom: boolean;
}

export interface ResolvedCommentEditorProvider {
  component: Raw<Component>;
  supportsEditing: boolean;
  isCustom: boolean;
}

export interface ResolvedCommentProviders {
  content: ResolvedCommentContentProvider;
  editor: ResolvedCommentEditorProvider;
}

export const defaultCommentContentProvider: ResolvedCommentContentProvider = {
  component: markRaw(
    defineAsyncComponent(() => import("@/components/DefaultMomentCommentContent.vue"))
  ),
  isCustom: false,
};

export const defaultCommentEditorProvider: ResolvedCommentEditorProvider = {
  component: markRaw(DefaultMomentCommentEditor),
  supportsEditing: true,
  isCustom: false,
};

export const defaultCommentProviders: ResolvedCommentProviders = {
  content: defaultCommentContentProvider,
  editor: defaultCommentEditorProvider,
};

function isProviderSelectable(provider: UiPluginProvider): boolean {
  if (provider.kind === "invalid" || provider.name === SELF_PLUGIN_NAME) {
    return false;
  }

  try {
    const uiPlugins = stores.uiPlugins();
    if (uiPlugins.registrations.length > 0 && !uiPlugins.isRegistered(provider.name)) {
      return false;
    }
  } catch {
    // Pinia store may be unavailable in isolated unit tests.
  }

  return true;
}

async function loadPluginModule(provider: UiPluginProvider): Promise<PluginModule | null> {
  if (provider.kind === "legacy") {
    if (typeof window === "undefined") {
      return null;
    }
    const legacyModule = window[provider.name as keyof Window];
    if (legacyModule && typeof legacyModule === "object") {
      return legacyModule as PluginModule;
    }
    return null;
  }

  if (provider.kind === "esm" && provider.entry) {
    try {
      const imported = (await import(/* @vite-ignore */ provider.entry)) as {
        default?: PluginModule;
      };
      if (imported?.default && typeof imported.default === "object") {
        return imported.default;
      }
    } catch (error) {
      console.error(`Failed to load UI plugin module "${provider.name}"`, error);
    }
  }

  return null;
}

async function applyPluginModuleProviders(
  resolved: ResolvedCommentProviders,
  pluginModule: PluginModule
): Promise<boolean> {
  if (!resolved.content.isCustom) {
    const contentFactory = pluginModule?.extensionPoints?.["comment:list-item:content:replace"];
    if (typeof contentFactory === "function") {
      try {
        const item = await contentFactory();
        if (item?.component) {
          resolved.content = {
            component: markRaw(item.component),
            isCustom: true,
          };
        }
      } catch (error) {
        console.error("Failed to resolve comment:list-item:content:replace provider", error);
      }
    }
  }

  if (!resolved.editor.isCustom) {
    const editorFactory = pluginModule?.extensionPoints?.["comment:editor:replace"];
    if (typeof editorFactory === "function") {
      try {
        const item = await editorFactory();
        if (item?.component) {
          resolved.editor = {
            component: markRaw(item.component),
            supportsEditing: Boolean(item.supportsEditing),
            isCustom: true,
          };
        }
      } catch (error) {
        console.error("Failed to resolve comment:editor:replace provider", error);
      }
    }
  }

  return resolved.content.isCustom && resolved.editor.isCustom;
}

/**
 * Resolve comment content and editor extension-point providers from an ordered
 * list of loaded `PluginModule` objects.
 *
 * Follows Halo Console's resolution contract: the first valid provider wins for
 * each extension point, and failures in individual plugins fall through cleanly
 * to subsequent providers or the built-in defaults.
 *
 * @param pluginModules - Ordered list of enabled plugin modules.
 * @returns Resolved content and editor providers with `markRaw` components.
 *
 * @example
 * const providers = await resolveCommentProvidersFromModules(modules);
 */
export async function resolveCommentProvidersFromModules(
  pluginModules: readonly PluginModule[]
): Promise<ResolvedCommentProviders> {
  const resolved: ResolvedCommentProviders = {
    content: defaultCommentContentProvider,
    editor: defaultCommentEditorProvider,
  };

  for (const pluginModule of pluginModules) {
    const done = await applyPluginModuleProviders(resolved, pluginModule);
    if (done) {
      break;
    }
  }

  return resolved;
}

/**
 * Select the active editor provider for either creating or editing a comment.
 *
 * Matches Halo Console's `CommentEditor.vue` contract: when `initialContent` is
 * supplied (editing an existing comment or reply), a custom provider is only
 * used if it explicitly declares `supportsEditing: true`; otherwise falls back
 * to the default source editor.
 *
 * @param provider - Resolved editor provider from plugin extension points.
 * @param initialContent - Initial content string when editing; `undefined` when creating.
 * @returns Effective editor provider to render.
 *
 * @example
 * const active = selectCommentEditorProvider(provider, existingRaw);
 */
export function selectCommentEditorProvider(
  provider: ResolvedCommentEditorProvider | undefined,
  initialContent?: string
): ResolvedCommentEditorProvider {
  if (!provider) {
    return defaultCommentEditorProvider;
  }
  if (initialContent !== undefined && !provider.supportsEditing) {
    return defaultCommentEditorProvider;
  }
  return provider;
}

async function fetchResolvedCommentProviders(): Promise<ResolvedCommentProviders> {
  const resolved: ResolvedCommentProviders = {
    content: defaultCommentContentProvider,
    editor: defaultCommentEditorProvider,
  };

  try {
    const { data } = await consoleApiClient.uiPlugin.fetchUiPluginProviders();
    const providers = data?.providers ?? [];

    for (const provider of providers) {
      if (!isProviderSelectable(provider)) {
        continue;
      }
      const pluginModule = await loadPluginModule(provider);
      if (!pluginModule) {
        continue;
      }
      const done = await applyPluginModuleProviders(resolved, pluginModule);
      if (done) {
        break;
      }
    }

    return resolved;
  } catch (error) {
    console.error("Failed to resolve comment UI providers", error);
    return defaultCommentProviders;
  }
}

/**
 * Shared Vue Query composable that resolves Halo's comment rendering and editor
 * extension points once per Console session.
 *
 * Uses `structuralSharing: false` so `markRaw` component references are never
 * cloned or turned reactive by Vue Query.
 *
 * @returns Reactive query state exposing resolved content and editor providers.
 *
 * @example
 * const { contentProvider, editorProvider, isLoading } = useCommentProviders();
 */
export function useCommentProviders() {
  const query = useQuery<ResolvedCommentProviders>({
    structuralSharing: false,
    queryKey: ["plugin:moments:comment:providers"],
    queryFn: fetchResolvedCommentProviders,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const contentProvider = computed(() => query.data.value?.content);
  const editorProvider = computed(() => query.data.value?.editor);

  return {
    data: query.data,
    isLoading: query.isLoading,
    contentProvider,
    editorProvider,
  };
}
