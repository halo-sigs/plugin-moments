import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { computed, readonly, ref } from "vue";

const utilsSource = readFileSync(new URL("../src/utils/moment-media.ts", import.meta.url), "utf8");
const composableSource = readFileSync(
  new URL("../src/composables/use-moment-media.ts", import.meta.url),
  "utf8"
);

function loadMediaUtils() {
  const js = ts.transpile(utilsSource, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  const exports = {};
  new Function("exports", js)(exports);
  return exports;
}

function loadUseMomentMedia(overrides = {}) {
  const mediaUtils = loadMediaUtils();
  const js = ts.transpile(composableSource, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  const exports = {};
  const unmountCallbacks = [];
  const mockedRequire = (specifier) => {
    if (specifier === "@/utils/moment-media") {
      return mediaUtils;
    }
    if (specifier === "axios") {
      return {
        default: {
          isCancel: (error) => Boolean(error?.__cancelled),
        },
      };
    }
    if (specifier === "vue") {
      return {
        computed,
        readonly,
        ref,
        onBeforeUnmount: (callback) => {
          unmountCallbacks.push(callback);
        },
      };
    }
    throw new Error(`Unexpected import: ${specifier}`);
  };

  const revokedUrls = [];
  let urlSeq = 0;
  const mockUrl = {
    createObjectURL: (file) => `blob:mock/${++urlSeq}/${file.name}`,
    revokeObjectURL: (url) => {
      revokedUrls.push(url);
    },
  };

  new Function("exports", "require", "URL", js)(
    exports,
    mockedRequire,
    overrides.URL ?? mockUrl
  );

  return {
    useMomentMedia: exports.useMomentMedia,
    revokedUrls,
    unmount: () => {
      for (const callback of unmountCallbacks) {
        callback();
      }
    },
  };
}

function createFakeFile(name, type = "", size = 100, lastModified = 1) {
  return { name, type, size, lastModified };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("resolveMomentMediaType maps image, video, audio MIME types and falls back to extension", () => {
  const { resolveMomentMediaType } = loadMediaUtils();

  assert.deepEqual(resolveMomentMediaType("image/png; charset=utf-8", "photo.png"), {
    type: "PHOTO",
    originType: "image/png",
  });
  assert.deepEqual(resolveMomentMediaType("video/mp4", "clip.mp4"), {
    type: "VIDEO",
    originType: "video/mp4",
  });
  assert.deepEqual(resolveMomentMediaType("audio/mpeg", "song.mp3"), {
    type: "AUDIO",
    originType: "audio/mpeg",
  });
  assert.deepEqual(resolveMomentMediaType("", "banner.AVIF"), {
    type: "PHOTO",
    originType: "image/avif",
  });
  assert.deepEqual(resolveMomentMediaType("application/octet-stream", "voice.flac"), {
    type: "AUDIO",
    originType: "audio/flac",
  });
  assert.equal(resolveMomentMediaType("application/pdf", "doc.pdf"), null);
  assert.equal(resolveMomentMediaType("", "archive.zip"), null);
});

test("attachmentToMomentMedia and attachmentLikeToMomentMedia validate permalink and media type", () => {
  const { attachmentToMomentMedia, attachmentLikeToMomentMedia } = loadMediaUtils();

  assert.deepEqual(
    attachmentToMomentMedia({
      spec: { displayName: "cat.webp", mediaType: "image/webp" },
      status: { permalink: "/upload/cat.webp" },
    }),
    {
      type: "PHOTO",
      url: "/upload/cat.webp",
      originType: "image/webp",
    }
  );

  assert.deepEqual(
    attachmentToMomentMedia(
      {
        spec: { displayName: "clip" },
        status: { permalink: "/upload/clip.mp4" },
      },
      createFakeFile("clip.mp4", "video/mp4")
    ),
    {
      type: "VIDEO",
      url: "/upload/clip.mp4",
      originType: "video/mp4",
    }
  );

  assert.equal(
    attachmentToMomentMedia({
      spec: { displayName: "no-link.png", mediaType: "image/png" },
      status: {},
    }),
    null
  );

  assert.deepEqual(
    attachmentLikeToMomentMedia({
      url: "/upload/sound.mp3",
      mediaType: "audio/mpeg",
    }),
    {
      type: "AUDIO",
      url: "/upload/sound.mp3",
      originType: "audio/mpeg",
    }
  );
  assert.equal(attachmentLikeToMomentMedia("https://example.com/a.png"), null);
});

test("filterSelectableFiles filters unsupported files and enforces remaining slot limit", () => {
  const { filterSelectableFiles } = loadMediaUtils();
  const files = [
    createFakeFile("1.png", "image/png"),
    createFakeFile("readme.txt", "text/plain"),
    createFakeFile("2.mp4", "video/mp4"),
    createFakeFile("3.mp3", "audio/mpeg"),
  ];

  const result = filterSelectableFiles(files, 7, 9);
  assert.equal(result.unsupportedCount, 1);
  assert.equal(result.overflowCount, 1);
  assert.deepEqual(
    result.accepted.map((item) => [item.file.name, item.type, item.originType]),
    [
      ["1.png", "PHOTO", "image/png"],
      ["2.mp4", "VIDEO", "video/mp4"],
    ]
  );
});

test("reorderList moves items cleanly without mutating the source array", () => {
  const { reorderList } = loadMediaUtils();
  const original = ["a", "b", "c", "d"];

  assert.deepEqual(reorderList(original, 0, 2), ["b", "c", "a", "d"]);
  assert.deepEqual(reorderList(original, 3, 1), ["a", "d", "b", "c"]);
  assert.deepEqual(reorderList(original, 1, 1), ["a", "b", "c", "d"]);
  assert.deepEqual(reorderList(original, -1, 2), ["a", "b", "c", "d"]);
  assert.deepEqual(original, ["a", "b", "c", "d"]);
});

test("extractUploadErrorMessage extracts RFC7807 detail and falls back cleanly", () => {
  const { extractUploadErrorMessage } = loadMediaUtils();

  assert.equal(
    extractUploadErrorMessage({ response: { data: { detail: "文件大小超出限制" } } }),
    "文件大小超出限制"
  );
  assert.equal(
    extractUploadErrorMessage({ response: { data: { title: "Payload Too Large" } } }),
    "Payload Too Large"
  );
  assert.equal(extractUploadErrorMessage(new Error("Network Error")), "Network Error");
  assert.equal(extractUploadErrorMessage(null), "上传失败");
});

test("useMomentMedia defers upload until uploadAll and preserves reordered mixed media order", async () => {
  const { useMomentMedia, revokedUrls, unmount } = loadUseMomentMedia();
  const medium = ref([
    { type: "PHOTO", url: "/existing.png", originType: "image/png" },
  ]);
  const deferredByName = new Map();
  const progressCallbacks = new Map();
  const uploadCalls = [];

  const state = useMomentMedia({
    medium,
    uploadFile: (file, options) => {
      uploadCalls.push(file.name);
      const deferred = createDeferred();
      deferredByName.set(file.name, deferred);
      progressCallbacks.set(file.name, options?.onUploadProgress);
      return deferred.promise;
    },
  });

  state.addFiles([
    createFakeFile("slow.png", "image/png", 101, 1),
    createFakeFile("fast.mp4", "video/mp4", 102, 2),
  ]);

  // Deferred: selecting local files must NOT upload immediately
  assert.deepEqual(uploadCalls, []);
  assert.equal(state.isUploading.value, false);
  assert.equal(state.pendingCount.value, 2);
  assert.equal(state.items.value.length, 3);
  assert.equal(state.items.value[1].status, "idle");
  assert.equal(state.items.value[2].status, "idle");

  // Add library attachment
  state.addAttachments([
    {
      spec: { displayName: "lib.jpg", mediaType: "image/jpeg" },
      status: { permalink: "/lib.jpg" },
    },
  ]);

  // Reorder by IDs: move fast.mp4 (index 2) to index 0, and lib.jpg (index 3) to index 1
  const [existingItem, slowItem, fastItem, libItem] = state.items.value;
  state.reorderByIds([fastItem.id, libItem.id, existingItem.id, slowItem.id]);
  // Expected order now: [fast.mp4 (idle), lib.jpg (ready), existing.png (ready), slow.png (idle)]
  assert.deepEqual(
    medium.value.map((m) => m.url),
    ["/lib.jpg", "/existing.png"]
  );

  // Trigger upload on publish
  const uploadPromise = state.uploadAll();
  assert.equal(state.isUploading.value, true);
  assert.deepEqual(uploadCalls, ["fast.mp4", "slow.png"]);

  progressCallbacks.get("slow.png")?.({ loaded: 60, total: 100 });
  assert.equal(state.items.value[3].progress, 60);

  // Resolve out of order: slow.png finishes before fast.mp4
  deferredByName.get("slow.png").resolve({
    spec: { displayName: "slow.png", mediaType: "image/png" },
    status: { permalink: "/slow.png" },
  });
  deferredByName.get("fast.mp4").resolve({
    spec: { displayName: "fast.mp4", mediaType: "video/mp4" },
    status: { permalink: "/fast.mp4" },
  });

  const ok = await uploadPromise;
  assert.equal(ok, true);
  assert.equal(state.isUploading.value, false);
  assert.equal(state.pendingCount.value, 0);
  assert.deepEqual(
    medium.value.map((m) => m.url),
    ["/fast.mp4", "/lib.jpg", "/existing.png", "/slow.png"]
  );

  unmount();
  assert.equal(revokedUrls.length, 2);
});

test("useMomentMedia removes idle files without uploading, retries failed uploads on uploadAll/retryItem", async () => {
  const { useMomentMedia, revokedUrls } = loadUseMomentMedia();
  const medium = ref([]);
  const errors = [];
  const warnings = [];
  const uploadedFiles = [];
  let attempt = 0;

  const state = useMomentMedia({
    medium,
    onError: (msg) => errors.push(msg),
    onWarning: (msg) => warnings.push(msg),
    uploadFile: (file) => {
      uploadedFiles.push(file.name);
      attempt++;
      if (attempt === 1) {
        return Promise.reject({ response: { data: { detail: "存储策略异常" } } });
      }
      return Promise.resolve({
        spec: { displayName: file.name, mediaType: "image/png" },
        status: { permalink: `/${file.name}` },
      });
    },
  });

  // Add two files, remove one before publish -> removed file is never uploaded
  state.addFiles([
    createFakeFile("discard.png", "image/png", 10, 1),
    createFakeFile("flaky.png", "image/png", 20, 2),
  ]);
  state.removeItem(state.items.value[0].id);
  assert.equal(revokedUrls.length, 1);

  // First publish upload fails
  const firstResult = await state.uploadAll();
  assert.equal(firstResult, false);
  assert.deepEqual(uploadedFiles, ["flaky.png"]);
  assert.equal(state.hasUploadErrors.value, true);
  assert.equal(state.items.value[0].status, "error");
  assert.equal(state.items.value[0].errorMessage, "存储策略异常");
  assert.ok(errors.length >= 1);

  // Second publish retries failed item automatically and succeeds
  const secondResult = await state.uploadAll();
  assert.equal(secondResult, true);
  assert.equal(state.hasUploadErrors.value, false);
  assert.equal(state.items.value[0].status, "ready");
  assert.deepEqual(
    medium.value.map((m) => m.url),
    ["/flaky.png"]
  );

  // Duplicate library item is ignored with warning
  state.addAttachments([
    {
      spec: { displayName: "flaky.png", mediaType: "image/png" },
      status: { permalink: "/flaky.png" },
    },
  ]);
  assert.equal(warnings.length, 1);

  // Reset revokes remaining preview URLs and clears medium
  state.reset([]);
  assert.equal(state.items.value.length, 0);
  assert.deepEqual(medium.value, []);
  assert.equal(revokedUrls.length, 2);
});

test("useMomentMedia aborts publish when an in-flight upload is cancelled via removeItem", async () => {
  const { useMomentMedia, revokedUrls } = loadUseMomentMedia();
  const medium = ref([]);
  const errors = [];
  const signals = [];
  const deferred = createDeferred();

  const state = useMomentMedia({
    medium,
    onError: (msg) => errors.push(msg),
    uploadFile: (_file, options) => {
      signals.push(options?.signal);
      options?.signal?.addEventListener("abort", () => {
        deferred.reject({ __cancelled: true });
      });
      return deferred.promise;
    },
  });

  state.addFiles([createFakeFile("only-file.png", "image/png", 50, 1)]);
  const id = state.items.value[0].id;

  const uploadPromise = state.uploadAll();
  assert.equal(state.isUploading.value, true);
  assert.equal(signals[0].aborted, false);

  // User clicks "取消上传" while publish upload is running
  state.removeItem(id);
  assert.equal(signals[0].aborted, true);
  assert.equal(revokedUrls.length, 1);

  const ok = await uploadPromise;
  assert.equal(ok, false);
  assert.equal(state.items.value.length, 0);
  assert.deepEqual(medium.value, []);
  assert.deepEqual(errors, []);
});

test("UC MomentEdit only allows attachment library selection when UC or Console attachment management is granted", () => {
  const ucSource = readFileSync(new URL("../src/uc/MomentEdit.vue", import.meta.url), "utf8");
  const script = ucSource.match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
  const ast = ts.createSourceFile("uc/MomentEdit.vue", script, ts.ScriptTarget.Latest, true);
  const decls = ast.statements
    .filter((node) => {
      const text = node.getText(ast);
      return (
        text.startsWith("const canUploadMedia =") ||
        text.startsWith("const canSelectAttachment =")
      );
    })
    .map((node) => node.getText(ast))
    .join("\n");
  const js = ts.transpile(decls, { target: ts.ScriptTarget.ES2022 });

  const evaluate = (granted) => {
    const utils = {
      permission: {
        has: (required, any = true) =>
          any
            ? required.some((perm) => granted.includes(perm))
            : required.every((perm) => granted.includes(perm)),
      },
    };
    return new Function("computed", "utils", `${js}; return { canUploadMedia, canSelectAttachment };`)(
      computed,
      utils
    );
  };

  // system:attachments:view alone triggers 403 in Halo UC AttachmentSelectorModal
  const viewerOnly = evaluate(["uc:plugin:moments:publish", "system:attachments:view"]);
  assert.equal(viewerOnly.canUploadMedia.value, false);
  assert.equal(viewerOnly.canSelectAttachment.value, false);

  // UC attachment manager can both upload and select from library
  const ucManager = evaluate(["uc:plugin:moments:publish", "uc:attachments:manage"]);
  assert.equal(ucManager.canUploadMedia.value, true);
  assert.equal(ucManager.canSelectAttachment.value, true);

  // Console attachment manager can select via Console modal fallback in UC
  const consoleManager = evaluate(["uc:plugin:moments:publish", "system:attachments:manage"]);
  assert.equal(consoleManager.canUploadMedia.value, false);
  assert.equal(consoleManager.canSelectAttachment.value, true);
});
