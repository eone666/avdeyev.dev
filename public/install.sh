#!/bin/sh
# Downloads trusted checksums from avdeyev.dev and the binary from GitHub Releases.
# Verifies SHA-256 before execution; no sudo or permanent installation.
set -eu

# Trust is fixed here, never derived from a redirect or runtime argument.
tui_trusted_origin='https://avdeyev.dev'
tui_proto='=https'

run_portfolio() {
    case "$(uname -s)" in
        Darwin) tui_os=apple-darwin ;;
        Linux) tui_os=unknown-linux-musl ;;
        *) echo 'Supported systems: Linux and macOS.' >&2; return 1 ;;
    esac
    case "$(uname -m)" in
        arm64|aarch64) tui_arch=aarch64 ;;
        x86_64|amd64) tui_arch=x86_64 ;;
        *) echo 'Supported architectures: x86_64 and ARM64.' >&2; return 1 ;;
    esac
    if ! [ -r /dev/tty ] || ! [ -w /dev/tty ]; then
        echo 'An interactive terminal is required.' >&2; return 1
    fi
    tui_asset="avdeyev-tui-$tui_arch-$tui_os"
    tui_tmp=$(mktemp -d "${TMPDIR:-/tmp}/avdeyev-tui.XXXXXXXX")
    trap 'rm -rf "$tui_tmp"' EXIT
    trap 'exit 130' INT
    trap 'exit 143' HUP TERM
    # Do not follow redirects for the trust manifest, including HTTPS redirects.
    tui_status=$(curl -q -fsS --proto "$tui_proto" --tlsv1.2 --max-redirs 0 \
        --max-filesize 4096 --write-out '%{http_code}' \
        "$tui_trusted_origin/checksums.txt" -o "$tui_tmp/checksums.txt")
    if [ "$tui_status" != 200 ]; then echo 'Trusted checksum download failed.' >&2; return 1; fi
    tui_release=$(awk 'NR == 1 && NF == 2 && $1 == "release" {print $2}' "$tui_tmp/checksums.txt")
    case "$tui_release" in
        build-*) tui_commit=${tui_release#build-} ;;
        *) echo 'Invalid release in trusted manifest.' >&2; return 1 ;;
    esac
    case "$tui_commit" in
        *[!0-9a-f]*|'') echo 'Invalid release.' >&2; return 1 ;;
    esac
    if [ "${#tui_commit}" -ne 40 ]; then echo 'Invalid release.' >&2; return 1; fi
    tui_base="https://github.com/eone666/avdeyev.dev/releases/download/$tui_release"
    tui_expected=$(awk -v asset="$tui_asset" '
        NR == 1 {next}
        NF != 2 || length($1) != 64 || $1 ~ /[^0-9a-f]/ || $2 !~ /^[A-Za-z0-9_.-]+$/ {bad=1}
        seen[$2]++ {bad=1}
        $2 == asset {hash=$1; count++}
        END {if (bad || count != 1) exit 1; print hash}
    ' "$tui_tmp/checksums.txt") || { echo 'Invalid trusted checksums.' >&2; return 1; }
    echo "Downloading $tui_base/$tui_asset" >&2
    curl -q -fLsS --proto "$tui_proto" --proto-redir "$tui_proto" --tlsv1.2 "$tui_base/$tui_asset" -o "$tui_tmp/$tui_asset"
    if command -v sha256sum >/dev/null 2>&1; then
        tui_actual=$(sha256sum "$tui_tmp/$tui_asset" | awk '{print $1}')
    elif command -v shasum >/dev/null 2>&1; then
        tui_actual=$(shasum -a 256 "$tui_tmp/$tui_asset" | awk '{print $1}')
    else echo 'sha256sum or shasum is required.' >&2; return 1
    fi
    if [ "$tui_expected" != "$tui_actual" ]; then echo 'TUI checksum mismatch.' >&2; return 1; fi
    chmod 700 "$tui_tmp/$tui_asset"
    # A piped shell reads stdin from curl. The TUI must read the controlling TTY.
    "$tui_tmp/$tui_asset" </dev/tty >/dev/tty 2>/dev/tty
}
# Parse the whole script before running; no command consumes the curl pipe.
run_portfolio
