import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32, inflateRawSync } from "node:zlib";
import { packagePlugin } from "../package-plugin.js";

const MANIFEST = {
  id: "com.example.my-plugin", version: "1.2.3", main: "main.js", icon: "icon.svg",
  ui: [{ id: "panel", title: "Panel", html: "panel.html" }],
  features: [{ kind: "part", title: "Part", build: "build.js" }],
  devIgnore: ["README.md", "src/**"],
};
const PLUGIN = {
  "plugin.json": JSON.stringify(MANIFEST), "main.js": "main", "build.js": "build", "icon.svg": "<svg/>", "panel.js": "panel",
  "panel.html": `<!-- <script src="old.js"></script> --><script src="panel.js"></script><img src="data:image/png;base64,AA==">`,
};
const CORE = ["build.js", "icon.svg", "main.js", "panel.html", "panel.js", "plugin.json"];

/** A workspace with these files (null: leave that one out), removed after the test. */
function workspace(t, files = {}) {
  const root = mkdtempSync(join(tmpdir(), "physcad-plugin-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries({ ...PLUGIN, ...files })) {
    if (text === null) continue;
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

/** A zip's files as { name: text }, read through its directory. */
function unzip(bytes) {
  const files = {}, end = bytes.length - 22;
  let at = bytes.readUInt32LE(end + 16);
  for (let n = bytes.readUInt16LE(end + 10); n > 0; n--) {
    const length = bytes.readUInt16LE(at + 28), start = bytes.readUInt32LE(at + 42);
    const body = start + 30 + bytes.readUInt16LE(start + 26);
    const data = inflateRawSync(bytes.subarray(body, body + bytes.readUInt32LE(at + 20)));
    assert.equal(crc32(data), bytes.readUInt32LE(at + 16));
    files[bytes.toString("utf8", at + 46, at + 46 + length)] = data.toString();
    at += 46 + length;
  }
  return files;
}

test("packages the plugin and leaves out what isn't part of it", (t) => {
  const root = workspace(t, {
    "data/größe.json": "{}", "README.md": "x", "src/main.ts": "x", ".github/workflows/ci.yml": "x", ".env": "x",
    "node_modules/a/index.js": "x", "dist/old.physcadplugin": "x",
  });
  const result = packagePlugin({ workspace: root });
  assert.equal(result.file, "dist/my-plugin-1.2.3.physcadplugin");
  assert.equal(result.version, "1.2.3");
  const files = unzip(readFileSync(join(root, result.file)));
  assert.deepEqual(Object.keys(files), [...CORE, "data/größe.json"].sort());
  assert.equal(files["main.js"], "main");
});

test("packages the same files to the same bytes", (t) => {
  const [a, b] = [workspace(t), workspace(t)].map((root) => readFileSync(join(root, packagePlugin({ workspace: root }).file)));
  assert.deepEqual(a, b);
});

test("packages only the files listed, also ones devIgnore leaves out", (t) => {
  const root = workspace(t, { "notes.txt": "x", "README.md": "x" });
  assert.deepEqual(packagePlugin({ workspace: root, files: ["*.js", "./plugin.json", "panel.html", "icon.svg", "README.md"] }).packaged,
    ["README.md", ...CORE]);
});

test("packages a folder of the workspace under a chosen name", (t) => {
  const root = workspace(t, Object.fromEntries(Object.entries(PLUGIN).map(([name, text]) => [`plugins/a/${name}`, text])));
  const result = packagePlugin({ workspace: root, path: "plugins/a", outputDir: "out", fileName: "frames-{version}" });
  assert.equal(result.file, "out/frames-1.2.3.physcadplugin");
  assert.deepEqual(result.packaged, CORE);
});

for (const [name, files, options, message] of [
  ["there is no plugin.json", { "plugin.json": null }, {}, /no plugin\.json/],
  ["plugin.json isn't JSON", { "plugin.json": "{" }, {}, /not valid JSON/],
  ["plugin.json has no version", { "plugin.json": `{"id":"a","main":"main.js"}` }, {}, /no "version"/],
  ["a file plugin.json names is missing", { "build.js": null }, {}, /features\[0\]\.build .*build\.js/],
  ["a file a panel loads is missing", { "panel.js": null }, {}, /panel\.html loads .*panel\.js/],
  ["a needed file isn't listed", {}, { files: ["plugin.json"] }, /main\.js/],
  ["a listed file doesn't exist", {}, { files: ["*", "data.json"] }, /"data\.json" in files matches no file/],
  ["the file name has a folder", {}, { fileName: "../a" }, /without a folder/],
]) {
  test(`fails when ${name}`, (t) => {
    assert.throws(() => packagePlugin({ workspace: workspace(t, files), ...options }), message);
  });
}

test("the action reads its inputs and sets its outputs", (t) => {
  const root = workspace(t), output = join(root, "output");
  const run = (files) => spawnSync(process.execPath, [fileURLToPath(new URL("../index.js", import.meta.url))], {
    encoding: "utf8",
    env: { ...process.env, GITHUB_WORKSPACE: root, GITHUB_OUTPUT: output, INPUT_PATH: ".", INPUT_FILES: files,
      "INPUT_OUTPUT-DIR": "dist", "INPUT_FILE-NAME": "" },
  });
  assert.equal(run("").status, 0);
  assert.equal(readFileSync(output, "utf8"),
    "file=dist/my-plugin-1.2.3.physcadplugin\nfile-name=my-plugin-1.2.3.physcadplugin\nid=com.example.my-plugin\nversion=1.2.3\n");
  const failed = run("plugin.json\nmain.js");
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /^::error::Can't package com\.example\.my-plugin:%0A- /m);
});
