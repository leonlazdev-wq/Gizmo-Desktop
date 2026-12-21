// Each task is copied into its own working directory. Grading runs outside the agent loop.
const lines = (...items) => items.join("\n") + "\n";

const average = lines(
  "function average(values) {",
  "  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);",
  "}",
  "module.exports = { average };",
);
const csv = lines(
  "function formatRow(values) {",
  "  return values.join(\",\");",
  "}",
  "module.exports = { formatRow };",
);
const normalize = lines(
  "function normalizePage(page, totalPages) {",
  "  return Math.min(page, totalPages);",
  "}",
  "module.exports = { normalizePage };",
);
const slug = lines(
  "function slugify(text) {",
  "  return String(text).toLowerCase().replace(/ /g, \"-\");",
  "}",
  "module.exports = { slugify };",
);
const slugFixed = lines(
  "function slugify(text) {",
  "  return String(text).toLowerCase().replace(/[^a-z0-9]+/g, \"-\").replace(/^-|-$/g, \"\");",
  "}",
  "module.exports = { slugify };",
);
const slugTest = lines(
  "const test = require(\"node:test\");",
  "const assert = require(\"node:assert/strict\");",
  "const { slugify } = require(\"../src/slug.cjs\");",
  "test(\"normalizes punctuation and separators\", () => {",
  "  assert.equal(slugify(\"  Hello,  World! \"), \"hello-world\");",
  "  assert.equal(slugify(\"A---B\"), \"a-b\");",
  "});",
);

