/* Writes src-tauri/THIRD-PARTY-LICENSES.txt: every package that ends up in
   the Windows app, with the licence text it ships. */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const TARGET = "x86_64-pc-windows-msvc";
const RULE = "\n" + "=".repeat(78) + "\n";

/* These name their licence and ship no file with it. The first is under the
   same licence file as its sister package, which does have it. */
const MIT = (owner) => `MIT License

Copyright (c) ${owner}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const MISSING = {
  "alloc-stdlib": (find) => find("alloc-no-stdlib").texts,
  "webview2-com": () => [MIT("2021 Bill Avery")],
  "webview2-com-sys": () => [MIT("2021 Bill Avery")]
};

function licenceFiles(folder) {
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /^(licen[cs]e|copying|notice|copyright|unlicense)/i.test(entry.name))
    .map((entry) => readFileSync(join(folder, entry.name), "utf8").replace(/\r\n/g, "\n").trim())
    .filter(Boolean);
}

/* What is linked in. Build scripts and macros run on the computer that builds
   the app and are not part of it. */
function rustPackages(tauri) {
  const run = (args) => execFileSync("cargo", args, { cwd: tauri, encoding: "utf8", maxBuffer: 1 << 28 });
  const tree = run(["tree", "--locked", "--target", TARGET, "-e", "normal,no-proc-macro", "--prefix", "none"]);
  const used = new Set(tree.split("\n").map((line) => line.split(" ").slice(0, 2).join(" ").trim()));
  const { packages } = JSON.parse(run(["metadata", "--locked", "--format-version", "1", "--filter-platform", TARGET]));

  return packages
    .filter((pkg) => pkg.source && used.has(pkg.name + " v" + pkg.version))
    .map((pkg) => ({
      name: pkg.name + " " + pkg.version,
      licence: pkg.license || "see the text below",
      home: pkg.repository || "https://crates.io/crates/" + pkg.name,
      texts: licenceFiles(dirname(pkg.manifest_path))
    }));
}

function webPackages(react) {
  return ["react", "react-dom", "scheduler"].map((name) => {
    const folder = join(react, "node_modules", name);
    const pkg = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    return { name: name + " " + pkg.version, licence: pkg.license, home: pkg.homepage, texts: licenceFiles(folder) };
  });
}

export function writeLicenses(tauri, react) {
  const packages = [...webPackages(react), ...rustPackages(tauri)];
  const find = (name) => packages.find((pkg) => pkg.name.startsWith(name + " "));

  for (const pkg of packages) {
    if (pkg.texts.length) continue;
    const text = MISSING[pkg.name.split(" ")[0]];
    if (!text) throw new Error(pkg.name + " ships no licence file: add its text to MISSING");
    pkg.texts = text(find);
  }

  const byText = new Map();
  for (const pkg of packages) {
    for (const text of pkg.texts) byText.set(text, [...(byText.get(text) || []), pkg.name]);
  }

  const parts = [
    "Third-party software in the madpomo Windows app\n\n" +
      "madpomo itself is under the Apache License 2.0: see LICENSE.txt and NOTICE.txt.\n" +
      "The Space Mono font is under the SIL Open Font License: see SPACE-MONO-OFL.txt.\n" +
      "The app is written in Rust, whose standard library is under MIT or Apache-2.0.\n" +
      "The installer is made with NSIS (https://nsis.sourceforge.io), under the zlib licence.\n",
    "Packages\n\n" +
      packages
        .map((pkg) => pkg.name + "\n    " + pkg.licence + "\n    " + pkg.home)
        .join("\n"),
    ...[...byText].map(([text, names]) => "Used by: " + names.join(", ") + "\n\n" + text)
  ];

  const file = join(tauri, "THIRD-PARTY-LICENSES.txt");
  const content = parts.join(RULE + "\n") + "\n";
  if (!existsSync(file) || readFileSync(file, "utf8") !== content) writeFileSync(file, content);
  return packages;
}
