import * as vueQuery from "@tanstack/vue-query";
import { chunk } from "es-toolkit";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import sanitizeHtml from "sanitize-html";
import ts from "typescript";
import * as vue from "vue";
import { compileScript, parse } from "vue/compiler-sfc";

const source = readFileSync(new URL("../src/utils/moment-comments.ts", import.meta.url), "utf8");
const commentHtmlSource = readFileSync(
  new URL("../src/utils/comment-html.ts", import.meta.url),
  "utf8"
);
const commentProvidersSource = readFileSync(
  new URL("../src/composables/use-comment-providers.ts", import.meta.url),
  "utf8"
);

function loadCommentUtils() {
  const js = ts.transpile(source, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  const exports = {};
  new Function("exports", js)(exports);
  return exports;
}

function loadCommentHtmlUtils() {
  const js = ts.transpile(commentHtmlSource, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  const exports = {};
  new Function("require", "exports", js)((id) => {
    if (id === "sanitize-html") {
      return { default: sanitizeHtml };
    }
    throw new Error(`Unexpected module: ${id}`);
  }, exports);
  return exports;
}

function loadCommentProvidersModule(overrides = {}) {
  const js = ts.transpile(commentProvidersSource, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  const exports = {};
  const modules = {
    vue,
    "@tanstack/vue-query": vueQuery,
    "@/components/DefaultMomentCommentEditor.vue": { default: { name: "DefaultEditorStub" } },
    "@halo-dev/ui-shared": {
      stores: {
        uiPlugins: () => ({
          registrations: [],
          get: () => undefined,
          isRegistered: () => true,
        }),
      },
    },
    "@halo-dev/api-client": {
      consoleApiClient: {
        uiPlugin: {
          fetchUiPluginProviders: async () => ({ data: { providers: [] } }),
        },
      },
    },
    ...overrides,
  };
  new Function("require", "exports", js)((id) => modules[id], exports);
  return exports;
}

function makeComment({
  name,
  approved = true,
  top = false,
  pendingReplyCount = 0,
  ownerKind = "User",
  ownerName = "alice",
  displayName = "Alice",
}) {
  return {
    owner: {
      displayName,
    },
    comment: {
      metadata: { name },
      spec: {
        approved,
        top,
        owner: {
          kind: ownerKind,
          name: ownerName,
          displayName,
        },
      },
      status: {
        pendingReplyCount,
      },
    },
  };
}

test("resolveCommentAuthorRole distinguishes moment author, guest, and logged-in user", () => {
  const { resolveCommentAuthorRole } = loadCommentUtils();

  assert.equal(resolveCommentAuthorRole({ kind: "User", name: "admin" }, "admin"), "author");
  assert.equal(resolveCommentAuthorRole({ kind: "User", name: "writer" }, "admin"), "user");
  assert.equal(
    resolveCommentAuthorRole({ kind: "Email", name: "guest@example.com" }, "admin"),
    "guest"
  );
  assert.equal(resolveCommentAuthorRole(undefined, "admin"), "guest");
});

test("resolveVisitorDetails extracts safe website links and explicit owner fields", () => {
  const { resolveVisitorDetails } = loadCommentUtils();

  const guest = resolveVisitorDetails(
    {
      kind: "Email",
      name: "visitor@example.com",
      annotations: { website: "https://example.com" },
    },
    "admin",
    "118.122.48.91",
    "Safari 18"
  );
  assert.equal(guest.roleLabel, "访客");
  assert.equal(guest.accountLabel, "邮箱");
  assert.equal(guest.accountValue, "visitor@example.com");
  assert.equal(guest.website, "https://example.com");
  assert.equal(guest.websiteSafe, true);
  assert.equal(guest.ipAddress, "118.122.48.91");

  const unsafeWebsite = resolveVisitorDetails(
    {
      kind: "Email",
      name: "xss@example.com",
      annotations: { website: "javascript:alert(1)" },
    },
    "admin"
  );
  assert.equal(unsafeWebsite.websiteSafe, false);
});

test("sortCommentsForThread places pinned comments first while preserving relative order", () => {
  const { sortCommentsForThread } = loadCommentUtils();

  const items = [
    makeComment({ name: "c1", top: false }),
    makeComment({ name: "c2", top: true }),
    makeComment({ name: "c3", top: false }),
    makeComment({ name: "c4", top: true }),
  ];

  const sorted = sortCommentsForThread(items).map((item) => item.comment.metadata.name);
  assert.deepEqual(sorted, ["c2", "c4", "c1", "c3"]);
});

test("countPendingInComments and filterCommentsForThread account for both comments and child replies", () => {
  const { countPendingInComments, filterCommentsForThread } = loadCommentUtils();

  const items = [
    makeComment({ name: "c1", approved: false, pendingReplyCount: 0 }),
    makeComment({ name: "c2", approved: true, pendingReplyCount: 2 }),
    makeComment({ name: "c3", approved: true, pendingReplyCount: 0 }),
  ];

  assert.deepEqual(countPendingInComments(items), {
    pendingComments: 1,
    pendingReplies: 2,
    totalPending: 3,
  });

  const pendingOnly = filterCommentsForThread(items, "pending").map(
    (item) => item.comment.metadata.name
  );
  assert.deepEqual(pendingOnly, ["c1", "c2"]);
  assert.equal(filterCommentsForThread(items, "all").length, 3);
});

test("findQuotedReply resolves matching reply by metadata.name", () => {
  const { findQuotedReply } = loadCommentUtils();

  const replies = [
    { reply: { metadata: { name: "r1" }, spec: {} } },
    { reply: { metadata: { name: "r2" }, spec: { quoteReply: "r1" } } },
    { reply: { metadata: { name: "r3" }, spec: { quoteReply: "missing" } } },
  ];

  assert.equal(findQuotedReply(replies[1], replies)?.reply.metadata.name, "r1");
  assert.equal(findQuotedReply(replies[0], replies), undefined);
  assert.equal(findQuotedReply(replies[2], replies), undefined);
});

test("resolveCommentDisplayContent prefers rendered HTML content and falls back to raw", () => {
  const { resolveCommentDisplayContent } = loadCommentUtils();

  assert.equal(
    resolveCommentDisplayContent({ content: "<p><strong>Hi</strong></p>", raw: "Hi" }),
    "<p><strong>Hi</strong></p>"
  );
  assert.equal(resolveCommentDisplayContent({ content: "", raw: "plain fallback" }), "plain fallback");
  assert.equal(resolveCommentDisplayContent({ raw: "raw only" }), "raw only");
  assert.equal(resolveCommentDisplayContent(undefined), "");
});

test("hasMeaningfulCommentContent handles rich HTML, empty tags, images, and plain text", () => {
  const { hasMeaningfulCommentContent } = loadCommentUtils();

  assert.equal(hasMeaningfulCommentContent(""), false);
  assert.equal(hasMeaningfulCommentContent("   \n\t  "), false);
  assert.equal(hasMeaningfulCommentContent("<p></p>"), false);
  assert.equal(hasMeaningfulCommentContent("<p>&nbsp;  </p>"), false);
  assert.equal(hasMeaningfulCommentContent("<p><br /></p>"), false);
  assert.equal(hasMeaningfulCommentContent('<p><img src="   " /></p>'), false);

  assert.equal(hasMeaningfulCommentContent("hello"), true);
  assert.equal(hasMeaningfulCommentContent("<p><strong>hello</strong></p>"), true);
  assert.equal(hasMeaningfulCommentContent('<p><img src="https://example.com/a.png" /></p>'), true);
  assert.equal(hasMeaningfulCommentContent("1 < 2 && 3 > 2"), true);

  // Plain-text fallback editor allows angle-bracket text like <https://halo.run> and <todo>.
  assert.equal(hasMeaningfulCommentContent("<https://halo.run>", { isRichText: false }), true);
  assert.equal(hasMeaningfulCommentContent("<todo>", { isRichText: false }), true);
  assert.equal(hasMeaningfulCommentContent("  \u00a0  ", { isRichText: false }), false);
});

test("hasMeaningfulCommentContent distinguishes rich-text and plain-text when DOMParser is available", () => {
  const { hasMeaningfulCommentContent } = loadCommentUtils();
  const originalDOMParser = globalThis.DOMParser;

  globalThis.DOMParser = class MockDOMParser {
    parseFromString(html) {
      const text = html.replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, "\u00a0");
      const imgMatch = html.match(/<img\b[^>]*\bsrc="([^"]*)"/i);
      return {
        body: {
          textContent: text,
          querySelectorAll: () =>
            imgMatch ? [{ getAttribute: () => imgMatch[1] }] : [],
        },
      };
    }
  };

  try {
    assert.equal(hasMeaningfulCommentContent("<https://halo.run>", { isRichText: true }), false);
    assert.equal(hasMeaningfulCommentContent("<https://halo.run>", { isRichText: false }), true);
    assert.equal(hasMeaningfulCommentContent("<p>&nbsp;</p>", { isRichText: true }), false);
    assert.equal(
      hasMeaningfulCommentContent('<p><img src="https://halo.run/a.png" /></p>', {
        isRichText: true,
      }),
      true
    );
  } finally {
    globalThis.DOMParser = originalDOMParser;
  }
});

test("sanitizeCommentHtml preserves safe markup and strips unsafe scripts and attributes", () => {
  const { sanitizeCommentHtml } = loadCommentHtmlUtils();

  const html = sanitizeCommentHtml(
    '<p>Hello <strong>world</strong> <a href="https://halo.run">Halo</a><img src="https://halo.run/a.png" onerror="alert(1)"><code class="language-ts">const x = 1;</code><script>alert(1)</script><a href="javascript:alert(1)">bad</a></p>'
  );

  assert.match(html, /<strong>world<\/strong>/);
  assert.match(html, /<img src="https:\/\/halo\.run\/a\.png" \/>/);
  assert.match(html, /<code class="language-ts">const x = 1;<\/code>/);
  assert.match(html, /target="_blank"/);
  assert.match(html, /rel="noopener noreferrer nofollow ugc"/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /onerror/i);
  assert.doesNotMatch(html, /javascript:/i);
  assert.equal(sanitizeCommentHtml(""), "");
});

test("resolveCommentProvidersFromModules resolves extension points, handles errors, and respects supportsEditing", async () => {
  const {
    defaultCommentContentProvider,
    defaultCommentEditorProvider,
    resolveCommentProvidersFromModules,
    selectCommentEditorProvider,
  } = loadCommentProvidersModule();

  const customContent = { name: "CustomCommentContent" };
  const customEditor = { name: "CustomCommentEditor" };
  const fallbackContent = { name: "SecondCommentContent" };

  const defaults = await resolveCommentProvidersFromModules([]);
  assert.equal(defaults.content.isCustom, false);
  assert.equal(defaults.content.component, defaultCommentContentProvider.component);
  assert.equal(defaults.editor.isCustom, false);
  assert.equal(defaults.editor.component, defaultCommentEditorProvider.component);

  const originalConsoleError = console.error;
  console.error = () => {};
  let resolved;
  try {
    resolved = await resolveCommentProvidersFromModules([
      {
        extensionPoints: {
          "comment:list-item:content:replace": () => {
            throw new Error("broken provider");
          },
          "comment:editor:replace": () => ({
            component: customEditor,
            supportsEditing: true,
          }),
        },
      },
      {
        extensionPoints: {
          "comment:list-item:content:replace": async () => ({
            component: customContent,
          }),
        },
      },
      {
        extensionPoints: {
          "comment:list-item:content:replace": () => ({
            component: fallbackContent,
          }),
        },
      },
    ]);
  } finally {
    console.error = originalConsoleError;
  }

  assert.equal(resolved.content.isCustom, true);
  assert.equal(resolved.content.component, customContent);
  assert.equal(resolved.editor.isCustom, true);
  assert.equal(resolved.editor.component, customEditor);
  assert.equal(resolved.editor.supportsEditing, true);

  assert.equal(selectCommentEditorProvider(resolved.editor, undefined), resolved.editor);
  assert.equal(selectCommentEditorProvider(resolved.editor, "<p>existing</p>"), resolved.editor);

  const createOnlyEditor = {
    component: customEditor,
    supportsEditing: false,
    isCustom: true,
  };
  assert.equal(selectCommentEditorProvider(createOnlyEditor, undefined), createOnlyEditor);
  assert.equal(
    selectCommentEditorProvider(createOnlyEditor, "<p>existing</p>"),
    defaultCommentEditorProvider
  );
});

test("useCommentProviders skips unregistered plugins and short-circuits once both providers resolve", async (t) => {
  const customContent = { name: "CommentWidgetContent" };
  const customEditor = { name: "CommentWidgetEditor" };
  let untouchedAccessed = false;
  const originalWindow = globalThis.window;

  globalThis.window = {
    PendingPlugin: {
      extensionPoints: {
        "comment:list-item:content:replace": () => ({ component: { name: "ShouldNotLoad" } }),
      },
    },
    PluginCommentWidget: {
      extensionPoints: {
        "comment:list-item:content:replace": () => ({ component: customContent }),
        "comment:editor:replace": () => ({ component: customEditor, supportsEditing: true }),
      },
    },
    get LaterPlugin() {
      untouchedAccessed = true;
      return {};
    },
  };

  const app = vue.createApp({});
  const client = new vueQuery.QueryClient();
  app.use(vueQuery.VueQueryPlugin, { queryClient: client });
  const scope = vue.effectScope();
  t.after(() => {
    scope.stop();
    client.clear();
    globalThis.window = originalWindow;
  });

  const { useCommentProviders } = loadCommentProvidersModule({
    "@halo-dev/ui-shared": {
      stores: {
        uiPlugins: () => ({
          registrations: [
            { name: "PendingPlugin", status: "pending" },
            { name: "PluginCommentWidget", status: "registered" },
            { name: "LaterPlugin", status: "registered" },
          ],
          isRegistered: (name) => name !== "PendingPlugin",
        }),
      },
    },
    "@halo-dev/api-client": {
      consoleApiClient: {
        uiPlugin: {
          fetchUiPluginProviders: async () => ({
            data: {
              providers: [
                { name: "PendingPlugin", kind: "legacy" },
                { name: "PluginCommentWidget", kind: "legacy" },
                { name: "LaterPlugin", kind: "legacy" },
              ],
            },
          }),
        },
      },
    },
  });

  const result = app.runWithContext(() => scope.run(() => useCommentProviders()));
  await setImmediate();
  await setImmediate();

  assert.equal(result.contentProvider.value?.component, customContent);
  assert.equal(result.editorProvider.value?.component, customEditor);
  assert.equal(untouchedAccessed, false);
});

// Run the component setup functions with a shared Vue Query client, as in the Console.
function setupComments(t) {
  const app = vue.createApp({});
  const client = new vueQuery.QueryClient();
  app.use(vueQuery.VueQueryPlugin, { queryClient: client });
  const scope = vue.effectScope();
  t.after(() => {
    scope.stop();
    client.clear();
  });

  const approved = [];
  const replyRequests = [];
  const createdComments = [];
  const createdReplies = [];
  const updatedContents = [];
  const providersMod = loadCommentProvidersModule();
  const mockEditorProvider = vue.computed(() => ({
    component: { name: "MockRichCommentEditor" },
    supportsEditing: true,
    isCustom: true,
  }));
  const modules = {
    vue,
    "@tanstack/vue-query": vueQuery,
    axios: { isAxiosError: () => false },
    "es-toolkit": { chunk },
    "@/utils/moment-comments": loadCommentUtils(),
    "@/composables/use-comment-providers": {
      useCommentProviders: () => ({
        editorProvider: mockEditorProvider,
      }),
      selectCommentEditorProvider: providersMod.selectCommentEditorProvider,
    },
    "@halo-dev/ui-shared": { utils: { permission: { has: () => true } } },
    "@halo-dev/components": { Toast: { success() {}, error() {}, warning() {} } },
    "@halo-dev/api-client": {
      consoleApiClient: {
        content: {
          comment: {
            async listComments({ fieldSelector }) {
              const name = fieldSelector[0].split("/").at(-1) + "-comment";
              const item = makeComment({ name, approved: approved.includes(name) });
              return { data: { items: [item], total: 1 } };
            },
            async createComment({ commentRequest }) {
              createdComments.push(commentRequest);
              return { data: {} };
            },
            async createReply({ name, replyRequest }) {
              createdReplies.push({ name, replyRequest });
              return { data: {} };
            },
            async updateCommentContent(payload) {
              updatedContents.push({ kind: "comment", ...payload });
              return { data: {} };
            },
          },
          reply: {
            async listReplies({ commentName }) {
              replyRequests.push(commentName);
              return { data: { items: [] } };
            },
            async updateReplyContent(payload) {
              updatedContents.push({ kind: "reply", ...payload });
              return { data: {} };
            },
          },
        },
      },
      coreApiClient: {
        content: {
          comment: {
            patchComment: async ({ name }) => approved.push(name),
            getComment: async ({ name }) => ({
              data: {
                metadata: { name, version: 3 },
                spec: { raw: "<p>Original <strong>HTML</strong></p>" },
              },
            }),
          },
        },
      },
    },
  };

  function loadComponent(name) {
    const file = new URL(`../src/components/${name}.vue`, import.meta.url);
    const { descriptor } = parse(readFileSync(file, "utf8"));
    const script = compileScript(descriptor, { id: name });
    const js = ts.transpile(script.content, {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    });
    const exports = {};
    new Function("require", "exports", js)((id) => {
      if (id.endsWith(".vue") || id.startsWith("~icons/")) {
        return {};
      }
      return modules[id];
    }, exports);
    return (props, emit) =>
      app.runWithContext(() =>
        scope.run(() => exports.default.setup(vue.reactive(props), { expose() {}, emit }))
      );
  }

  const pane = loadComponent("MomentInlineComments");
  const thread = loadComponent("MomentCommentThreadItem");
  function open(momentName) {
    return pane({ momentName, subjectRefKey: `moment.halo.run/Moment/${momentName}` });
  }
  function expandThread(momentName, name, emit, activeReplyTarget = null) {
    const item = makeComment({ name, approved: false, pendingReplyCount: 1 });
    item.comment.status.replyCount = 1;
    return thread({ momentName, item, canManage: true, activeReplyTarget }, emit);
  }
  return {
    open,
    expandThread,
    approved,
    replyRequests,
    createdComments,
    createdReplies,
    updatedContents,
  };
}

test("open comment panes keep their own rows and only approve the selected moment", async (t) => {
  const { open, approved } = setupComments(t);
  const first = open("a");
  await setImmediate();
  const second = open("b");
  await setImmediate();

  const names = () =>
    [first, second].map((pane) => pane.visibleComments.value[0].comment.metadata.name);
  assert.deepEqual(names(), ["a-comment", "b-comment"]);
  await first.handleApproveAll();
  await setImmediate();
  assert.deepEqual(approved, ["a-comment"]);
  assert.deepEqual(names(), ["a-comment", "b-comment"]);
  assert.equal(first.pendingSummary.value.totalPending, 0);
  assert.equal(second.pendingSummary.value.totalPending, 1);
});

test("refreshing a moment reloads its expanded replies without touching another moment", async (t) => {
  const { open, expandThread, replyRequests } = setupComments(t);
  const first = open("a");
  expandThread("a", "a-comment");
  expandThread("b", "b-comment");
  await setImmediate();
  assert.deepEqual(replyRequests, ["a-comment", "b-comment"]);
  first.refreshAllComments();
  await setImmediate();
  assert.deepEqual(replyRequests, ["a-comment", "b-comment", "a-comment"]);
});

test("approving one comment refreshes just its own thread once", async (t) => {
  const { open, expandThread, replyRequests } = setupComments(t);
  const pane = open("a");
  const first = expandThread("a", "a-comment", (event) => {
    if (event === "changed") {
      pane.refreshComments();
    }
  });
  expandThread("a", "another-comment");
  await setImmediate();
  await first.handleApproveComment();
  await setImmediate();
  assert.equal(pane.pendingSummary.value.totalPending, 0);
  assert.deepEqual(replyRequests, ["a-comment", "another-comment", "a-comment"]);
});

test("inline composers reject empty rich-text markup and submit HTML payloads", async (t) => {
  const { open, expandThread, createdComments, createdReplies, updatedContents } = setupComments(t);
  const pane = open("a");
  pane.handleOpenRootComposer();
  pane.handleRootEditorUpdate({ content: "<p></p>", characterCount: 0 });
  assert.equal(pane.canSubmitRoot.value, false);
  await pane.handleSubmitRootComment();
  assert.equal(createdComments.length, 0);

  pane.handleRootEditorUpdate({ content: "<p>Hello <strong>HTML</strong></p>", characterCount: 10 });
  assert.equal(pane.canSubmitRoot.value, true);
  await pane.handleSubmitRootComment();
  assert.equal(createdComments.length, 1);
  assert.equal(createdComments[0].raw, "<p>Hello <strong>HTML</strong></p>");
  assert.equal(createdComments[0].content, "<p>Hello <strong>HTML</strong></p>");

  const thread = expandThread("a", "a-comment", () => {}, {
    commentName: "a-comment",
    quoteAuthorName: "Alice",
  });
  thread.handleReplyEditorUpdate({ content: "<p>&nbsp;</p>", characterCount: 1 });
  assert.equal(thread.canSubmitReply.value, false);
  await thread.handleSubmitReply();
  assert.equal(createdReplies.length, 0);

  thread.handleReplyEditorUpdate({ content: "<p><em>Reply</em></p>", characterCount: 5 });
  await thread.handleSubmitReply();
  assert.equal(createdReplies.length, 1);
  assert.equal(createdReplies[0].replyRequest.content, "<p><em>Reply</em></p>");

  const emittedEvents = [];
  const editingThread = expandThread(
    "a",
    "a-comment",
    (event) => emittedEvents.push(event),
    { commentName: "a-comment", quoteAuthorName: "Alice" }
  );
  await editingThread.handleStartEdit("comment", "a-comment");
  assert.equal(emittedEvents.includes("close-reply"), true);
  assert.equal(editingThread.canSaveEdit.value, false);

  editingThread.handleEditEditorUpdate({ content: "<p></p>", characterCount: 0 });
  assert.equal(editingThread.canSaveEdit.value, false);
  await editingThread.handleSaveEdit();
  assert.equal(updatedContents.length, 0);

  editingThread.handleEditEditorUpdate({ content: "<p>Updated <code>code</code></p>", characterCount: 12 });
  assert.equal(editingThread.canSaveEdit.value, true);
  await editingThread.handleSaveEdit();
  assert.equal(updatedContents.length, 1);
  assert.equal(updatedContents[0].commentContentRequest.raw, "<p>Updated <code>code</code></p>");
  assert.equal(updatedContents[0].commentContentRequest.version, 3);
});

test("handleRequestReply closes active inline edit and handleCloseRootComposer clears draft", async (t) => {
  const { open, expandThread } = setupComments(t);
  const pane = open("a");
  pane.handleOpenRootComposer();
  pane.handleRootEditorUpdate({ content: "<p>stale draft</p>", characterCount: 11 });
  assert.equal(pane.canSubmitRoot.value, true);
  pane.handleCloseRootComposer();
  assert.equal(pane.rootComposerOpen.value, false);
  assert.equal(pane.rootDraft.value, "");
  assert.equal(pane.canSubmitRoot.value, false);

  const thread = expandThread("a", "a-comment", () => {});
  await thread.handleStartEdit("comment", "a-comment");
  assert.notEqual(thread.editState.value, null);
  thread.handleRequestReply();
  assert.equal(thread.editState.value, null);
});
