import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export const AUDIT_VIEWPORTS = Object.freeze({
  compact: Object.freeze({ width: 1024, height: 768 }),
  default: Object.freeze({ width: 1440, height: 900 }),
  expanded: Object.freeze({ width: 1920, height: 1080 }),
});

export async function sha256File(file) {
  const bytes = await readFile(file);
  return Object.freeze({
    bytes: bytes.byteLength,
    sha256: createHash("sha256").update(bytes).digest("hex"),
  });
}

export class UiInteractionReport {
  constructor({ outputDirectory, runId, commitSha }) {
    this.outputDirectory = path.resolve(outputDirectory);
    this.runId = runId;
    this.report = {
      schemaVersion: 1,
      runId,
      timestamp: new Date().toISOString(),
      commitSha,
      scenarios: [],
      screenshots: [],
      clients: {},
      console: {},
      persistenceComparison: {},
      cleanup: {},
      summary: {},
    };
  }

  async initialize() {
    await mkdir(this.outputDirectory, { recursive: true });
    await mkdir(path.join(this.outputDirectory, "screenshots"), { recursive: true });
  }

  async scenario(id, operation) {
    const startedAt = new Date().toISOString();
    try {
      const evidence = await operation();
      this.report.scenarios.push({ id, passed: true, startedAt, completedAt: new Date().toISOString(), evidence });
      return evidence;
    } catch (error) {
      this.report.scenarios.push({
        id,
        passed: false,
        startedAt,
        completedAt: new Date().toISOString(),
        error: error instanceof Error ? error.stack ?? error.message : String(error),
      });
      return undefined;
    }
  }

  async addScreenshot({ absolutePath, surface, client, viewport, theme }) {
    const digest = await sha256File(absolutePath);
    const relativePath = path.relative(this.outputDirectory, absolutePath).replaceAll("\\", "/");
    const entry = {
      file: relativePath,
      surface,
      client,
      viewport,
      theme,
      width: AUDIT_VIEWPORTS[viewport].width,
      height: AUDIT_VIEWPORTS[viewport].height,
      ...digest,
    };
    this.report.screenshots.push(entry);
    return entry;
  }

  async finish() {
    const failed = this.report.scenarios.filter((scenario) => !scenario.passed);
    this.report.summary = {
      scenarios: this.report.scenarios.length,
      passed: this.report.scenarios.length - failed.length,
      failed: failed.length,
      screenshots: this.report.screenshots.length,
      exactMatrix: this.report.screenshots.length === 36,
    };
    const manifest = {
      schemaVersion: 1,
      runId: this.runId,
      generatedAt: new Date().toISOString(),
      screenshots: this.report.screenshots,
    };
    await writeFile(path.join(this.outputDirectory, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await writeFile(path.join(this.outputDirectory, "interaction-audit.json"), `${JSON.stringify(this.report, null, 2)}\n`);
    return Object.freeze({ report: this.report, ok: failed.length === 0 && this.report.screenshots.length === 36 });
  }
}

export function archiveEvidence(outputDirectory) {
  const source = path.resolve(outputDirectory);
  const zip = `${source}.zip`;
  if (process.platform === "win32") {
    const sourceLiteral = source.replaceAll("'", "''");
    const zipLiteral = zip.replaceAll("'", "''");
    execFileSync("powershell.exe", [
      "-NoProfile",
      "-Command",
      `Compress-Archive -Path '${sourceLiteral}\\*' -DestinationPath '${zipLiteral}' -Force`,
    ], { stdio: "inherit" });
  } else {
    execFileSync("zip", ["-qr", zip, "."], { cwd: source, stdio: "inherit" });
  }
  return zip;
}
