// Chooses a plugin's files, checks that none it refers to is missing, and writes the package.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, matchesGlob, posix, relative, resolve, sep } from "node:path";
import { zip } from "./zip.js";

const EXTENSION = ".physcadplugin";
const fail = (message) => { throw new Error(message); };
const clean = (path) => posix.normalize(path.replaceAll("\\", "/"));
const matches = (file, patterns) => patterns.some((pattern) => file === clean(pattern) || matchesGlob(file, clean(pattern)));

/** Every file under a folder, relative to it and with forward slashes. Links are listed apart: they aren't followed. */
function list(root) {
  const files = [], links = [];
  const walk = (folder) => {
    for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      const path = posix.join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isSymbolicLink()) links.push(path);
      else if (entry.isFile() && !path.endsWith(EXTENSION)) files.push(path);
    }
  };
  walk("");
  return { files, links };
}

function readManifest(root) {
  let text;
  try {
    text = readFileSync(join(root, "plugin.json"), "utf8");
  } catch {
    fail(`There is no plugin.json in ${root}`);
  }
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch (error) {
    fail(`plugin.json is not valid JSON: ${error.message}`);
  }
  for (const key of ["id", "version", "main"]) {
    if (typeof manifest?.[key] !== "string" || !manifest[key]) fail(`plugin.json has no "${key}"`);
  }
  // Both go in the package's file name.
  for (const key of ["id", "version"]) {
    if (!/^[\w.+-]+$/.test(manifest[key])) fail(`plugin.json's "${key}" has characters that can't be used: ${manifest[key]}`);
  }
  return manifest;
}

/** The files plugin.json names, as [where it names it, path]. */
function namedInManifest({ main, icon, iconDark, ui = [], features = [] }) {
  return [
    ["main", main], ["icon", icon], ["iconDark", iconDark],
    ...ui.map(({ html }, i) => [`ui[${i}].html`, html]),
    ...features.map(({ build }, i) => [`features[${i}].build`, build]),
  ].filter(([, path]) => path);
}

/** The files a page loads with src, or with a <link>'s href, relative to the plugin's folder. */
function namedInPage(page, html) {
  const text = html.replace(/<!--[\s\S]*?-->/g, "");
  const tags = /<(?:script|img|source|link)\b[^>]*?\s(?:src|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
  return [...text.matchAll(tags)]
    .map(([, double, single, bare]) => (double ?? single ?? bare).trim().split(/[?#]/, 1)[0])
    .filter((url) => url && !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(url))
    .map((url) => url.startsWith("/") ? clean(url.slice(1)) : posix.join(posix.dirname(page), clean(url)));
}

export function packagePlugin({ workspace, path = ".", files: patterns = [], outputDir = "dist", fileName = "" }) {
  const root = resolve(workspace, path);
  const manifest = readManifest(root);
  const { id, version, devIgnore = [] } = manifest;
  const { files, links } = list(root);

  const chosen = (file) => patterns.length
    ? matches(file, patterns)
    : !file.split("/").some((part) => part.startsWith(".")) && !matches(file, devIgnore);
  const packaged = files.filter(chosen).sort();
  const problems = patterns.filter((pattern) => !files.some((file) => matches(file, [pattern])))
    .map((pattern) => `"${pattern}" in files matches no file`);

  const missing = (file) => !packaged.includes(file);
  if (missing("plugin.json")) problems.push("plugin.json is not among the packaged files");
  for (const [where, file] of namedInManifest(manifest)) {
    if (missing(clean(file))) problems.push(`plugin.json's ${where} is not among the packaged files: ${file}`);
  }
  const pages = new Set((manifest.ui ?? []).map(({ html }) => html && clean(html)).filter((page) => page && !missing(page)));
  for (const page of pages) {
    for (const file of namedInPage(page, readFileSync(join(root, page), "utf8"))) {
      if (missing(file)) problems.push(`${page} loads a file that is not among the packaged files: ${file}`);
    }
  }
  if (problems.length) fail(`Can't package ${id}:\n- ${problems.join("\n- ")}`);

  let name = fileName.replaceAll("{version}", version) || `${id.split(".").at(-1)}-${version}`;
  if (!name.endsWith(EXTENSION)) name += EXTENSION;
  if (/[\\/:*?"<>|\x00-\x1f]/.test(name)) fail(`file-name must be a file name without a folder, not "${name}"`);

  const folder = resolve(workspace, outputDir);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), zip(packaged.map((file) => ({ name: file, data: readFileSync(join(root, file)) }))));
  return {
    file: relative(workspace, join(folder, name)).split(sep).join("/"),
    "file-name": name,
    id,
    version,
    packaged,
    warnings: links.filter(chosen).map((link) => `${link} is a symbolic link, so it is not packaged`),
  };
}
