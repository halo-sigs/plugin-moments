import * as axios from "axios";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as vue from "vue";
import { compileScript, parse } from "vue/compiler-sfc";

function loadTsModule(relativePath) {
  const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
  const js = ts.transpile(source, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  const exports = {};
  new Function("exports", js)(exports);
  return exports;
}

function compileComponent(name) {
  const source = readFileSync(new URL(`../src/components/${name}.vue`, import.meta.url), "utf8");
  const script = compileScript(parse(source).descriptor, { id: name });
  const js = ts.transpile(script.content, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  return new Function("require", "exports", "console", js);
}

const followUpUtils = loadTsModule("../src/utils/follow-up.ts");
const loadFollowUps = compileComponent("MomentFollowUps");

function setup(uc, request, options = {}) {
  const invalidatedKeys = [];
  const toasts = [];
  const dialogs = [];
  const permissions = options.permissions ?? [
    "plugin:moments:manage",
    "uc:plugin:moments:publish",
    "uc:plugin:moments:delete",
  ];
  const props = vue.reactive({
    uc,
    moment: {
      metadata: { name: "one", deletionTimestamp: options.deletionTimestamp },
      spec: {
        owner: options.owner ?? "alice",
        content: { raw: "original" },
        followUps: options.followUps,
      },
    },
  });
  const modules = {
    axios,
    vue: { ...vue, inject: () => null },
    "@/api": {
      momentsConsoleApiClient: {
        moment: {
          appendMomentFollowUp: (params) => request(params, false),
          updateMomentFollowUp: (params) => request(params, false),
          deleteMomentFollowUp: (params) => request(params, false),
        },
      },
      momentsUcApiClient: {
        moment: {
          appendMyMomentFollowUp: (params) => request(params, true),
          updateMyMomentFollowUp: (params) => request(params, true),
          deleteMyMomentFollowUp: (params) => request(params, true),
        },
      },
    },
    "@/plugin-supports/shiki/directive": { default: {} },
    "@/utils/follow-up": followUpUtils,
    "~icons/mingcute/add-line": { default: {} },
    "~icons/mingcute/delete-2-line": { default: {} },
    "~icons/mingcute/edit-2-line": { default: {} },
    "./FollowUpEditor.vue": {},
    "@halo-dev/ui-shared": {
      stores: { currentUser: () => ({ currentUser: { user: { metadata: { name: "alice" } } } }) },
      utils: {
        permission: { has: ([permission]) => permissions.includes(permission) },
        date: { format: (value) => (value ? String(value).slice(0, 16) : "") },
      },
    },
    "@tanstack/vue-query": {
      useQueryClient: () => ({
        invalidateQueries: ({ queryKey }) => invalidatedKeys.push(queryKey),
      }),
    },
    "@halo-dev/components": {
      Dialog: { warning: (dialog) => dialogs.push(dialog) },
      Toast: {
        success: (message) => toasts.push(message),
        warning: (message) => toasts.push(message),
      },
    },
  };
  const exports = {};
  loadFollowUps((id) => modules[id], exports, { error() {} });
  const state = exports.default.setup(props, { expose() {} });
  return { ...state, props, invalidatedKeys, toasts, dialogs };
}

test("plainTextToFollowUpHtml, resolveFollowUpInitialHtml and getFollowUpSummaryText", () => {
  assert.equal(followUpUtils.plainTextToFollowUpHtml(""), "");
  assert.equal(
    followUpUtils.plainTextToFollowUpHtml('第一行 <script>\n第二行 & "引号"'),
    "<p>第一行 &lt;script&gt;</p><p>第二行 &amp; &quot;引号&quot;</p>"
  );
  assert.equal(
    followUpUtils.resolveFollowUpInitialHtml({
      content: "旧内容",
      html: "<p><strong>富文本</strong></p>",
    }),
    "<p><strong>富文本</strong></p>"
  );
  assert.equal(
    followUpUtils.resolveFollowUpInitialHtml({ content: "纯文本\n换行" }),
    "<p>纯文本</p><p>换行</p>"
  );
  assert.equal(followUpUtils.getFollowUpSummaryText(undefined), "");
  assert.equal(
    followUpUtils.getFollowUpSummaryText({ content: "  摘要文本  ", html: "<p>摘要文本</p>" }),
    "摘要文本"
  );
  assert.equal(
    followUpUtils.getFollowUpSummaryText({ content: "", html: '<p><img src="/a.png"></p>' }),
    "[媒体内容]"
  );
});

test("buildFollowUpAppendPayload validates empty, oversized, and future timestamps", () => {
  const now = Date.parse("2026-12-31T08:00:00Z");
  assert.equal(
    followUpUtils.buildFollowUpAppendPayload({
      currentHtml: "<p></p>",
      isEditorEmpty: true,
      time: null,
      now,
    }),
    undefined
  );
  assert.equal(
    followUpUtils.buildFollowUpAppendPayload({
      currentHtml: `<p>${"a".repeat(65536)}</p>`,
      isEditorEmpty: false,
      time: null,
      now,
    }),
    undefined
  );
  assert.equal(
    followUpUtils.buildFollowUpAppendPayload({
      currentHtml: "<p>有效</p>",
      isEditorEmpty: false,
      time: new Date(now + 60_000),
      now,
    }),
    undefined
  );
  assert.deepEqual(
    followUpUtils.buildFollowUpAppendPayload({
      currentHtml: "  <p>补充内容</p>  ",
      isEditorEmpty: false,
      time: null,
      now,
    }),
    { html: "<p>补充内容</p>" }
  );
  assert.deepEqual(
    followUpUtils.buildFollowUpAppendPayload({
      currentHtml: "<p>带时间</p>",
      isEditorEmpty: false,
      time: new Date(now - 3600_000),
      now,
    }),
    { html: "<p>带时间</p>", createdAt: "2026-12-31T07:00:00.000Z" }
  );
});

test("hasFollowUpEditChanges, buildFollowUpUpdatePatch and mergeMomentTagsOnMainEdit handle edge cases", () => {
  const now = Date.parse("2026-12-31T08:00:00Z");
  const originalCreatedAt = "2026-12-30T10:00:00.000Z";
  const originalDate = new Date(originalCreatedAt);

  assert.equal(
    followUpUtils.isFollowUpAppendValid({
      currentHtml: "<p>有效</p>",
      isEditorEmpty: false,
      time: null,
    }),
    true
  );
  assert.equal(
    followUpUtils.isFollowUpAppendValid({
      currentHtml: "<p>无效时间</p>",
      isEditorEmpty: false,
      time: new Date("invalid"),
    }),
    false
  );
  assert.equal(
    followUpUtils.hasFollowUpEditChanges({
      baselineHtml: "<p>无时间戳旧记录</p>",
      currentHtml: "<p>无时间戳旧记录</p>",
      isEditorEmpty: false,
      originalCreatedAt: undefined,
      time: null,
    }),
    false
  );
  assert.equal(
    followUpUtils.buildFollowUpUpdatePatch({
      baselineHtml: "<p>无时间戳旧记录</p>",
      currentHtml: "<p>无时间戳旧记录</p>",
      isEditorEmpty: false,
      originalCreatedAt: undefined,
      time: null,
      now,
    }),
    undefined
  );
  assert.deepEqual(
    followUpUtils.buildFollowUpUpdatePatch({
      baselineHtml: "<p>无时间戳旧记录</p>",
      currentHtml: "<p>已改内容</p>",
      isEditorEmpty: false,
      originalCreatedAt: undefined,
      time: null,
      now,
    }),
    { html: "<p>已改内容</p>" }
  );

  assert.equal(
    followUpUtils.buildFollowUpUpdatePatch({
      baselineHtml: "<p>原文</p>",
      currentHtml: "<p>原文</p>",
      isEditorEmpty: false,
      originalCreatedAt,
      time: originalDate,
      now,
    }),
    undefined
  );
  assert.deepEqual(
    followUpUtils.buildFollowUpUpdatePatch({
      baselineHtml: "<p>原文</p>",
      currentHtml: "<p>已改</p>",
      isEditorEmpty: false,
      originalCreatedAt,
      time: originalDate,
      now,
    }),
    { html: "<p>已改</p>" }
  );
  assert.deepEqual(
    followUpUtils.buildFollowUpUpdatePatch({
      baselineHtml: "<p>原文</p>",
      currentHtml: "<p>原文</p>",
      isEditorEmpty: false,
      originalCreatedAt,
      time: new Date("2026-12-29T10:00:00.000Z"),
      now,
    }),
    { createdAt: "2026-12-29T10:00:00.000Z" }
  );
  assert.deepEqual(
    followUpUtils.buildFollowUpUpdatePatch({
      baselineHtml: "<p>原文</p>",
      currentHtml: "<p>原文</p>",
      isEditorEmpty: false,
      originalCreatedAt,
      time: null,
      now,
    }),
    { createdAt: "2026-12-31T08:00:00.000Z" }
  );
  assert.equal(
    followUpUtils.buildFollowUpUpdatePatch({
      baselineHtml: "<p>原文</p>",
      currentHtml: "<p>原文</p>",
      isEditorEmpty: false,
      originalCreatedAt,
      time: new Date(now + 60_000),
      now,
    }),
    undefined
  );

  assert.deepEqual(
    followUpUtils.mergeMomentTagsOnMainEdit({
      existingTags: ["手动标签", "已删正文标签", "共享标签", "并发后续标签"],
      previousMainTags: ["已删正文标签", "共享标签"],
      nextMainTags: ["新正文标签"],
      followUpTags: ["共享标签", "并发后续标签"],
    }),
    ["手动标签", "共享标签", "并发后续标签", "新正文标签"]
  );
});

for (const uc of [false, true]) {
  const entry = {
    id: "target",
    content: "原后续",
    html: "<p>原后续</p>",
    createdAt: "2023-05-01T12:34:56.123456Z",
  };

  test(`${uc ? "UC" : "Console"}: editing at capacity patches changed fields and refreshes`, async () => {
    const followUps = Array.from({ length: 100 }, (_, i) => ({ ...entry, id: String(i) }));
    const calls = [];
    const inline = setup(
      uc,
      async (params, endpointUc) => {
        calls.push({ ...params, endpointUc });
        followUps[42] = { ...followUps[42], ...params.updateFollowUpRequest };
        return { data: { spec: { followUps: [...followUps], approved: !uc } } };
      },
      { followUps: [...followUps] }
    );
    assert.equal(inline.canAppend.value, false);
    inline.editFollowUp(inline.followUps.value[42]);
    assert.equal(inline.editingId.value, "42");
    await inline.saveEdit("42", { html: "<p>更正</p>" });
    assert.deepEqual(calls[0], {
      endpointUc: uc,
      name: "one",
      followUpId: "42",
      updateFollowUpRequest: { html: "<p>更正</p>" },
    });
    assert.equal(inline.followUps.value[42].createdAt, entry.createdAt);
    assert.equal(inline.editingId.value, undefined);
    assert.deepEqual(inline.toasts, [uc ? "后续已更新，等待审核" : "后续已更新"]);
    assert.ok(inline.invalidatedKeys.some(([key]) => key === "plugin:moments:list"));
    assert.ok(inline.invalidatedKeys.some(([key]) => key === "moments-tags"));
  });

  test(`${uc ? "UC" : "Console"}: enforces edit permission and ownership policy`, () => {
    const blockedCases = [
      { deletionTimestamp: "2025-01-01T00:00:00Z" },
      { permissions: [uc ? "uc:plugin:moments:delete" : "plugin:moments:view"] },
    ];
    if (uc) {
      blockedCases.push({ owner: "bob" });
    }
    for (const options of blockedCases) {
      const inline = setup(uc, assert.fail, { ...options, followUps: [entry] });
      assert.equal(inline.canEdit.value, false);
      inline.editFollowUp(entry);
      assert.equal(inline.editingId.value, undefined);
    }

    if (!uc) {
      const managerOnOther = setup(false, assert.fail, { owner: "bob", followUps: [entry] });
      assert.equal(managerOnOther.canEdit.value, true);
      assert.equal(managerOnOther.canAppend.value, true);
      managerOnOther.editFollowUp(entry);
      assert.equal(managerOnOther.editingId.value, entry.id);
    }
  });

  test(`${uc ? "UC" : "Console"}: stale edits and deletions refresh the list on 404`, async () => {
    const missing = new axios.AxiosError("gone", "ERR_BAD_REQUEST", undefined, undefined, {
      status: 404,
    });
    const inline = setup(uc, () => Promise.reject(missing), { followUps: [entry] });
    inline.editFollowUp(entry);
    await inline.saveEdit(entry.id, { html: "<p>修改</p>" });
    assert.equal(inline.editingId.value, entry.id);
    assert.deepEqual(inline.invalidatedKeys, [["plugin:moments:list"]]);
    inline.props.moment = {
      ...inline.props.moment,
      spec: { ...inline.props.moment.spec, followUps: [] },
    };
    await vue.nextTick();
    assert.equal(inline.editingId.value, undefined);
    assert.deepEqual(inline.toasts, ["这条后续已被删除"]);

    const deletion = setup(uc, () => Promise.reject(missing), { followUps: [entry] });
    deletion.confirmDeleteFollowUp(entry.id);
    await assert.rejects(deletion.dialogs[0].onConfirm(), /gone/);
    assert.deepEqual(deletion.invalidatedKeys, [["plugin:moments:list"]]);
    assert.equal(deletion.busy.value, false);
  });

  test(`${uc ? "UC" : "Console"}: edits survive failure, prevent duplicate submission and retry`, async () => {
    const calls = [];
    const inline = setup(
      uc,
      async (params) => {
        calls.push(params);
        if (calls.length === 1) {
          throw new Error("offline");
        }
        return { data: { spec: { followUps: [{ ...entry, ...params.updateFollowUpRequest }] } } };
      },
      { followUps: [entry] }
    );
    inline.editFollowUp(entry);
    const failed = inline.saveEdit(entry.id, {
      html: "<p>新内容</p>",
      createdAt: "2026-12-30T08:00:00.000Z",
    });
    inline.cancelEdit();
    await inline.saveEdit(entry.id, { html: "<p>重复提交</p>" });
    await failed;
    assert.equal(calls.length, 1);
    assert.equal(inline.editingId.value, entry.id);
    assert.deepEqual(inline.toasts, []);
    await inline.saveEdit(entry.id, { html: "<p>新内容</p>" });
    assert.equal(calls.length, 2);
    assert.equal(inline.editingId.value, undefined);
  });

  test(`${uc ? "UC" : "Console"}: confirmation deletes by ID once and restores append action`, async () => {
    const followUps = Array.from({ length: 100 }, (_, i) => ({
      id: String(i),
      content: "相同内容",
      html: "<p>相同内容</p>",
      createdAt: entry.createdAt,
    }));
    const remaining = followUps.filter((item) => item.id !== "42");
    let finish;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    const calls = [];
    const inline = setup(
      uc,
      (params, endpointUc) => {
        calls.push({ params, endpointUc });
        return pending;
      },
      { followUps }
    );
    assert.equal(inline.canAppend.value, false);
    assert.equal(inline.canDelete.value, true);
    inline.confirmDeleteFollowUp("42");
    assert.equal(inline.dialogs[0].confirmType, "danger");
    assert.equal(calls.length, 0);
    const deletion = inline.dialogs[0].onConfirm();
    await inline.dialogs[0].onConfirm();
    assert.deepEqual(calls, [{ params: { name: "one", followUpId: "42" }, endpointUc: uc }]);
    assert.equal(inline.deletingId.value, "42");
    finish({ data: { spec: { followUps: remaining } } });
    await deletion;
    assert.deepEqual(inline.followUps.value, remaining);
    assert.equal(inline.canAppend.value, true);
    assert.equal(inline.busy.value, false);
    assert.deepEqual(inline.toasts, ["后续已删除"]);
  });

  test(`${uc ? "UC" : "Console"}: enforces delete permission and ownership policy`, () => {
    const blockedCases = [
      { deletionTimestamp: "2026-01-01T00:00:00Z" },
      { permissions: [uc ? "uc:plugin:moments:publish" : "plugin:moments:view"] },
    ];
    if (uc) {
      blockedCases.push({ owner: "bob" });
    }
    for (const options of blockedCases) {
      const inline = setup(uc, assert.fail, { ...options, followUps: [entry] });
      assert.equal(inline.canDelete.value, false);
      inline.confirmDeleteFollowUp(entry.id);
      assert.equal(inline.dialogs.length, 0);
    }

    if (!uc) {
      const managerOnOther = setup(false, assert.fail, { owner: "bob", followUps: [entry] });
      assert.equal(managerOnOther.canDelete.value, true);
      managerOnOther.confirmDeleteFollowUp(entry.id);
      assert.equal(managerOnOther.dialogs.length, 1);
    }
  });

  test(`${uc ? "UC" : "Console"}: collapse toggle expands on openComposer and resets on moment switch`, async () => {
    const inline = setup(uc, assert.fail, {
      followUps: [
        entry,
        { id: "latest", content: "最新进展", html: "<p>最新进展</p>", createdAt: entry.createdAt },
      ],
    });
    assert.equal(inline.collapsed.value, false);
    assert.equal(inline.latestFollowUpPreview.value, "最新进展");
    assert.equal(inline.latestFollowUpTime.value, "2023-05-01T12:34");
    inline.toggleCollapsed();
    assert.equal(inline.collapsed.value, true);
    inline.openComposer();
    assert.equal(inline.collapsed.value, false);
    assert.equal(inline.composerOpen.value, true);

    inline.toggleCollapsed();
    assert.equal(inline.collapsed.value, true);
    inline.props.moment = {
      metadata: { name: "two" },
      spec: {
        owner: "alice",
        content: { raw: "second" },
        followUps: [{ id: "no-time", content: "缺时间记录" }],
      },
    };
    await vue.nextTick();
    assert.equal(inline.collapsed.value, false);
    assert.equal(inline.composerOpen.value, false);
    assert.equal(inline.latestFollowUpTime.value, "");
  });

  test(`${uc ? "UC" : "Console"}: append blocks duplicate submission and keeps composer on failure`, async () => {
    let complete;
    let calls = 0;
    const pending = new Promise((resolve) => {
      complete = resolve;
    });
    const inline = setup(uc, (params, endpointUc) => {
      calls += 1;
      assert.equal(endpointUc, uc);
      assert.equal(params.name, "one");
      assert.equal(params.followUpRequest.html, "<p>活动已结束。</p>");
      return pending;
    });
    inline.openComposer();
    const submission = inline.submitFollowUp({ html: "<p>活动已结束。</p>" });
    await inline.submitFollowUp({ html: "<p>重复</p>" });
    assert.equal(calls, 1);
    assert.equal(inline.saving.value, true);
    complete({
      data: {
        spec: {
          followUps: [
            {
              id: "new",
              content: "活动已结束。",
              html: "<p>活动已结束。</p>",
              createdAt: "2026-12-31T08:00:00Z",
            },
          ],
          approved: true,
        },
      },
    });
    await submission;
    assert.equal(inline.saving.value, false);
    assert.equal(inline.composerOpen.value, false);
    assert.deepEqual(inline.toasts, ["后续已追加"]);

    const failing = setup(uc, async () => {
      throw new Error("offline");
    });
    failing.openComposer();
    await failing.submitFollowUp({ html: "<p>失败重试</p>" });
    assert.equal(failing.composerOpen.value, true);
    assert.deepEqual(failing.toasts, []);
  });
}
