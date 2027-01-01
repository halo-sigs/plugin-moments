import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { computed, nextTick, ref, watch } from "vue";

// Execute the actual SFC logic without loading the editor, host APIs, or a DOM.
function loadLogic(file, bindings, names, select = () => true) {
  const source = readFileSync(new URL(file, import.meta.url), "utf8").match(
    /<script[^>]*>([\s\S]*?)<\/script>/
  )[1];
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const code = ast.statements
    .filter((node) => !ts.isImportDeclaration(node) && select(node.getText(ast)))
    .map((node) => node.getText(ast))
    .join("\n");
  const js = ts.transpile(code, { target: ts.ScriptTarget.ES2022 });
  return new Function(...Object.keys(bindings), `${js}; return { ${names} };`)(
    ...Object.values(bindings)
  );
}

test("UC only sends an explicitly changed release time", async () => {
  for (const changed of [false, true]) {
    const selected = new Date("2026-08-01T00:00:00Z");
    let saved;
    const { handleUpdate } = loadLogic(
      "../src/uc/MomentEdit.vue",
      {
        releaseTimeChanged: ref(changed),
        releaseTime: ref(selected),
        momentsUcApiClient: {
          moment: {
            getMyMoment: async () => ({
              data: {
                metadata: { name: "test", version: 2 },
                spec: { releaseTime: "2026-09-01T00:00:00Z" },
              },
            }),
            updateMyMoment: async ({ moment }) => {
              saved = JSON.parse(JSON.stringify(moment));
            },
          },
        },
        emit() {},
        queryClient: { invalidateQueries() {} },
        Toast: { success() {} },
      },
      "handleUpdate",
      (code) => code.startsWith("const handleUpdate =")
    );
    await handleUpdate({
      metadata: { name: "test", version: 1 },
      spec: {
        releaseTime: selected.toISOString(),
        content: { raw: "edited" },
      },
    });
    assert.equal(saved.metadata.version, 2);
    assert.equal(saved.spec.releaseTime, changed ? selected.toISOString() : undefined);
    assert.equal(saved.spec.content.raw, "edited");
  }
});

function createClock(initial) {
  let now = new Date(initial).getTime();

  class MockDate extends Date {
    constructor(...args) {
      if (args.length === 0) {
        super(now);
      } else {
        super(...args);
      }
    }

    static now() {
      return now;
    }
  }

  return {
    Date: MockDate,
    set(value) {
      now = new Date(value).getTime();
    },
  };
}

function loadReleaseTimePicker(clock) {
  const model = ref(null);
  const warnings = [];
  let intervalCallback;
  let intervalCleared = false;

  const picker = loadLogic(
    "../src/components/ReleaseTimePicker.vue",
    {
      defineModel: () => model,
      defineProps: () => ({ disabled: false }),
      computed,
      ref,
      watch,
      onBeforeUnmount: () => {},
      Toast: {
        warning(message) {
          warnings.push(message);
        },
      },
      Date: clock.Date,
      setInterval(callback) {
        intervalCallback = callback;
        intervalCleared = false;
        return 1;
      },
      clearInterval(id) {
        if (id === 1) {
          intervalCallback = undefined;
          intervalCleared = true;
        }
      },
    },
    "syncTimer, pickerValue, open, today, isDateDisabled, parseLocalDateTime, formatDate, formatDateTime, label"
  );

  return {
    picker,
    model,
    warnings,
    runInterval: () => intervalCallback?.(),
    isIntervalCleared: () => intervalCleared,
    hasInterval: () => intervalCallback !== undefined,
  };
}

test("picker maps local datetime values and rejects future selections", () => {
  const clock = createClock(new Date(2026, 7, 1, 10, 0, 0));
  const { picker, model, warnings } = loadReleaseTimePicker(clock);

  assert.equal(picker.formatDate(new Date(2026, 7, 1)), "2026-08-01");
  assert.equal(picker.formatDateTime(new Date(2026, 7, 1, 9, 5)), "2026-08-01T09:05");
  assert.equal(
    picker.parseLocalDateTime("2026-08-01T09:05")?.getTime(),
    new Date(2026, 7, 1, 9, 5).getTime()
  );
  assert.equal(picker.parseLocalDateTime("not-a-date"), undefined);

  assert.equal(picker.pickerValue.value, undefined);

  picker.pickerValue.value = "2026-07-31T09:30";
  assert.equal(model.value?.getTime(), new Date(2026, 6, 31, 9, 30).getTime());
  assert.equal(picker.label.value, "2026-07-31 09:30");

  picker.pickerValue.value = "2026-08-01T10:01";
  assert.equal(model.value?.getTime(), new Date(2026, 6, 31, 9, 30).getTime());
  assert.deepEqual(warnings, ["发布时间不能晚于当前时间"]);

  picker.pickerValue.value = undefined;
  assert.equal(model.value, null);
  assert.equal(picker.pickerValue.value, undefined);
  assert.equal(picker.label.value, "发布时间，默认为当前时间");
});

test("picker advances its limit while open and stops when closed", async () => {
  const clock = createClock(new Date(2026, 7, 1, 10, 0, 0));
  const { picker, runInterval, isIntervalCleared, hasInterval } = loadReleaseTimePicker(clock);

  assert.equal(picker.today.value, "2026-08-01");
  picker.open.value = true;
  await nextTick();
  assert.equal(hasInterval(), true);

  clock.set(new Date(2026, 7, 2, 10, 0, 0));
  runInterval();
  assert.equal(picker.today.value, "2026-08-02");
  assert.equal(picker.isDateDisabled("2026-08-03"), true);
  assert.equal(picker.isDateDisabled("2026-08-02"), false);

  picker.open.value = false;
  await nextTick();
  assert.equal(isIntervalCleared(), true);
  assert.equal(hasInterval(), false);
});
