// Reads the action's inputs, packages the plugin, and sets the action's outputs.
import { appendFileSync } from "node:fs";
import { packagePlugin } from "./package-plugin.js";

const input = (name) => (process.env[`INPUT_${name.toUpperCase()}`] ?? "").trim();
// GitHub reads one command per line, so a message's own line breaks have to be escaped.
const annotate = (level, message) =>
  console.log(`::${level}::${message.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A")}`);

try {
  const { warnings, packaged, ...outputs } = packagePlugin({
    workspace: process.env.GITHUB_WORKSPACE || process.cwd(),
    path: input("path"),
    files: input("files").split("\n").map((line) => line.trim()).filter(Boolean),
    outputDir: input("output-dir"),
    fileName: input("file-name"),
  });
  for (const warning of warnings) annotate("warning", warning);
  console.log(`Packaged ${outputs.file}:\n${packaged.map((file) => `  ${file}`).join("\n")}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(outputs).map(([name, value]) => `${name}=${value}\n`).join(""));
  }
} catch (error) {
  annotate("error", error.message);
  process.exitCode = 1;
}
