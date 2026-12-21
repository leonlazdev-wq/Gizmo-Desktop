import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { writeFile, editFile, multiEdit, revertFile, executeWorkspaceTool } = require("../electron/workspace-tools");

function fixture(content) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "gizmo-snippet-"));
  const file = path.join(root, "file.txt");
  fs.writeFileSync(file, content);
  return { root, read: () => fs.readFileSync(file, "utf8"), cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test("edits preserve CRLF when a model supplies LF snippets and replacements", () => {
  const original = "start\r\n  old line\r\n  next line\r\nend\r\n";
  const { root, read, cleanup } = fixture(original);
  try {
    editFile(root, "file.txt", "  old line\n  next line", "  new line\n  another line");
    assert.equal(read(), "start\r\n  new line\r\n  another line\r\nend\r\n");
    revertFile(root, "file.txt");
    assert.equal(read(), original);
  } finally { cleanup(); }
});

test("ambiguous targets require an explicit occurrence or replace_all", async () => {
  const { root, read, cleanup } = fixture("one\nrepeat\nrepeat\n");
  try {
    assert.throws(() => editFile(root, "file.txt", "repeat", "changed"), /matches 2 times.*lines 2, 3/);
    assert.equal(read(), "one\nrepeat\nrepeat\n");
    const result = await executeWorkspaceTool("edit_file", {
      path: "file.txt", target: "repeat", replacement: "changed", occurrence: 2,
    }, root);
    assert.equal(result.result.occurrencesReplaced, 1);
    assert.equal(read(), "one\nrepeat\nchanged\n");
    assert.throws(() => editFile(root, "file.txt", "repeat", "x", { occurrence: 2 }), /found 1/);
    assert.throws(() => editFile(root, "file.txt", "repeat", "x", { occurrence: 0 }), /positive integer/);
  } finally { cleanup(); }
});

test("multi-edit rejects ambiguous or missing replacements without partial writes", () => {
  const original = "first\nrepeat\nrepeat\n";
  const { root, read, cleanup } = fixture(original);
  try {
    assert.throws(() => multiEdit(root, "file.txt", [
      { target: "first", replacement: "changed" }, { target: "repeat", replacement: "x" },
    ]), /no changes written.*matches 2 times/);
    assert.equal(read(), original);
    assert.throws(() => editFile(root, "file.txt", "first"), /replacement string/);
    assert.equal(read(), original);
    multiEdit(root, "file.txt", [{ target: "repeat", replacement: "x", replace_all: true }]);
    assert.equal(read(), "first\nx\nx\n");
  } finally { cleanup(); }
});

test("undo follows revision order and preserves changes made outside Gizmo", () => {
  const { root, read, cleanup } = fixture("one\n");
  try {
    const first = editFile(root, "file.txt", "one", "two");
    const second = editFile(root, "file.txt", "two", "three");
    assert.throws(() => revertFile(root, "file.txt", first.revision), /newer edit/);
    assert.equal(read(), "three\n");
    fs.writeFileSync(path.join(root, "file.txt"), "three plus a user edit\n");
    assert.throws(() => revertFile(root, "file.txt", second.revision), /changed since/);
    assert.equal(read(), "three plus a user edit\n");
    fs.writeFileSync(path.join(root, "file.txt"), "three\n");
    revertFile(root, "file.txt", second.revision);
    assert.equal(read(), "two\n");
    revertFile(root, "file.txt", first.revision);
    assert.equal(read(), "one\n");
    assert.throws(() => revertFile(root, "file.txt"), /No recent edit backup/);
  } finally { cleanup(); }
});

test("undo history is bounded per file", () => {
  const { root, read, cleanup } = fixture("0\n");
  try {
    const revisions = [];
    for (let i = 1; i <= 22; i++) revisions.push(writeFile(root, "file.txt", `${i}\n`).revision);
    for (let i = 21; i >= 2; i--) revertFile(root, "file.txt", revisions[i]);
    assert.equal(read(), "2\n");
    assert.throws(() => revertFile(root, "file.txt", revisions[1]), /No recent edit backup/);
  } finally { cleanup(); }
});
