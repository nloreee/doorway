import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const outDir = path.join(rootDir, "public", "fonts");

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const copies: Array<{ pkg: string; files: string[] }> = [
  {
    pkg: "@fontsource/plus-jakarta-sans",
    files: [
      "plus-jakarta-sans-latin-400-normal.woff2",
      "plus-jakarta-sans-latin-500-normal.woff2",
      "plus-jakarta-sans-latin-600-normal.woff2",
      "plus-jakarta-sans-latin-700-normal.woff2",
      "plus-jakarta-sans-latin-ext-400-normal.woff2",
      "plus-jakarta-sans-latin-ext-500-normal.woff2",
      "plus-jakarta-sans-latin-ext-600-normal.woff2",
      "plus-jakarta-sans-latin-ext-700-normal.woff2",
    ],
  },
  {
    pkg: "@fontsource/jetbrains-mono",
    files: [
      "jetbrains-mono-latin-400-normal.woff2",
      "jetbrains-mono-latin-500-normal.woff2",
      "jetbrains-mono-latin-600-normal.woff2",
      "jetbrains-mono-latin-ext-400-normal.woff2",
      "jetbrains-mono-latin-ext-500-normal.woff2",
      "jetbrains-mono-latin-ext-600-normal.woff2",
    ],
  },
];

let copied = 0;
for (const entry of copies) {
  const srcBase = path.join(rootDir, "node_modules", entry.pkg, "files");
  for (const file of entry.files) {
    const src = path.join(srcBase, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(outDir, file));
      copied++;
    }
  }
}

console.log(`Copied ${copied} self-hosted font files to public/fonts.`);
