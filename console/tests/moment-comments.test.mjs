import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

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
