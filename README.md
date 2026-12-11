# snap-back

English | [简体中文](README.zh-CN.md)

File recovery CLI for coding agents. Preview and undo tracked or untracked changes from Claude Code, Codex and other local tools.

An agent overwrites your `.env`, deletes an untracked data file, or runs `rm -rf` through a shell command. Claude Code `/rewind` and Cursor checkpoints undo tracked edits the agent made with their own tools, but not files they never tracked and not side effects of shell commands. snap-back does. It snapshots the whole project, tracked, untracked and gitignored alike, before and during an agent's work, so one command brings it all back.

It works with any agent (Codex, Claude Code, OpenCode, Cursor, Aider, Gemini CLI, or a script you wrote) because it watches files, not the agent, which also covers the agents that have no undo of their own.

[![CI](https://github.com/Abelo9996/snap-back/actions/workflows/ci.yml/badge.svg)](https://github.com/Abelo9996/snap-back/actions/workflows/ci.yml)

![snap-back wrapping an agent-like script that deletes two files and rewrites a third, then snap-back undo restoring all three](docs/demo.gif)

## Quickstart

Requires Node 20 or newer and git on your PATH.

```bash
# Run your agent between two checkpoints
npx @abelo9996/snap-back wrap -- codex

# Didn't like the result? See what it changed, then roll it back
npx @abelo9996/snap-back diff
npx @abelo9996/snap-back undo
```

`undo` shows the files it will restore and delete and asks before changing anything. To stop typing `npx @abelo9996/snap-back ...`, install it once:

```bash
npm install -g @abelo9996/snap-back
snap-back undo
```

Homebrew (macOS and Linux): `brew install abelo9996/tap/snap-back` installs the same `snap-back` command.

No daemon running yet? `npx @abelo9996/snap-back` with no command takes a checkpoint right now and prints the one command that gives you continuous coverage for the agents it detects.

### Restore one file

A chapter was deleted after a checkpoint, but you want to keep the notes you edited beside it. Run `snap-back list` and copy the ID from before the deletion. Replace `SNAPSHOT` with that ID.

```sh
snap-back restore SNAPSHOT --dry-run -- drafts/chapter.txt
# 1 file to restore, 0 files to delete:
#   restore  drafts/chapter.txt
snap-back restore SNAPSHOT -- drafts/chapter.txt
```

Confirm the restore to bring back the chapter. Your newer `drafts/notes.txt` stays as you wrote it. If you run the command from inside `drafts/`, pass a name relative to that folder. Quote names that contain spaces, for example `snap-back restore SNAPSHOT --dry-run -- "chapter one.txt"`.

### When you do not need snap-back

If you only use Claude Code and only ever undo edits it made through its own file tools, `/rewind` already covers that and is always on. snap-back earns its place when the agent has no native undo (Codex, Aider, Gemini CLI, Cursor CLI), or when the thing to undo is outside tracked files: a deleted untracked or gitignored file, an `rm -rf` of a data directory, a `.env` overwritten, or any file a shell command the agent ran changed.

## What built-in checkpoints miss

[What built-in checkpoints miss in the reference](docs/REFERENCE.md#what-built-in-checkpoints-miss).

## Install as a Claude Code plugin

[Install as a Claude Code plugin in the reference](docs/REFERENCE.md#install-as-a-claude-code-plugin).

## Install as a Codex plugin

```bash
codex plugin marketplace add Abelo9996/open-agent-lab
codex plugin add snap-back@open-agent-lab
```

This adds the snap-back skill, so Codex checkpoints before risky changes and can roll back when you ask. Codex has no snap-back hooks yet; for automatic checkpoints around a whole session, start it with `snap-back wrap -- codex`.

## Safety: what it touches and what it never touches

[Safety: what it touches and what it never touches in the reference](docs/REFERENCE.md#safety-what-it-touches-and-what-it-never-touches).

## How it works

[How it works in the reference](docs/REFERENCE.md#how-it-works).

## Setup per agent

[Setup per agent in the reference](docs/REFERENCE.md#setup-per-agent).

<a id="claude-code"></a>
[Claude Code](docs/REFERENCE.md#claude-code)

<a id="agent-skill"></a>
[Agent Skill](docs/REFERENCE.md#agent-skill)

## Commands

[Commands in the reference](docs/REFERENCE.md#commands).

## Limitations

- **Only files in the project are covered.** Database writes, network calls, deployed infrastructure, global package installs, pushed commits and messages sent cannot be undone by restoring files.
- `undo` reverts every file change since the marker it picks, including edits you made by hand after the agent finished. It lists the files first, and the safety snapshot it records keeps your edits, so `snap-back restore <safety-id> -- <path>` gets any of them back.
- The built-in big directories (`node_modules/`, `dist/`, caches) and files over the size cap are not stored. If an agent damages something inside one, reinstall or rebuild it; `undo` names the directory and its recorded size and, when it knows one, the rebuild command. Gitignored files that are not in a built-in big directory and are under the cap are stored and restored.
- Nested git repositories inside the project are recorded only as a pointer to their current commit, not their file contents; nested repositories with no commits are skipped. `undo` and `restore` list changed nested repositories as skipped instead of touching them, so if an agent deletes or rewrites one, recover it with its own git history.
- File watching (`watch`) can miss changes on network filesystems and some container mounts.
- Large binary files are stored in full each time they change. Run `snap-back gc` to prune old snapshots; ids of the remaining snapshots change after gc.
- On Windows, `wrap` runs the command through the shell so `.cmd` shims resolve; quote arguments accordingly.
- Agent detection in `watch` labels is a best-effort scan of the process list.

## Roadmap

- Hook integrations for more agents as they ship hook APIs (Codex, OpenCode, Cursor).
- `snap-back undo --interactive` to pick files from the last burst.
- Size limits for large binaries.
- A `snap-back log --agent <name>` filter and per-session grouping.

## Related projects

snap-back is part of a small set of tools for evaluating and living with coding agents:

- [nerf-watch](https://github.com/Abelo9996/nerf-watch): detects silent model and cost changes behind an API.
- [rerun-bench](https://github.com/Abelo9996/rerun-bench): measures how consistent an agent is across reruns of the same task.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports with a reproduction in a temp directory are the most useful kind.

## License

MIT. See [LICENSE](LICENSE).
