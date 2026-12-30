import * as vueQuery from "@tanstack/vue-query";
import { chunk } from "es-toolkit";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import ts from "typescript";
import * as vue from "vue";
import { compileScript, parse } from "vue/compiler-sfc";

const source = readFileSync(new URL("../src/utils/moment-comments.ts", import.meta.url), "utf8");

function loadCommentUtils() {
  const js = ts.transpile(source, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  const exports = {};
  new Function("exports", js)(exports);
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
  const modules = {
    vue,
    "@tanstack/vue-query": vueQuery,
    "es-toolkit": { chunk },
    "@/utils/moment-comments": loadCommentUtils(),
    "@halo-dev/ui-shared": { utils: { permission: { has: () => true } } },
    "@halo-dev/components": { Toast: { success() {} } },
    "@halo-dev/api-client": {
      consoleApiClient: {
        content: {
          comment: {
            async listComments({ fieldSelector }) {
              const name = fieldSelector[0].split("/").at(-1) + "-comment";
              const item = makeComment({ name, approved: approved.includes(name) });
              return { data: { items: [item], total: 1 } };
            },
          },
          reply: {
            async listReplies({ commentName }) {
              replyRequests.push(commentName);
              return { data: { items: [] } };
            },
          },
        },
      },
      coreApiClient: {
        content: { comment: { patchComment: async ({ name }) => approved.push(name) } },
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
  function expandThread(momentName, name, emit) {
    const item = makeComment({ name, approved: false, pendingReplyCount: 1 });
    item.comment.status.replyCount = 1;
    return thread({ momentName, item, activeReplyTarget: null }, emit);
  }
  return { open, expandThread, approved, replyRequests };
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
