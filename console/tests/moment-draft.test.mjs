import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import * as vue from "vue";
import { createRenderer, defineComponent, nextTick, reactive, ref, shallowRef } from "vue";

const fs = await import("node:fs/promises");
const source = await fs.readFile(
  new URL("../src/composables/use-moment-draft.ts", import.meta.url),
  "utf8"
);
const js = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS });
const entries = new Map();
const userStore = reactive({
  currentUser: { user: { metadata: { name: "alice" } } },
  isAnonymous: false,
});
const browser = {
  localStorage: {
    getItem(key) {
      return entries.has(key) ? entries.get(key) : null;
    },
    setItem(key, value) {
      entries.set(key, value);
    },
    removeItem(key) {
      entries.delete(key);
    },
  },
  callbacks: [],
  setTimeout(callback) {
    this.callbacks.push(callback);
    return 1;
  },
  clearTimeout() {
    this.callbacks.length = 0;
  },
  addEventListener() {},
  removeEventListener() {},
};
const moduleExports = {};
new Function("exports", "require", "window", js)(
  moduleExports,
  (name) => {
    if (name === "vue") return vue;
    if (name === "@halo-dev/ui-shared") return { stores: { currentUser: () => userStore } };
    throw new Error("Unexpected import " + name);
  },
  browser
);

const defaultMoment = () => ({
  metadata: { name: "", generateName: "moment-" },
  spec: { content: { raw: "", html: "", medium: [] }, visible: "PUBLIC", tags: [], approved: true },
});

function setupDraft(surface = "console", moment = defaultMoment()) {
  const form = ref(moment);
  const releaseTime = ref(null);
  const isEditorEmpty = ref(true);
  const resetCount = ref(0);
  const media = shallowRef([]);
  let api;
  const component = defineComponent({
    setup() {
      api = moduleExports.useMomentDraft({
        surface,
        enabled: () => !moment.metadata.creationTimestamp,
        form,
        releaseTime,
        isEditorEmpty,
        resetMedia: (value) => {
          media.value = value;
          form.value.spec.content.medium = value;
        },
        resetForm: () => {
          resetCount.value++;
          form.value = defaultMoment();
        },
      });
      return () => null;
    },
  });
  const renderer = createRenderer({
    createElement: () => ({}),
    createText: () => ({}),
    createComment: () => ({}),
    setText() {},
    setElementText() {},
    parentNode() {
      return null;
    },
    nextSibling() {
      return null;
    },
    insert() {},
    remove() {},
    patchProp() {},
  });
  const app = renderer.createApp(component);
  app.mount({});
  return {
    api,
    form,
    isEditorEmpty,
    resetCount,
    stop() {
      app.unmount();
    },
  };
}

function typeDraft(target, raw) {
  const value = raw ?? "<p>恢复草稿</p>";
  target.form.value.spec.content.raw = value;
  target.form.value.spec.content.html = value;
  target.isEditorEmpty.value = false;
}

test("draft is debounced, restored on explicit choice, and discarded", async () => {
  entries.clear();
  const first = setupDraft();
  typeDraft(first);
  await nextTick();
  assert.equal(first.api.draftToRestore.value, undefined);
  assert.equal(typeof browser.callbacks[0], "function");
  browser.callbacks.shift()();
  await nextTick();
  assert.equal(entries.size, 1);
  first.stop();

  const second = setupDraft();
  assert.equal(second.api.draftToRestore.value.raw, "<p>恢复草稿</p>");
  assert.equal(second.form.value.spec.content.raw, "");
  second.api.restoreDraft();
  assert.equal(second.form.value.spec.content.raw, "<p>恢复草稿</p>");
  assert.equal(second.api.draftToRestore.value, undefined);
  second.stop();

  const third = setupDraft();
  assert.ok(third.api.draftToRestore.value);
  third.api.discardDraft();
  assert.equal(third.api.draftToRestore.value, undefined);
  assert.equal(entries.size, 0);
  third.stop();
});

test("an edit draft is never read or overwritten", () => {
  entries.clear();
  const key = "halo:plugin-moments:draft:v1:console:alice";
  entries.set(
    key,
    JSON.stringify({ raw: "previous", medium: [], visible: "PUBLIC", releaseTime: null })
  );
  const existing = defaultMoment();
  existing.metadata.name = "moment-existing";
  existing.metadata.creationTimestamp = "2026-12-20T00:00:00Z";
  const edit = setupDraft("console", existing);
  assert.equal(edit.api.draftToRestore.value, undefined);
  assert.equal(edit.api.draftStorageKey.value, undefined);
  edit.stop();
  assert.equal(entries.has(key), true);
});

