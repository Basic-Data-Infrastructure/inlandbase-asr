#!/bin/sh
# Create a site-pinned `acli` wrapper (macOS and Linux).
#
# WHY: acli keeps its active account in `current_profile` inside
# ~/.config/acli/*_config.yaml — global mutable state shared by every acli
# invocation on the machine. If you (or an agent) work with more than one
# Atlassian site, `acli jira auth switch` is not safe to rely on: it is not
# atomic, so a second process (another shell, another agent) can flip the
# active site between your switch and your next command. The failure is
# quiet and misleading — a command aimed at the wrong site returns "Issue
# does not exist or you do not have permission to see it", which reads as a
# permissions problem rather than a wrong-org one.
#
# HOW: acli honours $HOME for its config dir (XDG_CONFIG_HOME is ignored
# on both platforms — verified against acli 1.3.30). This script creates a
# private HOME-like directory per site, copies your existing acli config
# into it, and pins `current_profile` in every config file that lists a
# profile for the requested site.
#
# The OAuth token itself is never in those yaml files, so each platform
# needs the wrapper to still reach the OS credential store:
#
#   macOS — the token is in the login Keychain (~/Library/Keychains), which
#     acli finds via $HOME. Overriding HOME would hide it, so the private
#     dir gets a `Library` symlink back to your real ~/Library.
#
#   Linux — the token is in the Secret Service (gnome-keyring, KWallet,
#     KeePassXC...), reached over the session D-Bus at
#     $DBUS_SESSION_BUS_ADDRESS. That is an environment variable, not a
#     path under $HOME, so overriding HOME does not sever access and no
#     symlink is needed. Verified: a secret stored via the Secret Service
#     reads back unchanged under an overridden HOME, and fails only when
#     DBUS_SESSION_BUS_ADDRESS is removed.
#
# No credential is copied on either platform; the private dir holds only
# config file copies (plus, on macOS, one symlink).
#
# LINUX PREREQUISITE: a running Secret Service. Headless boxes, containers
# and bare WSL usually have none, and there acli cannot store a token at
# all — with or without this wrapper. Install/start gnome-keyring (or
# equivalent), or use `acli jira auth login --site --email --token` in an
# environment that has one.
#
# PREREQUISITE: you must already be logged in to the target site with
# `acli jira auth login` (or confluence/admin equivalents) at least once,
# so a profile for that site exists in ~/.config/acli/*_config.yaml.
#
# USAGE:
#   ./setup-acli-wrapper.sh <alias> <site-domain>
#
# EXAMPLE:
#   ./setup-acli-wrapper.sh acme acme.atlassian.net
#   -> creates ~/.local/bin/acli-acme, pinned to acme.atlassian.net
#
# After setup, use `acli-acme` exactly like `acli`:
#   acli-acme jira workitem search --jql "..."
#
# Record the result in the project's AGENTS.md / CLAUDE.md so every future
# agent session in that project knows to use the wrapper instead of bare
# `acli` — this script only fixes the local machine, not what other agents
# assume. See the atlassian-cli skill's "record it in the project" section
# for the directive text to add.

set -eu

OS="$(uname -s)"
case "$OS" in
  Darwin|Linux) ;;
  *)
    echo "error: unsupported platform '$OS' — validated on macOS and Linux only." >&2
    echo "The mechanism needs acli to honour \$HOME for its config dir, plus a way" >&2
    echo "to keep reaching the OS credential store. Neither is verified here." >&2
    exit 1
    ;;
esac

ALIAS="${1:-}"
SITE="${2:-}"

if [ -z "$ALIAS" ] || [ -z "$SITE" ]; then
  echo "usage: $0 <alias> <site-domain>" >&2
  echo "example: $0 acme acme.atlassian.net" >&2
  exit 1
fi

case "$ALIAS" in
  *[!a-zA-Z0-9_-]*)
    echo "error: alias must contain only letters, digits, '-' or '_'" >&2
    exit 1
    ;;
esac

REAL_HOME="$HOME"
REAL_CONFIG="$REAL_HOME/.config/acli"
PRIVATE_HOME="$REAL_HOME/.acli-$ALIAS"
PRIVATE_CONFIG="$PRIVATE_HOME/.config/acli"

if [ ! -d "$REAL_CONFIG" ]; then
  echo "error: $REAL_CONFIG not found — run 'acli jira auth login' first." >&2
  exit 1
fi

if ! command -v acli >/dev/null 2>&1; then
  echo "error: 'acli' not found on PATH — install it first." >&2
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "error: python3 is required (used to rewrite current_profile in the yaml configs)." >&2
  exit 1
fi

if ! python3 -c 'import yaml' >/dev/null 2>&1; then
  echo "error: the python3 module 'yaml' (pyyaml) is required." >&2
  if [ "$OS" = "Darwin" ]; then
    echo "  install with: brew install pyyaml   (or: python3 -m pip install --user pyyaml)" >&2
  else
    echo "  install with: sudo apt install python3-yaml   (Debian/Ubuntu)" >&2
    echo "                sudo dnf install python3-pyyaml (Fedora/RHEL)" >&2
    echo "                sudo pacman -S python-yaml      (Arch)" >&2
  fi
  exit 1
