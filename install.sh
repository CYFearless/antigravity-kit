#!/usr/bin/env bash
set -euo pipefail

OVERWRITE_CONFIG=0
for arg in "$@"; do
  case "$arg" in
    --overwrite-config)
      OVERWRITE_CONFIG=1
      ;;
    -h|--help)
      cat <<'EOF'
Usage: ./install.sh [--overwrite-config]

Options:
  --overwrite-config  Overwrite existing obsidian-prism/config.json with the bundle's preset
  -h, --help          Show this help message
EOF
      exit 0
      ;;
    *)
      echo "Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

REPO_DIR="$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)"
GEMINI_CONFIG_DIR="${GEMINI_CONFIG_DIR:-$HOME/.gemini/config}"
PLUGINS_DIR="$GEMINI_CONFIG_DIR/plugins"
CONFIG_FILE="$GEMINI_CONFIG_DIR/config.json"

PLUGINS=(
  "agy-fast"
  "ponytail"
  "agy-powertools"
  "obsidian-prism"
  "workspace-explorer"
)

mkdir -p "$PLUGINS_DIR"

echo "Installing Antigravity plugins into: $PLUGINS_DIR"

for name in "${PLUGINS[@]}"; do
  src="$REPO_DIR/plugins/$name"
  dst="$PLUGINS_DIR/$name"

  if [ ! -d "$src" ]; then
    echo "Missing plugin directory: $src" >&2
    exit 1
  fi

  mkdir -p "$dst"

  if [ "$name" = "obsidian-prism" ]; then
    rsync -a --delete \
      --exclude='config.json' \
      --exclude='.bundle-cache' \
      --exclude='.daemon.pid' \
      --exclude='daemon.log' \
      --exclude='repo-meta.json' \
      "$src/" "$dst/"
    if [ "$OVERWRITE_CONFIG" -eq 1 ] || [ ! -f "$dst/config.json" ]; then
      cp "$src/config.json" "$dst/config.json"
      echo "  [ok] $name (config.json applied)"
    else
      echo "  [ok] $name (existing config.json preserved)"
    fi
  elif [ "$name" = "agy-powertools" ]; then
    rsync -a --delete --exclude='.agy-install.json' "$src/" "$dst/"
    echo "  [ok] $name"
  else
    rsync -a --delete "$src/" "$dst/"
    echo "  [ok] $name"
  fi
done

if command -v node >/dev/null 2>&1; then
  node -e '
    const fs = require("node:fs");
    const cfgPath = process.argv[1];
    const names = process.argv.slice(2);
    let cfg = {};
    if (fs.existsSync(cfgPath)) {
      cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8") || "{}");
    }
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) cfg = {};
    if (!cfg.plugins || typeof cfg.plugins !== "object" || Array.isArray(cfg.plugins)) {
      cfg.plugins = {};
    }
    for (const name of names) {
      const prev = cfg.plugins[name] && typeof cfg.plugins[name] === "object" ? cfg.plugins[name] : {};
      cfg.plugins[name] = { ...prev, enabled: true };
    }
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  ' "$CONFIG_FILE" "${PLUGINS[@]}"
elif command -v python3 >/dev/null 2>&1; then
  python3 - "$CONFIG_FILE" "${PLUGINS[@]}" <<'PY'
import json, os, sys
cfg_path, names = sys.argv[1], sys.argv[2:]
cfg = {}
if os.path.exists(cfg_path):
    with open(cfg_path, "r", encoding="utf-8") as f:
        text = f.read().strip()
        if text:
            cfg = json.loads(text)
if not isinstance(cfg, dict):
    cfg = {}
plugins = cfg.get("plugins")
if not isinstance(plugins, dict):
    plugins = {}
for name in names:
    prev = plugins.get(name) if isinstance(plugins.get(name), dict) else {}
    prev["enabled"] = True
    plugins[name] = prev
cfg["plugins"] = plugins
with open(cfg_path, "w", encoding="utf-8") as f:
    json.dump(cfg, f, indent=2, ensure_ascii=False)
    f.write("\n")
PY
else
  echo "Neither node nor python3 found; please enable plugins manually in $CONFIG_FILE" >&2
  exit 1
fi

echo ""
echo "Updated $CONFIG_FILE (enabled: ${PLUGINS[*]})."

EXPLORER_CWD="$PLUGINS_DIR/workspace-explorer/sidecars/explorer"
for p in $(pgrep -f "main\.mjs" 2>/dev/null || true); do
  proc_cwd=""
  if [ -d "/proc/$p" ]; then
    proc_cwd="$(readlink "/proc/$p/cwd" 2>/dev/null || true)"
  elif command -v lsof >/dev/null 2>&1; then
    proc_cwd="$(lsof -a -d cwd -p "$p" -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 || true)"
  fi
  if [ "$proc_cwd" = "$EXPLORER_CWD" ]; then
    kill "$p" 2>/dev/null || true
    echo "Restarted running workspace-explorer sidecar (pid $p) to load updated assets."
  fi
done

echo ""
echo "Next steps:"
echo "  1. Restart Antigravity to load all plugins, skills, MCP servers, and Explorer sidecar."
echo "  2. On a brand-new machine, if you also want native UI injection / CDP daemon setup:"
echo "       sh \"$PLUGINS_DIR/agy-powertools/install.sh\""
echo "       node \"$PLUGINS_DIR/obsidian-prism/tools/install-plugin.cjs\" --install"
