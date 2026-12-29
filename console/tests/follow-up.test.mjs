import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { computed, ref } from "vue";

const source = readFileSync(
  new URL("../src/components/MomentFollowUps.vue", import.meta.url),
  "utf8"
).match(/<script[^>]*>([\s\S]*?)<\/script>/)[1];
const ast = ts.createSourceFile("MomentFollowUps.vue", source, ts.ScriptTarget.Latest, true);
const submitCode = ast.statements
  .find((node) => node.getText(ast).startsWith("async function submitFollowUp("))
  .getText(ast);

function setup(uc, request) {
  const draftContent = ref("  活动已结束。  ");
  const saving = ref(false);
  const composerOpen = ref(true);
  const followUps = ref([]);
  const invalidatedKeys = [];
  const toasts = [];
  const props = {
    uc,
    moment: { metadata: { name: "one" }, spec: { content: { raw: "original" } } },
  };
  const trimmedDraft = computed(() => draftContent.value.trim());
  const canSubmit = computed(
    () => Boolean(trimmedDraft.value) && trimmedDraft.value.length <= 1000 && !saving.value
  );
  const bindings = {
    draftContent,
    trimmedDraft,
    canSubmit,
    saving,
    composerOpen,
    followUps,
    props,
    momentsConsoleApiClient: {
      moment: { appendMomentFollowUp: (params) => request(params, false) },
    },
    momentsUcApiClient: {
      moment: { appendMyMomentFollowUp: (params) => request(params, true) },
    },
    queryClient: {
      invalidateQueries({ queryKey }) {
        invalidatedKeys.push(queryKey);
      },
    },
    Toast: {
      success(message) {
        toasts.push(message);
      },
    },
    console: { error() {} },
  };
  const js = ts.transpile(submitCode, { target: ts.ScriptTarget.ES2022 });
  const submitFollowUp = new Function(...Object.keys(bindings), `${js}; return submitFollowUp;`)(
    ...Object.values(bindings)
  );
  return {
    submitFollowUp,
    draftContent,
    saving,
    composerOpen,
    followUps,
    invalidatedKeys,
    toasts,
    props,
  };
}

for (const uc of [false, true]) {
  test(`${uc ? "UC" : "Console"}: inline follow-up append blocks duplicate submission and preserves original`, async () => {
    let complete;
    let calls = 0;
    const pending = new Promise((resolve) => {
      complete = resolve;
    });
    const inline = setup(uc, (params, endpointUc) => {
      calls += 1;
      assert.equal(endpointUc, uc);
      assert.deepEqual(params, { name: "one", followUpRequest: { content: "活动已结束。" } });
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
