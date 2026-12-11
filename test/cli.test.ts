import { spawn, spawnSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, isolateHome, read, tempDir, write } from "./helpers.js";

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "dist", "cli.js");
let root: string;

function run(args: string[], env: Record<string, string> = {}, cwd = root) {
  const base: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1" };
  // Windows spells it Path; drop every spelling before overriding.
  if (env.PATH) for (const k of Object.keys(base)) if (k.toUpperCase() === "PATH") delete base[k];
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    env: { ...base, ...env },
    encoding: "utf8",
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

beforeEach(() => {
  isolateHome();
  root = tempDir();
});
afterEach(() => cleanup());

describe("cli (built dist/cli.js)", () => {
  it("has a build to test", () => {
    expect(existsSync(CLI), "run `npm run build` first").toBe(true);
  });

  it("snap, list, diff, undo --yes end to end", () => {
    write(root, "main.py", "print(1)\n");
    expect(run(["snap", "-m", "before agent"]).code).toBe(0);
    write(root, "main.py", "print(2)\n");
    write(root, "added.py", "x = 1\n");

    const list = JSON.parse(run(["list", "--json"]).stdout);
    expect(list).toHaveLength(1);
    expect(list[0].label).toBe("before agent");

    const diff = run(["diff"]);
    expect(diff.stdout).toContain("-print(1)");
    expect(diff.stdout).toContain("+print(2)");

    const dry = run(["undo", "--dry-run"]);
    expect(dry.stdout).toContain("delete   added.py");
    expect(read(root, "main.py")).toBe("print(2)\n");

    const undo = run(["undo", "--yes"]);
    expect(undo.code).toBe(0);
    expect(read(root, "main.py")).toBe("print(1)\n");
    expect(existsSync(path.join(root, "added.py"))).toBe(false);
    expect(undo.stdout).toMatch(/snap-back restore [0-9a-f]{8}/);
  });

  it("rejects an invalid snapshot limit and keeps --all explicit", () => {
    write(root, "notes.txt", "first");
    expect(run(["snap"]).code).toBe(0);
    write(root, "notes.txt", "second");
    expect(run(["snap"]).code).toBe(0);
    for (const limit of ["0", "1.5", "invalid"]) {
      const result = run(["list", "--limit", limit, "--json"]);
      expect(result.code).toBe(2);
      expect(result.stdout).toBe("");
      expect(result.stderr).toContain("--limit must be a positive whole number");
    }
    expect(JSON.parse(run(["list", "--limit", "1", "--json"]).stdout)).toHaveLength(1);
    expect(JSON.parse(run(["list", "--all", "--json"]).stdout)).toHaveLength(2);
  });

  it("rejects an invalid wrap interval before starting the command", () => {
    for (const interval of ["-2", "invalid", "2147484"]) {
      const result = run(["wrap", `--interval=${interval}`, "--", process.execPath, "-e", "process.exit(45)"]);
      expect(result.code).toBe(2);
      expect(result.stderr).toContain("--interval must be a number");
    }
    expect(JSON.parse(run(["list", "--json"]).stdout)).toHaveLength(0);
  });

  it("reports a card error separately after a successful undo", () => {
    write(root, "a.txt", "before");
    expect(run(["snap"]).code).toBe(0);
    write(root, "a.txt", "after");
    const result = run(["undo", "--yes", "--card", path.join("a.txt", "preview")]);
    expect(result.code).toBe(0);
    expect(result.stderr).toContain("could not write the optional card");
    expect(result.stdout).toContain("snap-back restore");
    expect(read(root, "a.txt")).toBe("before");
  });

  it("refuses to restore without confirmation when not interactive", () => {
    write(root, "a.txt", "1");
    run(["snap"]);
    write(root, "a.txt", "2");
    const r = run(["undo"]);
    expect(r.code).toBe(1);
    expect(read(root, "a.txt")).toBe("2");
  });

  it("restore <id> -- <paths> restores only those paths", () => {
    write(root, "a file.txt", "root");
    write(root, "nested/a file.txt", "a1");
    write(root, "nested/b.txt", "b1");
    run(["snap"]);
    const id = JSON.parse(run(["list", "--json"]).stdout)[0].id;
    write(root, "a file.txt", "new root");
    write(root, "nested/a file.txt", "a2");
    write(root, "nested/b.txt", "b2");
    const cwd = path.join(root, "nested");
    const preview = run(["restore", id, "--dry-run", "--", "a file.txt"], {}, cwd);
    expect(preview.stdout).toContain("nested/a file.txt");
    expect(read(root, "nested/a file.txt")).toBe("a2");
    const r = run(["restore", id, "--yes", "--", "a file.txt"], {}, cwd);
    expect(r.code).toBe(0);
    expect(read(root, "a file.txt")).toBe("new root");
    expect(read(root, "nested/a file.txt")).toBe("a1");
    expect(read(root, "nested/b.txt")).toBe("b2");
  });

  it("wrap runs the command and exits with its exit code", () => {
    write(root, "a.txt", "1");
    const r = run(["wrap", "--interval", "0", "--", process.execPath, "-e", "require('fs').writeFileSync('a.txt','2');process.exit(4)"]);
    expect(r.code).toBe(4);
    expect(r.stderr).toContain("changed 1 file");
    expect(read(root, "a.txt")).toBe("2");
  });

  it("the hook command never fails and prints nothing to stdout", () => {
    const r = spawnSync(process.execPath, [CLI, "hook", "claude"], {
      cwd: root,
      input: "this is not json",
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
      encoding: "utf8",
    });
    expect(r.status).toBe(0);
    expect(r.stdout).toBe("");
  });

  it("hooks install writes settings.local.json by default, and status and uninstall cover both files", () => {
    const install = run(["hooks", "install", "--command", "snap-back"]);
    expect(install.code).toBe(0);
    expect(install.stdout).toContain("settings.local.json");
    expect(install.stderr).not.toContain("Warning");
    expect(existsSync(path.join(root, ".claude", "settings.local.json"))).toBe(true);
    expect(existsSync(path.join(root, ".claude", "settings.json"))).toBe(false);

    expect(run(["hooks", "install", "--shared", "--command", "snap-back"]).code).toBe(0);
    const status = run(["hooks", "status"]);
    expect(status.stdout).toContain("Claude Code hooks in .claude/settings.local.json: installed");
    expect(status.stdout).toContain("Claude Code hooks in .claude/settings.json: installed");

    const un = run(["hooks", "uninstall"]);
    expect(un.code).toBe(0);
    expect(un.stdout.match(/Removed 3 snap-back hook\(s\)/g)).toHaveLength(2);
    expect(run(["hooks", "status"]).stdout).not.toMatch(/: installed/);
  });

  it("hooks install --shared warns when the command contains a machine-specific path", () => {
    const r = run(["hooks", "install", "--shared", "--command", `node ${CLI.split(path.sep).join("/")}`]);
    expect(r.code).toBe(0);
    expect(existsSync(path.join(root, ".claude", "settings.json"))).toBe(true);
    expect(r.stderr).toContain("Warning: the hook command contains a path that exists only on this machine");
    expect(r.stderr).toContain("npm install -g @abelo9996/snap-back");
  });

  it("hooks install rejects --shared together with --local", () => {
    const r = run(["hooks", "install", "--shared", "--local"]);
    expect(r.code).toBe(1);
    expect(existsSync(path.join(root, ".claude"))).toBe(false);
  });

  it("undo with no snapshots says how to get protected next time", () => {
    write(root, "a.txt", "1");
    const r = run(["undo"]);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("no snapshots");
    expect(r.stderr).toContain("snap-back wrap -- <agent>");
  });

  it("a second undo explains there is nothing older instead of redoing the agent's changes", () => {
    write(root, "a.txt", "before");
    run(["wrap", "--interval", "0", "--", process.execPath, "-e", "require('fs').writeFileSync('a.txt','agent')"]);
    expect(run(["undo", "--yes"]).code).toBe(0);
    expect(read(root, "a.txt")).toBe("before");
    const again = run(["undo", "--yes"]);
    expect(again.code).toBe(0);
    expect(again.stdout).toContain("Nothing older to undo");
    expect(again.stdout).toMatch(/To reverse that undo: snap-back restore [0-9a-f]{8}/);
    expect(read(root, "a.txt")).toBe("before");
  });

  it("list labels the change count column", () => {
    write(root, "a.txt", "1");
    run(["snap", "-m", "first"]);
    const r = run(["list"]);
    expect(r.stdout).toMatch(/KIND\s+CHANGED\s+LABEL/);
    expect(r.stdout).toContain("first");
  });

  it("exits quietly when the reader closes the pipe early", async () => {
    write(root, "big.txt", "line of text\n".repeat(40_000));
    run(["snap"]);
    write(root, "big.txt", "another line\n".repeat(40_000));
    const child = spawn(process.execPath, [CLI, "diff"], { cwd: root, env: { ...process.env, NO_COLOR: "1" } });
    let stderr = "";
    child.stderr.on("data", (d) => (stderr += d));
    child.stdout.once("data", () => child.stdout.destroy());
    const code = await new Promise<number | null>((r) => child.on("close", r));
    expect(stderr).not.toContain("EPIPE");
    expect(code).toBe(0);
  });

  it("explains a missing git and exits 2", () => {
    const r = run(["snap"], { PATH: tempDir("empty-path-") });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain("needs git");
  });

  it("bare invocation snapshots now and points to continuous coverage", () => {
    write(root, "a.txt", "1");
    const r = run([]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("saved a checkpoint");
    expect(r.stdout).toContain("snap-back wrap --");
    expect(r.stdout).toContain("snap-back watch");
    expect(JSON.parse(run(["list", "--json"]).stdout)).toHaveLength(1);
  });

  it("undo names a built-in directory it could not restore and how to rebuild it", () => {
    write(root, "package.json", "{}\n");
    write(root, "src/index.js", "v1\n");
    write(root, "node_modules/left-pad/index.js", "x".repeat(4096));
    run(["snap", "-m", "before agent"]);
    write(root, "src/index.js", "v2\n");
    rmSync(path.join(root, "node_modules"), { recursive: true, force: true });
    const r = run(["undo", "--yes"]);
    expect(r.code).toBe(0);
    expect(read(root, "src/index.js")).toBe("v1\n");
    expect(r.stdout).toContain("node_modules/");
    expect(r.stdout).toContain("was not stored");
    expect(r.stdout).toContain("npm install");
  });

  it("reports a missing skipped directory even when tracked files still match", () => {
    write(root, "package.json", "{}\n");
    write(root, "node_modules/example/index.js", "dependency");
    run(["snap"]);
    const id = JSON.parse(run(["list", "--json"]).stdout)[0].id;
    rmSync(path.join(root, "node_modules"), { recursive: true, force: true });
    const preview = run(["undo", "--dry-run"]);
    expect(preview.stdout).toContain("No recorded files to restore.");
    expect(preview.stdout).toContain("npm install");
    const selective = run(["restore", id, "--dry-run", "--", "package.json"]);
    expect(selective.stdout).not.toContain("node_modules");
    expect(existsSync(path.join(root, "node_modules"))).toBe(false);
  });

  it("names a deleted file over the recording limit in the restore preview", () => {
    const limit = { SNAP_BACK_MAX_FILE_MB: "0.001" };
    write(root, ".gitignore", "data/\n");
    write(root, "small.txt", "tracked");
    write(root, "data/big.bin", "a".repeat(2048));
    expect(run(["snap"], limit).code).toBe(0);
    const id = JSON.parse(run(["list", "--json"], limit).stdout)[0].id;
    rmSync(path.join(root, "data", "big.bin"));
    const preview = run(["restore", id, "--dry-run", "--", "data"], limit);
    expect(preview.stdout).toMatch(/data\/big\.bin \([^)]*\) was not stored/);
    expect(preview.stdout).toContain("For future checkpoints, raise SNAP_BACK_MAX_FILE_MB");
    expect(run(["restore", id, "--dry-run", "--", "small.txt"], limit).stdout)
      .not.toContain("big.bin");
  });

  it("writes a share card on undo when asked", () => {
    write(root, "a.txt", "1");
    run(["snap"]);
    write(root, "a.txt", "2");
    const r = run(["undo", "--yes", "--card"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("Card:");
    expect(existsSync(path.join(root, "snap-back-card.svg"))).toBe(true);
  });
});


it("rejects invalid pruning limits and preserves the snapshots", () => {
  write(root, "notes.txt", "first");
  expect(run(["snap"]).code).toBe(0);
  for (const option of ["--keep=unlimited", "--keep-days=-1", "--keep-days=1.5"]) {
    const result = run(["gc", option, "--yes"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("must be nonnegative whole numbers");
  }
  expect(JSON.parse(run(["list", "--json"]).stdout)).toHaveLength(1);
});
