// Bundles the plugin (src/plugin.js and its dependencies) into one file in the .sdPlugin folder.
import commonjs from "@rollup/plugin-commonjs";
import json from "@rollup/plugin-json";
import nodeResolve from "@rollup/plugin-node-resolve";
import { mkdirSync } from "node:fs";

const sdPlugin = "com.hundredacres.slippidock.sdPlugin";

export default {
  input: "src/plugin.js",
  output: { file: `${sdPlugin}/bin/plugin.js`, format: "es", sourcemap: true },
  plugins: [
    nodeResolve({ browser: false, exportConditions: ["node"], preferBuiltins: true }),
    commonjs(),
    json(),
    // The SDK writes its logs into the plugin's folder and can't make that folder itself
    // through the link `streamdeck link` makes (it crashes on start), so the build makes it.
    { name: "logs-folder", writeBundle() { mkdirSync(`${sdPlugin}/logs`, { recursive: true }); } },
    { name: "emit-module-package-file", generateBundle() { this.emitFile({ fileName: "package.json", source: `{ "type": "module" }`, type: "asset" }); } },
  ],
};
