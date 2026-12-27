# Changelog

All notable changes to this project are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.14.0] - 2026-12-27

_tracks tag `v0.14.0`_

### Added
- The line under each toast is now a real countdown that drains over the time left, except with MOTION off or on a toast that stays until closed, where it remains a still stub.

### Changed
- Toasts stay on screen longer, giving you more time to read them: errors and warnings for 15 s and others for 10 s (up from Herdr's 8 s and 5 s), while a toast with its own timeout keeps it.

## [0.13.0] - 2026-12-12

_tracks tag `v0.13.0`_

### Added
- Agent cards now show the last 30 minutes of SYNC RATE as a faint step line behind the number, so drift and compaction jumps are easy to see on big cards.
- The sync-rate history draws faint dashed 50% and 20% guides, so you can see how close a card is to the orange and red thresholds.
- The HOST panel shows 外部 and 内部 power plates that light the supply in use, with hazard stripes on battery and red under 20%.

## [0.12.3] - 2026-12-05

_tracks tag `v0.12.3`_

### Fixed
- The HOST panel no longer stays blank on Windows, because the platform is now rechecked until the mod window has finished loading.

## [0.12.2] - 2026-12-04

_tracks tag `v0.12.2`_

### Added
- Files and Changes now track Herdr 0.1.20. On Windows, Files lists OneDrive folders and names with curly quotes, works on remote Windows machines without sh, and lists folders through Linux when Herdr runs terminals in WSL.

### Fixed
- Files shows its git marks and opens previews when the repository's folder path ends in `/`.

## [0.12.1] - 2026-12-02

_tracks tag `v0.12.1`_

### Added
- Merged Herdr 0.1.18 default mod changes into eva-files, eva-changes and eva-spaces: git status scans are now shared per repo and pause while the window is unfocused, and a main or master branch no longer shows on a space row.

## [0.12.0] - 2026-12-02

_tracks tag `v0.12.0`_

### Added
- The update toast now stays up until you close it, instead of vanishing after Herdr's 5 second timeout, so the daily update notice is hard to miss.
- Every EVA toast has a × in its top right corner that closes it without running its action.
- The command deck's top strip shows the layout version (such as `v0.12.0`) at its far right, turning orange as `v0.12.0 → v0.13.0` once a newer release is out, and clicking it then opens the releases page.

## [0.11.0] - 2026-12-02

_tracks tag `v0.11.0`_

### Added
- The HOST panel now shows CPU, memory, network, throttling and battery on Windows instead of staying empty (#8, #10, thanks @linmasaki).
- Claude Code and Codex agent cards now show SYNC RATE on Windows instead of `---.-`, and Claude Code also shows its compaction count, transcript size and version (#10, thanks @linmasaki).
- Titles now use a bundled Shippori Mincho off macOS, so Windows and Linux no longer fall back to an arbitrary font; macOS keeps Hiragino Mincho (#10, thanks @linmasaki).

### Fixed
- Clicking the update toast on Windows now opens the releases page in your default browser instead of doing nothing (#10, thanks @linmasaki).

## [0.10.2] - 2026-11-26

_tracks tag `v0.10.2`_

### Fixed
- OpenCode agent cards show their context window again instead of `---.-`, because the models.dev catalog lookup now matches the cache key of any version (as in opencode 2.4.1's `models-dev:v3:catalog`).

## [0.10.1] - 2026-11-25

_tracks tag `v0.10.1`_

### Fixed
- OpenCode agent cards show their sync rate again: current OpenCode no longer writes models.json, so the context window is now read from the model catalog in OpenCode's own database, and older versions still use the cache file.
