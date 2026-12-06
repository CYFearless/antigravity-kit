<div align="center">
  <img src="assets/logo.svg" width="72" height="72" alt="Agy Powertools Logo" />
  <h1>Agy Powertools</h1>
  <p><strong>Local enhancement plugin for Antigravity 2.0</strong></p>
  <p>13 UI languages, context and usage stats, multi-account switching, quota estimation, no-TUN proxy, multi-device sync, SSH and WSL2 support, third-party model subagents</p>
  <p>v2.19.19 | MIT License | Antigravity 2.33+ | Node.js &gt;= 22.13 | Windows / macOS / Linux</p>
  <p><a href="README.md">简体中文</a> | <a href="docs/README_ZH_TW.md">繁體中文</a> | <strong>English</strong> | <a href="docs/README_FR.md">Français</a> | <a href="docs/README_JA.md">日本語</a> | <a href="docs/README_KO.md">한국어</a> | <a href="docs/README_DE.md">Deutsch</a> | <a href="docs/README_ES.md">Español</a> | <a href="docs/README_RU.md">Русский</a> | <a href="docs/README_VI.md">Tiếng Việt</a> | <a href="docs/README_PT_BR.md">Português (BR)</a> | <a href="docs/README_TR.md">Türkçe</a> | <a href="docs/README_TH.md">ไทย</a></p>
  <p>
    <a href="#screenshots">Screenshots</a> |
    <a href="#features">Features</a> |
    <a href="#stable-vs-beta">Stable vs Beta</a> |
    <a href="#installation">Installation</a> |
    <a href="#configuration">Configuration</a> |
    <a href="#changelog">Changelog</a>
  </p>
</div>

<p align="center">
  <img src="docs/images/hero-workspace.png" alt="Agy Powertools workspace" width="100%" />
</p>

> Attaches to Antigravity 2.0 over the local debugging interface and reads local session databases and logs in read-only mode. It does not modify client installation files or open external web pages.

---

## Screenshots

<table>
  <tr>
    <th width="50%">Composer Indicators, Dual-Ring Quota &amp; Git Bar</th>
    <th width="50%">Overview Progress, Quota &amp; Subagents</th>
  </tr>
  <tr>
    <td>
      <img src="docs/images/card-composer.png" alt="Composer context, speed, quota popovers and Git bar" width="100%" />
      <p>Inspect context breakdown, recent speed and cache-hit dual curves, and 5-hour plus weekly quotas (with a 7-day pace marker in Beta) next to the composer, with an optional Git branch tray above the input (Beta).</p>
    </td>
    <td>
      <img src="docs/images/card-overview-panel.png" alt="Overview task progress, quota and subagents" width="100%" />
      <p>Displays live step progress bars, task checklists, tool call counts, active account quotas, and linked subagents inside the right Overview pane, with narrow-window pinning.</p>
    </td>
  </tr>
  <tr>
    <th>Usage Overview (Light)</th>
    <th>Usage Overview (Dark)</th>
  </tr>
  <tr>
    <td>
      <img src="docs/images/card-dashboard-light.png" alt="Usage overview in light theme" width="100%" />
      <p>Summarizes requests, tokens, cache hit rate, estimated cost, activity heatmap, and model health for the current weekly quota cycle, with account and source filters.</p>
    </td>
    <td>
      <img src="docs/images/card-dashboard-dark.png" alt="Usage overview in dark theme" width="100%" />
      <p>Follows the client light and dark themes automatically, comparing token share, cost share, cache hit rate, and time to first token across models.</p>
    </td>
  </tr>
  <tr>
    <th>Request Events &amp; Source Filters</th>
    <th>Multi-Account Switching, Countdowns &amp; Burn Curves (Off by default)</th>
  </tr>
  <tr>
    <td>
      <img src="docs/images/card-requests.png" alt="Request events and source filters" width="100%" />
      <p>Filter individual requests by account, source, model, conversation, and outcome, flagging short-interval cache drops, compactions, and actual response model routing (Beta).</p>
    </td>
    <td>
      <img src="docs/images/card-accounts.png" alt="Multi-account switching and quota burn curves" width="100%" />
      <p>Store and switch multiple Google accounts locally through OS keyrings, showing 5-hour and weekly quotas, reset countdowns, and local burn curves (Beta).</p>
    </td>
  </tr>
  <tr>
    <th>Categorized Settings, 13 Languages &amp; Custom Themes</th>
    <th>Account Options, No-TUN Proxy &amp; Update Controls</th>
  </tr>
  <tr>
    <td>
      <img src="docs/images/card-settings.png" alt="Categorized settings and custom CSS themes" width="100%" />
      <p>Six categorized tabs with cross-tab search, 13 UI languages, local fonts and weights, compact layout, user bubble tinting, and multi-theme custom CSS.</p>
    </td>
    <td>
      <img src="docs/images/card-proxy.png" alt="Account toggles and no-TUN proxy settings" width="100%" />
      <p>Route Antigravity through an HTTP or SOCKS5 proxy without system-wide TUN, with local proxy auto-detection, connectivity testing, and Windows direct-launch shortcuts.</p>
    </td>
  </tr>
  <tr>
    <th>Advanced AI &amp; External Subagents (Beta, off by default)</th>
    <th>Multi-Device Sync, WebDAV &amp; Update Channels</th>
  </tr>
  <tr>
    <td>
      <img src="docs/images/card-ai-assist.png" alt="Advanced AI features and multi-column model picker" width="100%" />
      <p>Includes thinking translation, automatic title translation, composer intent prediction, prompt enhancement, and MCP-based subagents backed by local Codex, Claude Code CLI, or custom models.</p>
    </td>
    <td>
      <img src="docs/images/card-channels.png" alt="System sync and update channel switch" width="100%" />
      <p>Aggregate usage across devices via a shared folder or SSH, sync non-secret settings over WebDAV (Beta), and switch between Stable and Beta update channels in About.</p>
    </td>
  </tr>