fi

# Linux only: warn early if no Secret Service is reachable. acli stores its
# OAuth token there, so without one it cannot authenticate at all — this is
# not caused by the wrapper, but it will look like the wrapper's fault.
if [ "$OS" = "Linux" ] && [ -z "${DBUS_SESSION_BUS_ADDRESS:-}" ]; then
  echo "warning: DBUS_SESSION_BUS_ADDRESS is not set, so no Secret Service is" >&2
  echo "  reachable and acli has nowhere to read its OAuth token from. This affects" >&2
  echo "  bare 'acli' just as much as the wrapper. Common on headless servers," >&2
  echo "  containers and WSL without a keyring daemon." >&2
fi

mkdir -p "$PRIVATE_CONFIG"
cp -R "$REAL_CONFIG/." "$PRIVATE_CONFIG/"

# macOS only: the Keychain lives under ~/Library, which acli locates via
# $HOME — so the private HOME needs a way back to it. On Linux the token is
# reached over D-Bus instead, so there is nothing to link.
if [ "$OS" = "Darwin" ]; then
  if [ -e "$PRIVATE_HOME/Library" ] || [ -L "$PRIVATE_HOME/Library" ]; then
    rm -f "$PRIVATE_HOME/Library"
  fi
  ln -s "$REAL_HOME/Library" "$PRIVATE_HOME/Library"
fi

# Pin current_profile to the requested site in every config file that has a
# matching profile. Files with no profile for this site are left untouched
# (their current_profile still points at whatever it did in the real config,
# which is harmless — those products just aren't pinned by this wrapper).
PINNED=$(python3 - "$PRIVATE_CONFIG" "$SITE" <<'PYEOF'
import sys, glob, os

try:
    import yaml
except ImportError:
    sys.exit("error: python3 module 'yaml' (pyyaml) is required")

config_dir, site = sys.argv[1], sys.argv[2]
pinned_files = []

for path in sorted(glob.glob(os.path.join(config_dir, "*_config.yaml"))):
    with open(path) as f:
        data = yaml.safe_load(f)
    if not isinstance(data, dict):
        continue
    profiles = data.get("profiles")
    if not isinstance(profiles, list):
        continue
    match = next((p for p in profiles if isinstance(p, dict) and p.get("site") == site), None)
    if match is None:
        continue
    cloud_id = match.get("cloud_id")
    account_id = match.get("account_id")
    if not cloud_id or not account_id:
        continue
    data["current_profile"] = f"{cloud_id}:{account_id}"
    with open(path, "w") as f:
        yaml.safe_dump(data, f, default_flow_style=False, sort_keys=False)
    pinned_files.append(os.path.basename(path))

if not pinned_files:
    sys.exit(f"error: no profile for site '{site}' found in {config_dir} "
              f"— run 'acli jira auth login' against that site first")

print(",".join(pinned_files))
PYEOF
)

BIN_DIR="$REAL_HOME/.local/bin"
mkdir -p "$BIN_DIR"
WRAPPER="$BIN_DIR/acli-$ALIAS"

cat > "$WRAPPER" <<EOF
#!/bin/sh
# Generated by setup-acli-wrapper.sh — acli pinned to $SITE.
# Regenerate by re-running: setup-acli-wrapper.sh $ALIAS $SITE
exec env HOME="$PRIVATE_HOME" acli "\$@"
EOF
chmod +x "$WRAPPER"

echo "Created $WRAPPER (pinned to $SITE)"
echo "Pinned config files: $PINNED"
if [ "$OS" = "Darwin" ]; then
  echo "Keychain access: via $PRIVATE_HOME/Library -> $REAL_HOME/Library"
else
  echo "Secret Service access: via \$DBUS_SESSION_BUS_ADDRESS (unaffected by HOME)"
fi
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "note: $BIN_DIR is not on your PATH — add it to use 'acli-$ALIAS' directly." ;;
esac

# Prove the wrapper works rather than assuming it: a pinned wrapper that
# cannot reach the credential store still creates cleanly and only fails
# later, in the middle of real work.
echo
echo "Verifying..."
STATUS=$("$WRAPPER" jira auth status 2>&1) || true
if printf '%s' "$STATUS" | grep -qF "$SITE"; then
  echo "OK — '$WRAPPER jira auth status' reports $SITE"
else
  echo "WARNING — could not confirm $SITE from '$WRAPPER jira auth status':" >&2
  printf '%s\n' "$STATUS" | sed 's/^/  | /' >&2
  if [ "$OS" = "Linux" ]; then
    echo "  If this says unauthorized, the Secret Service is the usual cause:" >&2
    echo "  check that a keyring daemon is running and unlocked in this session." >&2
  fi
  echo "  The wrapper was still created; fix the cause and re-run this script." >&2
fi

echo
echo "Next, unless the project already names this wrapper: record it in the project's"
echo "AGENTS.md / CLAUDE.md, so every future agent session knows to use acli-$ALIAS"
echo "instead of bare acli here — see the atlassian-cli skill's 'record it in the"
echo "project' section for the template."