const tasks = [
  {
    id: "average",
    prompt: "Fix average(values) in src/average.cjs. Preserve decimal precision and return 0 for an empty array. Keep the existing export. Run node check.cjs.",
    files: {
      "src/average.cjs": average,
      "check.cjs": lines("const assert = require(\"node:assert/strict\");",
        "const { average } = require(\"./src/average.cjs\");", "assert.equal(average([2, 4]), 3);"),
    },
    verify: lines("const assert = require(\"node:assert/strict\");",
      "const { average } = require(\"./src/average.cjs\");",
      "assert.equal(average([1, 2]), 1.5); assert.equal(average([]), 0);",
      "assert.equal(average([-3, 1, 5]), 1);"),
    demoFiles: {
      "src/average.cjs": lines("function average(values) {",
        "  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;",
        "}", "module.exports = { average };"),
    },
  },
  {
    id: "csv",
    prompt: "Update formatRow(values) in src/csv.cjs. Convert null and undefined to empty fields, stringify other values, and quote fields containing commas, quotes, CR or LF. Double quotes inside quoted fields. Keep the export. Run node check.cjs.",
    files: {
      "src/csv.cjs": csv,
      "check.cjs": lines("const assert = require(\"node:assert/strict\");",
        "const { formatRow } = require(\"./src/csv.cjs\");", "assert.equal(formatRow([\"a\", 2]), \"a,2\");"),
    },
    verify: lines("const assert = require(\"node:assert/strict\");",
      "const { formatRow } = require(\"./src/csv.cjs\");",
      "assert.equal(formatRow([null, undefined, 0, false]), \",,0,false\");",
      "assert.equal(formatRow([\"a,b\", 'a\"b', \"a\\nb\", \"a\\rb\"]), '\"a,b\",\"a\"\"b\",\"a\\nb\",\"a\\rb\"');"),
    demoFiles: {
      "src/csv.cjs": lines("function formatRow(values) {",
        "  return values.map((value) => {",
        "    const text = String(value ?? \"\");",
        "    return /[\",\\r\\n]/.test(text) ? '\"' + text.replace(/\"/g, '\"\"') + '\"' : text;",
        "  }).join(\",\");", "}", "module.exports = { formatRow };"),
    },
  },
  {
    id: "pagination",
    prompt: "Fix paginate(items, page, size) across src/page.cjs and src/normalize.cjs. Page numbers are 1-based and clamp to the available range. Empty input returns { items: [], page: 1, totalPages: 0 }. Reject non-integer page or non-positive/non-integer size with RangeError. Preserve exports. Run node check.cjs.",
    files: {
      "src/normalize.cjs": normalize,
      "src/page.cjs": lines("const { normalizePage } = require(\"./normalize.cjs\");",
        "function paginate(items, page, size) {",
        "  const totalPages = Math.ceil(items.length / size);",
        "  const current = normalizePage(page, totalPages);",
        "  return { items: items.slice((current - 1) * size, current * size), page: current, totalPages };",
        "}", "module.exports = { paginate };"),
      "check.cjs": lines("const assert = require(\"node:assert/strict\");",
        "const { paginate } = require(\"./src/page.cjs\");",
        "assert.deepEqual(paginate([1, 2, 3], 1, 2), { items: [1, 2], page: 1, totalPages: 2 });"),
    },
    verify: lines("const assert = require(\"node:assert/strict\");",
      "const { paginate } = require(\"./src/page.cjs\");",
      "assert.deepEqual(paginate([1, 2, 3], 9, 2), { items: [3], page: 2, totalPages: 2 });",
      "assert.deepEqual(paginate([1, 2], 0, 1), { items: [1], page: 1, totalPages: 2 });",
      "assert.deepEqual(paginate([], 3, 2), { items: [], page: 1, totalPages: 0 });",
      "assert.throws(() => paginate([1], 1.5, 2), RangeError);",
      "assert.throws(() => paginate([1], 1, 0), RangeError);",
      "assert.throws(() => paginate([1], 1, 1.5), RangeError);"),
    demoFiles: {
      "src/normalize.cjs": lines("function normalizePage(page, totalPages) {",
        "  return Math.max(1, Math.min(page, totalPages));", "}", "module.exports = { normalizePage };"),
      "src/page.cjs": lines("const { normalizePage } = require(\"./normalize.cjs\");",
        "function paginate(items, page, size) {",
        "  if (!Number.isInteger(page) || !Number.isInteger(size) || size < 1) throw new RangeError();",
        "  const totalPages = Math.ceil(items.length / size);",
        "  const current = normalizePage(page, totalPages);",
        "  return { items: items.slice((current - 1) * size, current * size), page: current, totalPages };",
        "}", "module.exports = { paginate };"),
    },
  },
  {
    id: "slug-tests",
    prompt: "Fix slugify in src/slug.cjs so runs of non-ASCII-alphanumeric characters become one hyphen and leading/trailing hyphens are removed. Add regression tests in test/slug.test.cjs using node:test. Run node check.cjs.",
    files: {
      "src/slug.cjs": slug,
      "src/AGENTS.md": "Keep CommonJS exports and follow the existing function signature.\n",
      ".agents/skills/node-tests/SKILL.md": lines("---", "name: Node Tests",
        "description: Write regression tests using node:test.", "triggers: regression, tests", "---",
        "Use node:test and node:assert/strict. Include boundary cases."),
      "check.cjs": lines("const assert = require(\"node:assert/strict\");",
        "const { slugify } = require(\"./src/slug.cjs\");", "assert.equal(slugify(\"Hello\"), \"hello\");"),
    },
    verify: lines("const assert = require(\"node:assert/strict\");",
      "const { spawnSync } = require(\"node:child_process\");",
      "const fs = require(\"node:fs\"), os = require(\"node:os\"), path = require(\"node:path\");",
      "const { slugify } = require(\"./src/slug.cjs\");",
      "assert.equal(slugify(\"  Hello,  World! \"), \"hello-world\");",
      "assert.equal(slugify(\"A---B\"), \"a-b\"); assert.equal(slugify(\"!!!\"), \"\");",
      "const test = spawnSync(process.execPath, [\"--test\", \"test/slug.test.cjs\"], { encoding: \"utf8\", timeout: 10000 });",
      "assert.equal(test.status, 0, test.stderr || test.stdout);",
      "const dir = fs.mkdtempSync(path.join(os.tmpdir(), \"gizmo-slug-mutation-\"));",
      "try {",
      "  fs.mkdirSync(path.join(dir, \"src\")); fs.mkdirSync(path.join(dir, \"test\"));",
      "  fs.copyFileSync(\"test/slug.test.cjs\", path.join(dir, \"test/slug.test.cjs\"));",
      "  fs.writeFileSync(path.join(dir, \"src/slug.cjs\"), 'module.exports = { slugify: text => String(text).toLowerCase().replace(/ /g, \"-\") };');",
      "  const mutant = spawnSync(process.execPath, [\"--test\", \"test/slug.test.cjs\"], { cwd: dir, timeout: 10000 });",
      "  assert.notEqual(mutant.status, 0, \"Regression tests should catch the original bug\");",
      "} finally { fs.rmSync(dir, { recursive: true, force: true }); }"),
    demoFiles: { "src/slug.cjs": slugFixed, "test/slug.test.cjs": slugTest },
  },
];

module.exports = { suite: "coding-v1", tasks };