</table>

---

## Features

- **13 UI languages**: Supports Simplified and Traditional Chinese, English, French, Japanese, Korean, German, Spanish, Russian, Vietnamese, Brazilian Portuguese, Turkish, and Thai across menus, dialogs, settings, and Swarm panels without altering chat text or code blocks; supports hot-reloading `custom-i18n.json`.
- **Context, speed, and quota indicators**: Shows context category breakdown, cache reuse, and compaction counts next to the composer, alongside throughput and cache-hit dual curves, time to first token, and optional concentric `5h + Weekly` quota rings and perimeter halos.
- **Local usage dashboard and multi-device sync**: Adds a `Powertools` sidebar page (and optional titlebar quick popover) combining desktop and `agy` CLI usage, with 16 display currencies using live exchange rates and optional shared-folder or SSH aggregation across devices (chat bodies are never synced).
- **Layout, full-text search, and Overview**: Offers compact spacing, user message bubble tinting, local font controls, and custom CSS; extends native search to message bodies, code blocks, and terminal commands; renders task progress, subagent status, and quotas in Overview, plus taskbar unread counts when background chats finish.
- **Session actions and input helpers**: Fork a new chat from any reply, edit sent messages in place, export conversations to Markdown, open files in external editors with line jumps via **Open with >**, drag folders to create projects, convert local files over 20 MB to native mentions, and optionally turn long pasted text into `.txt` attachments.
- **Multi-account switching and no-TUN proxy (off by default)**: Isolates multiple Google accounts via Windows Credential Manager, macOS Keychain, or Linux Secret Service with optional auto-switch on depletion and a Gemini-only dual-window view; routes Antigravity over HTTP or SOCKS5 with local proxy detection, connectivity checks, and Force HTTP/1.1.
- **SSH remote and WSL2 support**: Reads remote sessions and usage telemetry in desktop SSH windows without installing anything on the server; handles Windows + WSL2 cross-system bridging, credential isolation, and relaunches.
- **Experimental AI features (off by default)**: Provides thinking translation (built-in login-free engine or custom AI model), automatic new-chat title translation, inline `Tab` intent prediction, 4-protocol custom providers (OpenAI, OpenAI Responses, Anthropic, Gemini), and MCP external subagents powered by local Codex or custom models.

