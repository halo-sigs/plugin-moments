import type { Moment, MomentEmotion, MomentMedia } from "@/api/generated";
import { stores } from "@halo-dev/ui-shared";
import { computed, onBeforeUnmount, onMounted, shallowRef, watch, type Ref } from "vue";

interface MomentDraft {
  raw: string;
  medium: MomentMedia[];
  emotion?: MomentEmotion;
  visible: "PUBLIC" | "PRIVATE";
  releaseTime: string | null;
}

interface Options {
  surface: "console" | "uc";
  enabled: () => boolean;
  form: Ref<Moment>;
  releaseTime: Ref<Date | null>;
  isEditorEmpty: Ref<boolean>;
  resetMedia: (medium: MomentMedia[]) => void;
  resetForm: () => void;
}

function parseDraft(value: string | null): MomentDraft | undefined {
  if (!value) return;
  try {
    const draft: Partial<MomentDraft> | null = JSON.parse(value);
    if (
      !draft ||
      typeof draft.raw !== "string" ||
      !Array.isArray(draft.medium) ||
      !draft.medium.every(
        (item) => item && typeof item === "object" && typeof item.url === "string"
      ) ||
      (draft.visible !== "PUBLIC" && draft.visible !== "PRIVATE") ||
      (draft.releaseTime !== null &&
        (typeof draft.releaseTime !== "string" || !Number.isFinite(Date.parse(draft.releaseTime))))
    ) {
      return;
    }
    if (
      draft.emotion !== undefined &&
      (!draft.emotion ||
        typeof draft.emotion !== "object" ||
        [draft.emotion.mood, draft.emotion.location, draft.emotion.weather].some(
          (field) => field !== undefined && typeof field !== "string"
        ))
    ) {
      return;
    }
    return {
      raw: draft.raw,
      medium: draft.medium,
      emotion: draft.emotion,
      visible: draft.visible,
      releaseTime: draft.releaseTime,
    };
  } catch {
    return;
  }
}

export function useMomentDraft(options: Options) {
  const user = stores.currentUser();
  const storageKey = computed(() => {
    const name = user.currentUser?.user.metadata.name;
    if (options.enabled() && name && !user.isAnonymous) {
      return `halo:plugin-moments:draft:v1:${options.surface}:${encodeURIComponent(name)}`;
    }
    return undefined;
  });
  const draftToRestore = shallowRef<MomentDraft>();
  const lastStoredByKey = new Map<string, string | null>();
  let timer: number | undefined;
  let initializedStorageKey = false;

  const serializedDraft = computed(() => {
    const { content, visible, emotion } = options.form.value.spec;
    const medium = content.medium ?? [];
    const releaseTime = options.releaseTime.value?.toISOString() ?? null;
    if (
      options.isEditorEmpty.value &&
      !medium.length &&
      !emotion &&
      visible !== "PRIVATE" &&
      !releaseTime
    ) {
      return null;
    }
    return JSON.stringify({
      raw: options.isEditorEmpty.value ? "" : (content.raw ?? ""),
      medium,
      emotion,
      visible: visible ?? "PUBLIC",
      releaseTime,
    } satisfies MomentDraft);
  });

  function cancelSave() {
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timer = undefined;
    }
  }

  function writeDraft(key: string | undefined, value: string | null) {
    if (!key || value === lastStoredByKey.get(key)) return;
    try {
      if (value === null) {
        window.localStorage.removeItem(key);
      } else {
        window.localStorage.setItem(key, value);
      }
      lastStoredByKey.set(key, value);
      return true;
    } catch {
      // Denied access or a full storage quota must not interrupt editing or publishing.
      return false;
    }
  }

  function saveDraft(key = storageKey.value, value = serializedDraft.value) {
    cancelSave();
    if (key && !draftToRestore.value) writeDraft(key, value);
  }

  function clearDraft(key: string | undefined, expectedValue?: string | null) {
    if (!key) return false;
    const expected = expectedValue ?? lastStoredByKey.get(key) ?? null;
    try {
      if (window.localStorage.getItem(key) !== expected) return false;
    } catch {
      return false;
    }
    if (key === storageKey.value) {
      cancelSave();
      draftToRestore.value = undefined;
    }
    return writeDraft(key, null) ?? false;
  }

  function discardDraft() {
    const key = storageKey.value;
    if (!key || !draftToRestore.value) return;
    refreshRestorePrompt(key);
    if (!draftToRestore.value) return;
    clearDraft(key, lastStoredByKey.get(key) ?? null);
  }

  function takeCurrentDraft() {
    const key = storageKey.value;
    if (!key) return;
    refreshRestorePrompt(key);
    const draft = draftToRestore.value;
    draftToRestore.value = undefined;
    return draft;
  }

  function restoreDraft() {
    const draft = takeCurrentDraft();
    if (!draft) return;
    const { spec } = options.form.value;
    spec.content.raw = draft.raw;
    spec.content.html = draft.raw;
    spec.emotion = draft.emotion;
    spec.visible = draft.visible;
    options.releaseTime.value = draft.releaseTime ? new Date(draft.releaseTime) : null;
    options.resetMedia(draft.medium);
    options.isEditorEmpty.value = !draft.raw;
    draftToRestore.value = undefined;
  }

  watch(
    storageKey,
    (key, previousKey) => {
      cancelSave();
      const keyChanged = initializedStorageKey && key !== previousKey;
      if (previousKey && options.enabled() && keyChanged && !draftToRestore.value) {
        saveDraft(previousKey, serializedDraft.value);
      }
      if (keyChanged && options.enabled()) {
        options.resetForm();
      }
      if (key) {
        try {
          lastStoredByKey.set(key, window.localStorage.getItem(key));
        } catch {
          lastStoredByKey.set(key, null);
        }
        draftToRestore.value = parseDraft(lastStoredByKey.get(key) ?? null);
      } else {
        draftToRestore.value = undefined;
      }
      initializedStorageKey = true;
    },
    { immediate: true, flush: "sync" }
  );
  function runSave(key: string | undefined, value: string | null) {
    timer = undefined;
    if (key && key === storageKey.value && !draftToRestore.value) writeDraft(key, value);
  }

  function scheduleSave() {
    cancelSave();
    const key = storageKey.value;
    const value = serializedDraft.value;
    timer = window.setTimeout(() => runSave(key, value), 800);
  }

  function refreshRestorePrompt(key: string) {
    try {
      const latest = window.localStorage.getItem(key);
      if (latest !== lastStoredByKey.get(key)) {
        lastStoredByKey.set(key, latest);
        draftToRestore.value = parseDraft(latest);
      }
    } catch {
      // Keep the current form usable when storage access is denied.
    }
  }

  watch(serializedDraft, () => {
    if (storageKey.value && !draftToRestore.value) scheduleSave();
  });
  const handlePageHide = () => saveDraft();
  onMounted(() => window.addEventListener("pagehide", handlePageHide));
  onBeforeUnmount(() => {
    saveDraft();
    window.removeEventListener("pagehide", handlePageHide);
  });

  return {
    draftToRestore,
    draftStorageKey: storageKey,
    serializedDraft,
    restoreDraft,
    discardDraft,
    clearDraft,
    flushDraft: saveDraft,
  };
}
