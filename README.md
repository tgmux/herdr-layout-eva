# herdr-layout-eva

![herdr-layout-eva: a late-90s command-center HUD for herdr-app](preview.png)

A late-90s command-center HUD layout for [herdr-app](https://herdr.dev). It has purple cut-corner plates, orange for whatever is selected, heavy Mincho kanji titles and large seven-segment readouts. A command deck above the terminals holds live agent counts and an orange/purple signal field; click the field to hold it still. Beside it, 機体状態 HOST reads out the computer itself: CPU, memory, network, thermal state and power, including how many watts are going into the battery while it charges. Its top strip is a warning light: a thin red rule normally, solid red when an agent needs you. It also shows the layout version, orange with the newer one beside it once a new release is out. Red is kept for warnings only. Terminals are about 80% opaque, so the topo map shows faintly behind them. Agents show up as HUD cards with a **SYNC RATE**, the percent of their context window still free. Claude Code cards also show 圧縮, how many times the session has compacted, 記録, its transcript size, and the session's Claude Code version, orange when the installed `claude` is newer and the session needs a restart to pick it up. A new agent opens with a full-window 作戦開始 card, and switching space or agent flashes a 区画移行 / 接続切替 card at the top. A blocked agent turns into a blinking hazard frame. Notifications come up with a kanji plate: 警告 when an agent needs you, 通報 when one finished.

![EVA HUD](screenshot.png)

![作戦開始 card and the 区画移行 / 接続切替 switch card](motion.gif)

![機体状態 HOST panel and agent counts](host.gif)

All art is original vector work. It recreates a mood (colors, type, shapes), not any show's logos, characters or screenshots.

## What's inside

- `layouts/eva.json`: the layout, with `layouts/eva.png` as its preview in Settings → Look.
- `themes/eva.json`: the theme. Near-black terminals with purple, orange and green ANSI colors. Herdr's own palette, picker and menus pick it up too.
- `mods/`: the eleven mods the layout draws with. Eight are cloned from Herdr's shipped mods, with behavior unchanged and only the look replaced; `eva-launch`, `eva-toast` and `eva-switch` are new.
  - `eva-chrome`: the command deck with its agent counts, native animated signal field (`command.js`) and 機体状態 HOST panel (`machine.js`, with `host.ps1` on Windows), the daily update check (`update.js`, with the installed version in `version.js`), sidebar brand row and local clock. It also holds `wallpaper.png`.
  - `eva-spaces`: 作業区画 SPACES, with branch, ahead/behind and a status label.
  - `eva-agents`: 稼働体 AGENTS cards, with the SYNC RATE gauge (`sync.js`, with `win.ps1` on Windows). The readout uses the Digital-7 Mono font in `fonts/`, by Sizenko Alexander of [Style-7](http://www.styleseven.com), freeware for non-commercial use. Beside it sits a subset of Shippori Mincho by the [Shippori Mincho Project Authors](https://github.com/fontdasu/ShipporiMincho) (SIL OFL, with `OFL.txt`), which the titles use on every system but macOS.
  - `eva-tabs`: the tab bar.
  - `eva-pane`: the slanted pane header.
  - `eva-status`: the status bar, with the agent count, NEEDS YOU and the MOTION toggle. MOTION off stills every animation: the signal field and the warning blink.
  - `eva-files`, `eva-changes`: the 資料 FILES and 変更 CHANGES panels.
  - `eva-launch`: the 作戦開始 card `eva-agents` opens over the window when a new agent starts. It shows for about 1.8 seconds, doesn't take the keyboard, and closes on click. MOTION off skips it.
  - `eva-toast`: notifications, picked by the layout's `"toast": "eva-toast"`. A cut-corner plate shows the level: 警告 (red, blinking) for errors and agents that need you, 注意 (red) for warnings, 完了 (green) for success, 通報 (purple) for everything else. Errors and warnings stay 15 seconds, others 10, and the rule under the text drains as that time runs out. Click one to run its action, such as going to the agent, and close it; its × closes it without the action.
  - `eva-switch`: a card near the top center that names where focus went when you switch space (区画移行) or move to another agent (接続切替): the space name, the agent's program, status and title, between two sliding hazard bands. It fades after about 1.4 seconds, and a click closes it early. It runs from a 0px block in the layout.

## Requirements

- herdr-app 0.1.16 or newer. `eva-spaces` stops folder watches with 0.1.16's `cancel()`, and `eva-toast` needs 0.1.15's layout `toast` field. A pane name given with Rename shows in the pane header from 0.1.17. The mods are clones of Herdr's shipped mods, so a later Herdr may need its changes merged in.
- macOS, Windows 11 or Linux. The Windows paths were written and tried on Windows 11 only, from PowerShell and fish (Cygwin) terminals. The Linux paths were written and tried on CachyOS with KDE Plasma, from bash terminals; they read `/proc` and `/sys`, so they need no `sudo`. The titles use Hiragino Mincho ProN on macOS and the bundled Shippori Mincho everywhere else. Windows and Linux support are community-maintained; the author doesn't test them.
- For SYNC RATE on macOS: `sqlite3` and `jq` on PATH (both ship with macOS). On Linux: `sqlite3`, `jq` and `lsof` on PATH, which some distributions don't install by default (Arch's packages are `sqlite`, `jq` and `lsof`), plus `pgrep` and `ps`, which nearly all do. On Windows: Windows PowerShell 5.1, which ships with Windows.
- On Linux, the Files menu's Open items use `xdg-open` (xdg-utils), which desktop environments install.

## Install

Ask your coding agent:

```text
Install the EVA layout from https://github.com/Dylan0203/herdr-layout-eva by following the Install section of its RECIPE.md.
```

It copies the layout, theme and mods into `~/.config/herdr-app/` (on Windows, `%USERPROFILE%\.config\herdr-app`) and switches to the layout. To go back, open the palette (`cmd-shift-p`) and pick "Layout: Herdr".

## Updating

Herdr doesn't update installed layouts, so there are two ways to hear about a new version:

- On GitHub, **Watch → Custom → Releases** on this repo. GitHub then notifies you of every release.
- Versions after 0.6.0 also check GitHub themselves once a day and post a 通報 toast when a newer release is out. It stays up until you close it with its ×; click the toast to open the release notes.

To update, ask your coding agent:

```text
Update the EVA layout from https://github.com/Dylan0203/herdr-layout-eva by following the Update section of its RECIPE.md.
```

It copies the new mods and theme over yours, and asks before replacing a `layouts/eva.json` you've changed.

## Privacy

`eva-spaces` runs `git` in each space's folder and `hc machine ls`, as the shipped spaces list does.

For SYNC RATE, `eva-agents` does the following every 15 seconds for each local agent:

- It runs `pgrep`, `ps`, `lsof`, `grep`, `tail`, `sqlite3` (read-only) and `jq` to find the agent's session, plus `base64` and `gunzip` to read OpenCode 2.5's compressed model catalog.
- **Claude Code:** it reads `~/.claude/sessions/<pid>.json` (including the session's version), the last few MB of that session's transcript under `~/.claude/projects/`, and `~/.claude/settings.json`. For 圧縮 and 記録 it takes the transcript's size and scans the bytes appended since the last poll for compaction markers. The first poll after Herdr starts greps each transcript once in full, which takes about 40 seconds for a 4.6 GB one. If that scan fails, the card shows `圧縮 --` instead of retrying every poll.
- **Codex:** it reads `~/.codex/state_*.sqlite` and the session's rollout file.
- **OpenCode:** it reads `~/.local/share/opencode/opencode.db` and `~/.cache/opencode/models.json`.
- It reads only token counts, session ids, compaction markers, file sizes and versions.
- Every 10 minutes, while a Claude Code agent is open, it runs `claude --version` in a login shell to find the installed version.

On Windows, `eva-agents` does this instead, every 20 seconds, in one `powershell` run (`win.ps1`):

- It lists the running processes (`Get-CimInstance Win32_Process`: names, command lines and start times) to find each agent below its terminal's shell. It needs no `sqlite3` or `jq`.
- **Claude Code:** it reads the same files as above. For 圧縮 it scans only the bytes appended since the last poll; a transcript already over 2 GB when first read gets no compaction count, and its card shows `圧縮 --`.
- **Codex:** it reads the newest rollout under `~/.codex/sessions/` for the agent's folder, or the one named by `resume <id>`, looking only at the 40 most recently written.
- OpenCode isn't read.
- It reads only token counts, session ids, compaction markers, file sizes and versions.
- Every 10 minutes, while a Claude Code agent is open, it runs `cmd /c claude --version` to find the installed version.

For 機体状態 HOST, the command deck runs `pmset`, `memory_pressure`, `sysctl`, `ps`, `route`, `netstat` and `ioreg` every 5 seconds, in one shell call. It reads only totals: CPU percent, memory pressure, interface byte counters, thermal throttling, battery state and charging power. On Windows it runs one `powershell` (`host.ps1`) every 8 seconds instead, which calls Win32 functions through a small C# class compiled with `Add-Type` (no WMI) and reads only totals: CPU times, memory, interface byte counters, battery state and the CPU's speed limit. On Linux it runs one `sh -c` every 5 seconds that reads only `/proc` and `/sys`: `/proc/stat`, `/proc/meminfo`, `/proc/pressure/memory`, the default route in `/proc/net/route` and that interface's byte counters, and the power supplies, cpufreq limits and hwmon temperatures. It needs no `sudo` and no extra packages, and reads only totals.

The only network call is the update check: once a day `eva-chrome` asks `api.github.com` for this repo's latest release, sending nothing but a generic `herdr-layout-eva` user agent. To turn it off, add `"updates": false` to the command deck block's props in `~/.config/herdr-app/layouts/eva.json` (the block with `"command": true`). Nothing else reaches the network.

## Known limits

- 機体状態 HOST shows when the command deck is at least 1400 px wide. It shows thermal throttling, not °C: Apple Silicon has no temperature reading without `sudo`. On battery, the power row becomes a 活動限界 countdown from macOS's estimate, red under 20%. While charging, it shows the watts going into the battery; the number disappears while macOS briefly pauses charging. The countdown reads 計測中 until macOS has an estimate, which can take a minute or two after unplugging.
- On Windows, 冷却 THERM is the CPU's current speed limit against its top speed (`THROTTLED n%` below 100%), not a temperature. Windows has no memory-pressure level, so memory goes red from 90% used. On battery the countdown is Windows's own estimate. There are no charging watts.
- On Linux, 冷却 THERM shows the CPU's temperature in °C (AMD `Tdie`, else `Tctl`; Intel's package; else the ARM or ACPI CPU zone). It turns red at the sensor's critical temperature (95 °C if it has none), or when cpufreq caps the CPU below its top speed (`THROTTLED n%`). A power profile or disabled boost causes that cap too. Memory goes red when PSI reports stalls (`some` avg10 at 10% or more; 10% `full` is critical), or from 90% used on kernels without PSI. Batteries in peripherals (mice, gamepads) are ignored, so a desktop shows MAIN SUPPLY. The countdown on battery comes from the kernel's energy and power readings.
- SYNC RATE for Claude Code measures against 1M tokens. For a smaller budget, set `autoCompactWindow` in `~/.claude/settings.json` (or per model under `modelSettings`); note that Claude Code then also auto-compacts at that size. A non-number such as `"auto"` counts as unset.
- SYNC RATE covers local Claude Code, Codex and OpenCode agents. Others, and agents on other machines, show `---.-`. On Windows it covers Claude Code and Codex only, and agents running inside WSL are untested. On Linux, Claude Code and Codex 0.177 (on a local Ollama model) were tried. Codex there reads its folder from the terminal, because Linux hides a Codex process's working folder; a Codex started with `-C <dir>` reads the terminal's folder instead.
- A fresh OpenCode shows `---.-` until its first reply.
- Two OpenCode agents, or two fresh Codex agents, in the same folder show the same rate.
- `T+4m` on a card is the time since the agent's state last changed. On the first run every agent is stamped "now".
- Status labels show only while an agent is working, done or blocked. Idle agents read `待機` on cards and space rows.

## Developing

Edit in `~/.config/herdr-app/` (Herdr ignores edits behind symlinks), then copy back into this repo:

```sh
./scripts/export.sh   # refuses if the eva.js copies differ
bun install && bun run test   # not `bun test`: that is Bun's own runner
```

Before tagging a release, bump `mods/eva-chrome/version.js` to the new version. Otherwise every install keeps announcing the update it already has; a test fails once the version lags the latest tag.

Every mod carries its own identical `eva.js` (colors and drawing helpers), because a mod can import only from its own folder. Change one, then copy it to all eleven.

See [RECIPE.md](RECIPE.md) for the full spec: every color, size and shape, how each mod draws, and what tripped the build up.