---

## Stable vs Beta

Powertools maintains two release channels, **Stable** and **Beta**, sharing the same local settings and usage data.

| Item | Stable | Beta |
| --- | --- | --- |
| Version line | `v2.19.x` | `v2.20.0-beta.x` |
| Default channel | Active on fresh install | Opt-in via Settings |
| Release cadence | Steadier, focused on verified fixes and client compatibility | More frequent, introducing new features while they settle |
| Recommended for | Daily work where predictable behavior matters | Testing upcoming features and sharing feedback |

### How to switch channels

1. Open **Powertools -> Settings** and scroll to the **About** section at the bottom of any settings tab (such as **System** or **Accounts & Proxy**).
2. Change **Update channel** to **Beta** or **Stable**, then click **Check for updates** to install.
3. Returning from Beta to Stable **does not force a downgrade**. The plugin stays on your current build until a newer Stable version is published. Switching channels preserves settings, saved accounts, and local usage history.

### Features currently exclusive to v2.20 Beta

The following features are currently available in `v2.20.0-beta.x` and will graduate to Stable after validation:

- **Workspace and offline previews**: Composer Git status and branch switcher bar (open workspace folder, search and switch local branches, inspect worktree checkouts, off by default); offline Office preview for `.xlsx`, `.csv`, `.tsv`, and `.docx` (off by default); local HTML preview in the built-in browser (off by default).
- **AI helpers and external subagents**: Local **Claude Code CLI** backend for external subagents; unified multi-column provider, model, and reasoning-effort picker; composer prompt enhancer (`Alt+Shift+E` by default with custom hotkey recording and one-click restore, off by default); separate translation target language and custom sidebar title translation prompt.
- **Quota planning and extra sources**: Local 7-day weekly quota pace line and daily budget guidance; offline quota snapshots, account notes, and click-to-open burn curves; configurable extra usage sources (toggle `agy` CLI merging, include local T3 Code Antigravity ACP sessions, and optionally include safety precheck models); actual response model and routing variant observation across stats and request events.
- **Themes, sync, and UI toggles**: Multi-theme custom CSS manager (4 built-in presets including `pixel-mascots`, per-theme `.css` files, and preset reset); WebDAV sync for non-secret settings, CSS themes, custom dictionaries, and account notes; macOS animation frame rate cap (15 to 60 FPS); sidebar creation-date prefixes, auto-expand main thinking blocks, auto-collapse MCP tool cards; curated companion extensions directory with local detection.

---

## Useless Features (But Cool)

<p align="center">
  <img src="docs/images/card-border-beam.webp" alt="Working composer border beam preview" width="100%" />
</p>

<p align="center">
  <img src="docs/images/card-sidebar-beam.webp" alt="Sidebar running border beam preview" width="100%" />
</p>

<p align="center">
  <img src="docs/images/card-progress-orb.webp" alt="3D task progress particle orb preview" width="100%" />
</p>

- **Working composer border beam (off by default)**: Uses a lightweight WebGL shader to animate around the composer while the agent is working and stops rendering once idle, with 6 color palettes and a `0.25x - 2.0x` speed control.
- **Sidebar running border beam (off by default)**: Highlights active conversations in the sidebar with **Bottom sweep**, **Inner pulse**, or **Outer pulse** styles, switching to amber when waiting for approval.
- **3D task progress orb (individually toggleable)**: Renders a 3D particle orb in the right Overview Task Progress card that morphs across 5 live states (Solving, Searching, Working, Composing, and Connecting), pausing automatically when the window is unfocused or hidden; can be turned off independently under **Settings -> Stats & Chat** to keep only the checklist and dot bar.

---

## Installation

> Requirements: Antigravity installed and launched at least once. Uses local Node.js `>= 22.13` or falls back to Antigravity's bundled `agy-node`. No `npm install` or administrator privileges required.

### Option 1: Let an Agent install it (recommended)

