import fs from "node:fs";
import path from "node:path";

const rootDir = path.resolve(import.meta.dirname, "..");
const outDir = path.join(rootDir, "public", "fonts");

fs.mkdirSync(outDir, { recursive: true });

const copies: Array<{ pkg: string; files: string[] }> = [
  {
    pkg: "@fontsource/ibm-plex-sans",
    files: [
      "ibm-plex-sans-latin-400-normal.woff2",
      "ibm-plex-sans-latin-500-normal.woff2",
      "ibm-plex-sans-latin-600-normal.woff2",
      "ibm-plex-sans-latin-700-normal.woff2",
      "ibm-plex-sans-latin-ext-400-normal.woff2",
      "ibm-plex-sans-latin-ext-500-normal.woff2",
      "ibm-plex-sans-latin-ext-600-normal.woff2",
      "ibm-plex-sans-latin-ext-700-normal.woff2",
    ],
  },
  {
    pkg: "@fontsource/ibm-plex-mono",
    files: [
      "ibm-plex-mono-latin-400-normal.woff2",
      "ibm-plex-mono-latin-500-normal.woff2",
      "ibm-plex-mono-latin-600-normal.woff2",
      "ibm-plex-mono-latin-ext-400-normal.woff2",
      "ibm-plex-mono-latin-ext-500-normal.woff2",
      "ibm-plex-mono-latin-ext-600-normal.woff2",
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