test("Console and User Center drafts are isolated by account and surface", async () => {
  entries.clear();
  const consoleDraft = setupDraft("console");
  typeDraft(consoleDraft, "<p>控制台</p>");
  await nextTick();
  browser.callbacks.shift()();
  consoleDraft.stop();
  const ucDraft = setupDraft("uc");
  typeDraft(ucDraft, "<p>用户中心</p>");
  await nextTick();
  browser.callbacks.shift()();
  ucDraft.stop();
  const newUc = setupDraft("uc");
  assert.equal(newUc.api.draftToRestore.value.raw, "<p>用户中心</p>");
  newUc.stop();
  const newConsole = setupDraft("console");
  assert.equal(newConsole.api.draftToRestore.value.raw, "<p>控制台</p>");
  newConsole.stop();
});

test("account switches never clear another account draft after a successful publish", async () => {
  entries.clear();
  const bobKey = "halo:plugin-moments:draft:v1:console:bob";
  entries.set(
    bobKey,
    JSON.stringify({ raw: "<p>Bob</p>", medium: [], visible: "PUBLIC", releaseTime: null })
  );
  const app = setupDraft();
  const aliceKey = app.api.draftStorageKey.value;
  userStore.currentUser = { user: { metadata: { name: "bob" } } };
  await nextTick();
  assert.equal(app.resetCount.value, 1);
  assert.equal(app.api.draftToRestore.value.raw, "<p>Bob</p>");
  app.api.clearDraft(aliceKey);
  assert.equal(entries.has(bobKey), true);
  assert.equal(app.api.draftToRestore.value.raw, "<p>Bob</p>");
  app.stop();
  userStore.currentUser = { user: { metadata: { name: "alice" } } };
});

test("switching accounts flushes edits before the debounce expires", async () => {
  entries.clear();
  const app = setupDraft();
  typeDraft(app, "<p>Alice just typed this</p>");
  await nextTick();
  assert.equal(entries.size, 0);
  userStore.currentUser = { user: { metadata: { name: "bob" } } };
  await nextTick();
  assert.equal(
    JSON.parse(entries.get("halo:plugin-moments:draft:v1:console:alice")).raw,
    "<p>Alice just typed this</p>"
  );
  app.stop();
  userStore.currentUser = { user: { metadata: { name: "alice" } } };
});

test("a late publish cannot clear a newer draft or reset edits entered while it is pending", async () => {
  entries.clear();
  const app = setupDraft();
  const submitted = "<p>submitted text</p>";
  typeDraft(app, submitted);
  await nextTick();
  app.api.flushDraft();
  const submittedSnapshot = app.api.serializedDraft.value;
  const key = app.api.draftStorageKey.value;
  typeDraft(app, "<p>newer unsent text</p>");
  await nextTick();
  assert.notEqual(app.api.serializedDraft.value, submittedSnapshot);
  entries.set(
    key,
    JSON.stringify({
      raw: "<p>new tab draft</p>",
      medium: [],
      visible: "PUBLIC",
      releaseTime: null,
    })
  );
  assert.equal(app.api.clearDraft(key, submittedSnapshot), false);
  assert.equal(entries.has(key), true);
  assert.equal(app.form.value.spec.content.raw, "<p>newer unsent text</p>");
  app.stop();
});

test("a restore prompt refreshes when another tab replaces the stored draft", async () => {
  entries.clear();
  const key = "halo:plugin-moments:draft:v1:console:alice";
  entries.set(
    key,
    JSON.stringify({ raw: "<p>first</p>", medium: [], visible: "PUBLIC", releaseTime: null })
  );
  const app = setupDraft();
  entries.set(
    key,
    JSON.stringify({ raw: "<p>latest</p>", medium: [], visible: "PUBLIC", releaseTime: null })
  );
  app.api.restoreDraft();
  assert.equal(app.form.value.spec.content.raw, "<p>latest</p>");
  assert.equal(app.api.draftToRestore.value, undefined);
  app.stop();
});