Send this prompt to Antigravity or another local coding agent:

> Please install Agy Powertools from https://github.com/WhiteBr1ck/agy-powertools . Read README_EN.md and docs/INSTALL_AGENT.md first, and run the unified installer provided by the project using local Node.js or Antigravity's bundled runtime. Keep all other plugins, account settings, and chat history intact, and do not force-close the running client. Verify the installed version afterward and remind me if a client restart is needed.

See [Agent installation guide](docs/INSTALL_AGENT.md) for details.

### Option 2: Command line

Download and extract the latest ZIP from [Releases](https://github.com/WhiteBr1ck/agy-powertools/releases) (or clone this repository), then run:

```powershell
# Windows (PowerShell)
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

```sh
# macOS / Linux / WSL2
sh ./install.sh
```

Reinstalling keeps saved settings and does not force-close Antigravity. Restart Antigravity after finishing your task; **Powertools** will appear in the left sidebar. On macOS, opening the original app automatically relaunches once with the debug flag when needed, or you can create a direct-launch app at `~/Applications/Antigravity (Powertools).app` from Settings (if pinned to the Dock, the original signed app opens as a separate Dock tile due to macOS bundle ID matching; remove the launcher anytime from **Settings -> System** or by moving it to the Trash).

### Updates and uninstall

- **In-app updates**: Open **Powertools -> Settings -> About -> Check for updates** and click **Install update**. Packages are SHA-256 verified and roll back automatically if startup fails.
- **Uninstall**: Run `powershell -NoProfile -ExecutionPolicy Bypass -File .\uninstall.ps1` (Windows) or `sh ./uninstall.sh` (macOS / Linux / WSL2). Append `--keep-settings` to preserve preferences. Native chat history, accounts, and other plugins are untouched.

---

## Configuration

All options apply live across the 6 categorized tabs in **Powertools -> Settings**, with cross-tab search, per-section reset, JSON export/import, and full reset.

<details>
<summary><strong>Expand all settings, environment variables, and paths</strong></summary>

### General

| Setting | Default | Description |
| --- | --- | --- |
| Enable Powertools | On | Master switch; pauses UI enhancements while keeping saved settings |
| Language | System locale | Choose from 13 interface languages |
| Local font and weight | Client defaults | Search local fonts and set UI/code font and weight (terminal keeps default) |
| Compact layout | On | Tightens line height, block spacing, and tool rows while keeping client font size |
| Tint user message bubbles | Off | Adds background tint and border to user messages with presets, custom color, and strength |
| Custom CSS | Off | Hot-reloading local `custom.css`; Beta adds multi-theme manager with 4 built-in presets |
| Titlebar quick overview | Off | Adds a top-right trigger to open the Powertools popover over the active chat |

### Motion & Sidebar

| Setting | Default | Description |
| --- | --- | --- |
| Animation frame rate (Beta) | Match display | Cap status indicators and 3D orb rendering at 15, 24, 30, 45, or 60 FPS on macOS |
| Working composer border beam | Off | Animated border beam while working with 6 palettes and speed slider |
| Composer quota halo | Off | Draws remaining quota along the composer border with window and tone options |
| Sidebar running border beam | Off | Sweep or pulse border on active sidebar chats (amber when waiting for approval) |
| Show creation date in sidebar titles (Beta) | Off | Adds a muted `MM-DD` creation date prefix without changing saved titles |
| Sidebar running conversations group | Off | Pins active chats, subagents, and approval items at the top of the sidebar |
| Conversations per project | `Default (6)` | Controls visible chats per project (`Default (6)`, `1-10`, or `Show all`) |
| Taskbar unread badge | On | Shows `(N)` unread count in the window title when background chats complete |
| Persistent outline / Keep Overview | On | Keeps turn navigation visible and preserves Overview panel state across chats |
| Pin Overview in narrow windows | Off | Keeps Overview docked when narrow (also toggleable via the Overview pin) |
| Composer worktree & branch bar (Beta) | Off | Displays workspace path and searchable local Git branch switcher above the composer |

### Stats & Chat

| Setting | Default | Description |
| --- | --- | --- |
| Merge external usage sources | CLI on / others off | Merges `agy` CLI usage; Beta adds independent CLI toggle, local T3 Code ACP, and safety precheck models |
| Cost basis / Token unit / Currency | Standard / `K/M/B` / `USD` | Choose standard/promo rates, compact/Chinese units, and 16 currencies with live FX rates |
| Context ring / Speed & stats | On | Context breakdown and speed dial with semantic, muted, or icon-only styles |
| Composer quota indicator | Off | Displays `Auto`, `5h`, `Weekly`, or concentric `5h + Weekly` quota beside the context ring |
| Task progress / Overview quota | On / Off | 3D orb (individually toggleable), 20-dot progress bar, step list, and account/Codex quotas |
| Subagent stats / Turn duration / Footer | On / On / Off | Per-subagent usage, turn duration headers (click for tools), and reply footer stats |
| Stage updates / Parallel search & read | Off / Off | Brief progress updates folded on completion; optional guidance to batch file reads |
| Auto-expand thinking blocks (Beta) | Off | Keeps main-chat thinking blocks expanded while respecting manual collapse |
| Auto-collapse MCP tool cards (Beta) | Off | Collapses finished (or default) MCP tool cards without hiding active, pending, or failed cards |
| Full-text search in native picker | On | Searches message bodies, code blocks, and terminal commands inside native search |
| Branching / Edit / Export / File menu | On | Session forking, inline edit, Markdown export, **Open with >**, and `ssh` paste parsing |
| Auto-attach long pasted text | Off | Converts plain text over threshold (`1K-8K` chars) into private `.txt` attachments |
| Office preview (Beta) | Off | Offline `.xlsx`, `.csv`, `.tsv`, and `.docx` preview with search, sheets, and outline |
| Local HTML preview (Beta) | Off | Opens local `.html` / `.htm` files inside the built-in browser over a random loopback token |
| Drop folders onto sidebar | On | Drag local folders onto the sidebar to create or open projects |

### Accounts & Proxy

| Setting | Default | Description |
| --- | --- | --- |
| Enable multi-account switching | Off | Opt-in with risk notice; sidebar switcher, hide Claude/GPT quota option, and auto-switch |
| Application proxy (no TUN) | Off | HTTP / SOCKS5 / HTTPS proxy with auto-detection, connectivity check, Force HTTP/1.1, and direct shortcut |

### System

| Setting | Default | Description |
| --- | --- | --- |
| macOS auto-relaunch / Direct-launch app | On / Opt-in | Auto-relaunches once with debug flag on cold start, or creates a `~/Applications` launcher |
| Context target (Experimental) | `Default` | Choose `Default`, `256K`, `500K`, or `1M` (`Default` leaves client behavior unchanged) |
| Multi-device usage sync | Off | Aggregates usage via shared folder or SSH (no chat bodies) with privacy-safe export |
| WebDAV sync (Beta) | Off | Syncs non-secret settings, CSS themes, custom dictionaries, and account notes without uploading credentials |
| Settings backup & reset | - | Export/import portable JSON settings (excluding secrets) or restore defaults |
| Update channel | `Stable` | Switch between Stable and Beta in About without forced downgrade |

### Advanced (Beta)

| Setting | Default | Description |
| --- | --- | --- |
| Thinking / Activity translation | Off | Translates thinking blocks and step summaries via built-in free engine or custom AI model; Beta adds independent target language |
| Auto-translate new conversation titles | Off | Translates auto-generated non-target-language titles in place; Beta adds custom prompt |
| Composer intent prediction | Off | Inline `Tab` follow-up suggestions in idle empty composers |
| Composer prompt enhancer (Beta) | Off | `Alt+Shift+E` (customizable hotkey) in-place draft rewrite using workspace context with one-click restore |
| Subagents (Powertools) | Off | Delegates local repository tasks via MCP to local Codex, Claude Code CLI (Beta), or custom models |
| Custom providers & model picker | - | Configure OpenAI, OpenAI Responses, Anthropic, and Gemini providers with unified multi-column selection |

### Environment variables & paths

| Name / Path | Description |
| --- | --- |
| `ANTIGRAVITY_USER_DATA_DIR` | Custom Antigravity user-data directory for isolated profiles |
| `ANTIGRAVITY_CLI_DATA_DIR` | Custom `agy` CLI data directory (defaults to `~/.gemini/antigravity-cli`) |
| `ANTIGRAVITY_CDP_PORT_FILE` | Explicit path to `DevToolsActivePort` (also honors `AGY_BROWSER_ACTIVE_PORT_FILE`) |
| `~/.gemini/config/plugins/agy-powertools/` | Installed plugin files and runtime scripts |
| `~/.gemini/antigravity/plugin_data/agy-powertools/` | Saved settings, account metadata, quota history, and pricing cache |

</details>

---

## Community Extensions

The extensions below are maintained and published independently by community authors and are not bundled with official Powertools releases. They run alongside Powertools using documented boundaries; installation, compatibility, and issue reports belong to each project's repository. Review third-party code before installing.

- **[agy-supplier-models](https://github.com/holoiallo/agy-supplier-models)** (by [`@holoiallo`](https://github.com/holoiallo), [Releases](https://github.com/holoiallo/agy-supplier-models/releases)): Reuses Powertools custom provider settings to expose third-party models inside the native model selector for main-chat use and tool calling.
- **[agy-colab-panel](https://github.com/cyscjl/agy-colab-panel)** (by [`@cyscjl`](https://github.com/cyscjl), [Releases](https://github.com/cyscjl/agy-colab-panel/releases)): Displays Google Colab CU balance and RAM/GPU usage inside Antigravity with keep-alive and auto-queue support.

**Build a companion extension**: See the [Companion Plugin Authoring Guide](docs/COMPANION_PLUGINS.md). New extensions should follow the `agy-powertools-mods-<slug>` directory and ID naming convention, install side by side under `~/.gemini/config/plugins/` without modifying Powertools files, mark injected DOM roots with `data-agy-ext-root`, and read shared theme CSS variables and provider metadata in read-only mode. Open a pull request adding your entry to `plugins/registry.json` to appear in the Settings directory.

---

## Changelog

### v2.19.19

**Bug Fixes**
- **proxy** Fixed Windows standalone no-TUN proxy failing after upgrading to Antigravity v2.38 (#399)
- **ssh** Fixed sustained high SSH remote traffic during large streaming chats and incomplete remote quota lookback windows (#398, PR #407)

### v2.19.18

**Localization & Menu Clarity**
- Localized Antigravity v2.38 native Fork submenu items (`Fork in Current Folder`, `Fork in New Git Worktree`, and tooltips) across all 13 interface languages.
- Labeled Powertools' own fork actions in the sidebar context menu and reply footer as **Fork conversation (Powertools)** and **Branch to new chat (Powertools)** to distinguish them from native Fork items, and updated the Settings description to note subagent-session compatibility and auto-numbered fork titles.

**Docs & In-App Release Notes**
- Added Thai (`docs/README_TH.md`) localized release notes support in **Settings -> About**, refreshed real-client screenshots across all 13 language guides, and added Stable vs Beta guidance along with a Companion Plugin Authoring Guide link.

### v2.19.17

**Reliability & Fixes**
- Changed how the Windows in-app updater starts its background worker to reduce antivirus false positives (#382, #396).
- Fixed Windows uninstall errors when a terminal or process holds the plugin folder: the uninstaller now moves out of the folder first, removes registrations before deleting files, and lists any locked remnants clearly.
- Fixed Windows **Open with >** failing silently when launching VS Code or other Electron editors (#394).
- Replaced periodic polling in sidebar title auto-translation with file and session event triggers to fix high idle CPU usage (#388); added chunked transfers and unchanged-data skips so the usage dashboard stays responsive on very large histories (#387, PR #386).
- Restored hover tooltips on the native conversation outline rail when narrow layouts or an open Overview hide the built-in hover cards (#390).

**Features & Improvements**
- Added compact reset countdowns beneath each bar in the sidebar Quick Account Switcher and aligned offline timestamps to the email row (#393); added a **Hide Claude / GPT quota** toggle and quick icon button so multi-account views show Gemini 5-hour and weekly quotas side by side.

<details>
<summary>Earlier Stable releases (v2.19.0 - v2.19.16)</summary>

- **v2.19.16**: Turned off stage updates, parallel search guidance, and context target overrides by default for new installs; added sidebar Export as Markdown (#282, PR #363) and Copy file path (#361); completed Antigravity v2.37/v2.38 13-language coverage and fixed symlink upgrades, large-file paste, login-screen recovery, and SSH remote stats (#336, PR #343, #367, #373).
- **v2.19.15**: Adapted to Antigravity v2.38.0 sidebar layout changes (#338, #341, #360), added a Sidecar recovery button (#351), fixed Windows account-add (#369), truncated tool logs (#325), intent overlap (#366), and busy-state inline edits (#326); localized 13-language home greetings (PR #333) and fixed theme and GitLens compatibility (PR #328, #330, #339).
- **v2.19.12 - v2.19.14**: Improved Windows hot-update process isolation with automatic rollback (#319); moved Windows credential probes off the main thread (#318) and reduced idle SSH sync traffic (#324); hardened active-account verification, deferred macOS switching, and mismatch warnings (PR #296, #300); added read-only stream-stall detection and 90-second silence notices (#297); fixed Linux X11 popover clipping (PR #236); added optional Codex quota badges in Overview (#316) and native context menus in the sidebar monitoring group (PR #302).
- **v2.19.9 - v2.19.11**: Preserved the native conversation outline on narrow windows (#280); added Codex speed tiers for external subagents (PR #295); expanded composer context and speed popovers (#264) and added Overview cross-filtering and drill-down links (#275); improved proxy routing and update asset checks (#283, #291).
- **v2.19.6 - v2.19.8**: Added 1-32 MiB large clipboard text paste conversion (PR #265); added quota-group targeting for auto-switch (#250); added the Avg TTFT column in Overview (PR #234) and an optional shared quota pool toggle (#237); improved large-history performance and background `/btw` tracking.
- **v2.19.3 - v2.19.5**: Added Thai as the 13th UI language and expanded live FX display to 16 global currencies (PR #232); tightened background quota polling (#231); fixed PowerShell ConstrainedLanguage installs and Windows update verification (#210, PR #213); improved async subagent launches and unpriced model tracking (#182, #183).
- **v2.19.0 - v2.19.2**: Added Stable/Beta channel switching, custom CSS editor (#184), automatic title translation (PR #175), project usage distribution, Linux SSH multi-account support (#170), sidebar running monitor group, and Windows direct-launch shortcuts (#168).

</details>

<details>
<summary>Historical releases (v2.10.0 - v2.18.0)</summary>

- **v2.18.0**: Launched external subagents (Powertools) delegating local repository tasks over MCP to local OpenAI Codex or custom providers with a docked pane and full workspace.
- **v2.17.0 - v2.17.3**: Added thinking translation, composer intent prediction, 4-protocol custom providers, multi-device usage sync, local proxy auto-detection, long-paste `.txt` attachment, dual-ring quota indicator, 3D progress orb, and compaction accounting.
- **v2.15.0 - v2.16.14**: Reorganized Settings into searchable tabs; merged `agy` CLI usage; added composer and sidebar border beams, titlebar quick overview, full-text search in native picker, dynamic **Open with >**, and 9 additional UI languages.
- **v2.10.0 - v2.14.3**: Added Antigravity 2.32 - 2.35 compatibility, multi-account switching, no-TUN proxy, SSH remote stats, WSL2 support, verified in-app updates, session branching, and inline message editing.

</details>

---

## License & Links

- **License**: [MIT License](LICENSE)
- **Issues**: [GitHub Issues](https://github.com/WhiteBr1ck/agy-powertools/issues) (include your OS, Antigravity version, and plugin version)
- **Community**: [LINUX DO](https://linux.do/)
