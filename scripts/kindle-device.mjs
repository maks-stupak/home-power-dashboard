import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
const dir = process.argv[2];
if (!dir) throw Error("Supply a new output directory");
const read = async (p) => (await readFile(p, "utf8")).replaceAll("\r", "");
const check = await read("kindle/device/HomePower-Check.sh");
const platform = await read("web/kindle/platform.js");
const screen = (await read("kindle/device/screen.sh.in")).replace(
  "__PLATFORM__",
  () => platform,
);

await mkdir(dir, { recursive: true });
await writeFile(join(dir, "HomePower-Check.sh"), check, { flag: "wx" });
await writeFile(join(dir, "HomePower-Screen.sh"), screen, { flag: "wx" });
