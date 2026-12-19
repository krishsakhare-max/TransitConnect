import { execFile } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, "..");

const SOURCES = [
  {
    name: "BMTC Bengaluru Bus",
    url: "https://github.com/Vonter/bmtc-gtfs/raw/refs/heads/main/gtfs/bmtc.zip",
    targetDir: join(rootDir, "public", "bmtc-gtfs"),
  },
  {
    name: "Namma Metro (BMRCL)",
    url: "https://raw.githubusercontent.com/Vonter/bmrcl-gtfs/main/gtfs/bmrcl.zip",
    targetDir: join(rootDir, "public", "bmrcl-gtfs"),
  },
  {
    name: "Ahmedabad AMTS + Janmarg BRTS",
    url: "https://raw.githubusercontent.com/croyla/amd-gtfs/main/gtfs_compat.zip",
    targetDir: join(rootDir, "public", "ahmedabad-gtfs"),
  },
  {
    name: "Ahmedabad Metro (GMRC)",
    url: "https://raw.githubusercontent.com/reclaimchennai/India_GTFS/main/gujarat/ahmedabad/metro.zip",
    targetDir: join(rootDir, "public", "ahmedabad-metro-gtfs"),
  },
];

for (const source of SOURCES) {
  console.info(`Fetching ${source.name} from ${source.url}...`);
  const response = await fetch(source.url);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${source.name}: HTTP ${response.status}`);
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  const zipPath = `${source.targetDir}.tmp.zip`;
  await mkdir(source.targetDir, { recursive: true });
  await writeFile(zipPath, buffer);
  await execFileAsync("tar", ["-xf", zipPath, "-C", source.targetDir]);
  await rm(zipPath, { force: true });
  console.info(`Updated ${source.targetDir}`);
}
