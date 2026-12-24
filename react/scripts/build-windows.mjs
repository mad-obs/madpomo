/* Builds the Windows installer: `npm run build:windows`.
   The result is in src-tauri/target/release/bundle/nsis. */
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { writeLicenses } from "./licenses.mjs";

const react = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tauri = join(react, "src-tauri");

writeLicenses(tauri, react);

/* The compiler writes the path of every source file into the program, user
   name included. These rename the two folders they come from. Separated by
   \x1f because the paths have spaces. */
const flags = [
  "--remap-path-prefix=" + homedir() + "=home",
  "--remap-path-prefix=" + resolve(react, "..") + "=madpomo",
  "-Clink-arg=/PDBALTPATH:madpomo.pdb"
];

const cli = join(react, "node_modules", "@tauri-apps", "cli", "tauri.js");
const result = spawnSync(process.execPath, [cli, "build", "--ci", ...process.argv.slice(2), "--", "--locked"], {
  cwd: react,
  stdio: "inherit",
  env: { ...process.env, CARGO_ENCODED_RUSTFLAGS: flags.join("\x1f") }
});

process.exit(result.status ?? 1);
