import * as axios from "axios";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as vue from "vue";
import { compileScript, parse } from "vue/compiler-sfc";

function compileComponent(name) {
  const source = readFileSync(new URL(`../src/components/${name}.vue`, import.meta.url), "utf8");
  const script = compileScript(parse(source).descriptor, { id: name });
  const js = ts.transpile(script.content, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.CommonJS,
  });
  return new Function("require", "exports", "console", js);
}

const loadFollowUps = compileComponent("MomentFollowUps");
const loadPicker = compileComponent("ReleaseTimePicker");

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
    vue,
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
    "@halo-dev/ui-shared": {
      stores: { currentUser: () => ({ currentUser: { user: { metadata: { name: "alice" } } } }) },
      utils: { permission: { has: ([permission]) => permissions.includes(permission) } },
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
  const picker = {};
  loadPicker((id) => modules[id], picker, console);
  modules["./ReleaseTimePicker.vue"] = picker;
  const exports = {};
  loadFollowUps((id) => modules[id], exports, { error() {} });
  const state = exports.default.setup(props, { expose() {} });
  state.composerOpen.value = true;
  state.draftContent.value = "  活动已结束。  ";
  return { ...state, invalidatedKeys, toasts, dialogs };
}

for (const uc of [false, true]) {
  const entry = { id: "target", content: "原后续", createdAt: "2023-05-01T12:34:56.123456Z" };

  test(`${uc ? "UC" : "Console"}: editing at capacity only patches changed fields`, async () => {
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
    assert.equal(inline.editing.value.content, entry.content);
    assert.equal(inline.changes.value, undefined);
    inline.editing.value.content = " 更正 ";
    await inline.saveEdit();
    assert.deepEqual(calls[0], {
      endpointUc: uc,
      name: "one",
      followUpId: "42",
      updateFollowUpRequest: { content: "更正" },
    });
    assert.equal(inline.followUps.value[42].createdAt, entry.createdAt);
    assert.equal(inline.editing.value, undefined);
    assert.deepEqual(inline.toasts, [uc ? "后续已更新，等待审核" : "后续已更新"]);
    inline.editFollowUp(inline.followUps.value[42]);
    inline.editing.value.time = new Date("2024-01-03T11:00:00+08:00");
    await inline.saveEdit();
    assert.deepEqual(calls[1].updateFollowUpRequest, { createdAt: "2024-01-03T03:00:00.000Z" });
    assert.equal(inline.followUps.value[42].content, "更正");
    assert.equal(inline.followUps.value.length, 100);
    assert.equal(inline.draftContent.value, "  活动已结束。  ");
    assert.ok(inline.invalidatedKeys.some(([key]) => key === "plugin:moments:list"));
  });

  test(`${uc ? "UC" : "Console"}: only active owners with publish permission may edit`, () => {
    for (const options of [
      { owner: "bob" },
      { deletionTimestamp: "2025-01-01T00:00:00Z" },
      { permissions: [uc ? "uc:plugin:moments:delete" : "plugin:moments:view"] },
    ]) {
      const inline = setup(uc, assert.fail, { ...options, followUps: [entry] });
      inline.editFollowUp(entry);
      assert.equal(inline.editing.value, undefined);
    }
  });

  test(`${uc ? "UC" : "Console"}: invalid and cancelled edits preserve the original and append draft`, async () => {
    let calls = 0;
    const inline = setup(
      uc,
      () => {
        calls++;
      },
      { followUps: [entry] }
    );
    inline.editFollowUp(entry);
    for (const content of [entry.content, "   ", "a".repeat(1001)]) {
      inline.editing.value.content = content;
      await inline.saveEdit();
    }
    inline.editing.value.content = "改动";
    inline.editing.value.time = new Date(Date.now() + 3600000);
    await inline.saveEdit();
    inline.cancelEdit();
    assert.equal(calls, 0);
    assert.equal(inline.editing.value, undefined);
    assert.deepEqual(inline.followUps.value, [entry]);
    assert.equal(inline.draftContent.value, "  活动已结束。  ");
  });

  test(`${uc ? "UC" : "Console"}: stale edits and deletions refresh the list on 404`, async () => {
    const missing = new axios.AxiosError("gone", "ERR_BAD_REQUEST", undefined, undefined, {
      status: 404,
    });
    const inline = setup(uc, () => Promise.reject(missing), { followUps: [entry] });
    inline.editFollowUp(entry);
    inline.editing.value.content = "修改";
    await inline.saveEdit();
    assert.equal(inline.editing.value.content, "修改");
    assert.deepEqual(inline.invalidatedKeys, [["plugin:moments:list"]]);
    inline.props.moment = {
      ...inline.props.moment,
      spec: { ...inline.props.moment.spec, followUps: [] },
    };
    await vue.nextTick();
    assert.equal(inline.editing.value, undefined);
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
        if (calls.length === 1) throw new Error("offline");
        return { data: { spec: { followUps: [{ ...entry, ...params.updateFollowUpRequest }] } } };
      },
      { followUps: [entry] }
    );
    inline.editFollowUp(entry);
    inline.editing.value.content = "新内容";
    inline.editing.value.time = null;
    const before = Date.now();
    const failed = inline.saveEdit();
    inline.cancelEdit();
    await inline.saveEdit();
    await failed;
    assert.equal(calls.length, 1);
    assert.equal(inline.editing.value.content, "新内容");
    assert.deepEqual(inline.toasts, []);
    await inline.saveEdit();
    assert.equal(calls.length, 2);
    assert.equal(calls[1].updateFollowUpRequest.content, "新内容");
    const savedTime = Date.parse(calls[1].updateFollowUpRequest.createdAt);
    assert.ok(savedTime >= before && savedTime <= Date.now());
    assert.equal(inline.editing.value, undefined);
  });

  test(`${uc ? "UC" : "Console"}: confirmation deletes by ID once and restores the append action`, async () => {
    const followUps = Array.from({ length: 100 }, (_, i) => ({
      id: String(i),
      content: "相同内容",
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
    inline.composerOpen.value = false;
    assert.equal(inline.canAppend.value, false);
    assert.equal(inline.canDelete.value, true);
    inline.confirmDeleteFollowUp("42");
    assert.equal(inline.dialogs[0].confirmType, "danger");
    assert.equal(calls.length, 0);
    assert.equal(inline.followUps.value.length, 100);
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
    assert.deepEqual(inline.invalidatedKeys, [["plugin:moments:list"]]);
  });

  test(`${uc ? "UC" : "Console"}: failed deletion keeps the draft and can be retried`, async () => {
    let fails = true;
    const followUps = [{ id: "last", content: "最后一条" }];
    const inline = setup(
      uc,
      async () => {
        if (fails) {
          throw new Error("offline");
        }
        return { data: { spec: { followUps: [] } } };
      },
      { followUps }
    );
    inline.confirmDeleteFollowUp("last");
    await assert.rejects(inline.dialogs[0].onConfirm(), /offline/);
    assert.equal(inline.busy.value, false);
    assert.deepEqual(inline.toasts, []);
    assert.deepEqual(inline.followUps.value, followUps);
    fails = false;
    await inline.dialogs[0].onConfirm();
    assert.deepEqual(inline.followUps.value, []);
    assert.equal(inline.composerOpen.value, true);
    assert.equal(inline.draftContent.value, "  活动已结束。  ");
  });

  test(`${uc ? "UC" : "Console"}: only active owners with delete permission can confirm`, () => {
    for (const options of [
      { owner: "bob" },
      { deletionTimestamp: "2026-01-01T00:00:00Z" },
      { permissions: [uc ? "uc:plugin:moments:publish" : "plugin:moments:view"] },
    ]) {
      const inline = setup(uc, assert.fail, { ...options, followUps: [{ id: "target" }] });
      assert.equal(inline.canDelete.value, false);
      inline.confirmDeleteFollowUp("target");
      assert.equal(inline.dialogs.length, 0);
    }
  });

  test(`${uc ? "UC" : "Console"}: inline follow-up append blocks duplicate submission and preserves original`, async () => {
    let complete;
    let calls = 0;
    const pending = new Promise((resolve) => {
      complete = resolve;
    });
    const inline = setup(uc, (params, endpointUc) => {
      calls += 1;
      assert.equal(endpointUc, uc);
      assert.equal(params.name, "one");
      assert.equal(params.followUpRequest.content, "活动已结束。");
      assert.match(params.followUpRequest.createdAt, /^\d{4}-\d{2}-\d{2}T/);
      return pending;
    });
    const savedMoment = {
      spec: { followUps: [{ id: "new", content: "活动已结束。" }], approved: true },
    };
    const submission = inline.submitFollowUp();
    await inline.submitFollowUp();
    assert.equal(calls, 1);
    assert.equal(inline.saving.value, true);
    assert.equal(inline.composerOpen.value, true);
    complete({ data: savedMoment });
    await submission;
    assert.equal(inline.saving.value, false);
    assert.equal(inline.composerOpen.value, false);
    assert.equal(inline.draftContent.value, "");
    assert.deepEqual(inline.followUps.value, savedMoment.spec.followUps);
    assert.deepEqual(inline.toasts, ["后续已追加"]);
    assert.ok(inline.invalidatedKeys.length >= 2);
    assert.equal(inline.props.moment.spec.content.raw, "original");
  });

  test(`${uc ? "UC" : "Console"}: failure retains inline draft for retry and emits no success`, async () => {
    let fails = true;
    const inline = setup(uc, async () => {
      if (fails) {
        throw new Error("offline");
      }
      return {
        data: { spec: { followUps: [{ id: "ok", content: "活动已结束。" }], approved: false } },
      };
    });
    await inline.submitFollowUp();
    assert.equal(inline.draftContent.value, "  活动已结束。  ");
    assert.equal(inline.composerOpen.value, true);
    assert.deepEqual(inline.toasts, []);
    fails = false;
    await inline.submitFollowUp();
    assert.equal(inline.composerOpen.value, false);
    assert.deepEqual(inline.toasts, ["后续已追加，等待审核"]);
  });
}

test("empty and oversized inline follow-ups never call the API", async () => {
  const inline = setup(false, () => {
    assert.fail("invalid text sent to API");
  });
  for (const text of ["", "   \n ", "x".repeat(1001)]) {
    inline.draftContent.value = text;
    await inline.submitFollowUp();
  }
  assert.deepEqual(inline.toasts, []);
});
