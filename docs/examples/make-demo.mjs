// Generates small text fixtures, NOT real DMG or ZIP files. Run from the source checkout:
// node docs/examples/make-demo.mjs ./demo-good
// node docs/examples/make-demo.mjs ./demo-stale --stale
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [out, mode, ...surplus] = process.argv.slice(2);
if (!out || (mode && mode !== "--stale") || surplus.length) {
  console.error("Usage: node docs/examples/make-demo.mjs NEW_FOLDER [--stale]");
  process.exitCode = 2;
} else {
  const name = "Orbit-1.2.3-mac.zip";
  const before = Buffer.from("ReleaseDoctor fixture A\n");
  const after = Buffer.from("ReleaseDoctor fixture B\n"); // same size as before
  const sha512 = createHash("sha512").update(before).digest("base64");
  const manifest = [
    "version: 1.2.3",
    "files:",
    "  - url: " + name,
    "    sha512: " + sha512,
    "    size: " + before.length,
    "path: " + name,
    "sha512: " + sha512,
    "releaseDate: '2026-01-01T00:00:00.000Z'",
    "",
  ].join("\n");
  try {
    await mkdir(out); // existing folders are never changed, even when empty
    await writeFile(join(out, name), mode ? after : before, { flag: "wx" });
    await writeFile(join(out, "latest-mac.yml"), manifest, { flag: "wx" });
    console.log(`${out}: created 2 synthetic files (${mode ? "stale digest" : "matching digest"}).`);
  } catch (error) {
    console.error(`Could not create the fixture: ${error.message}`);
    process.exitCode = 2;
  }
}
