#!/usr/bin/env bash
# Test fixture for a fresh dbus-run-session + Xvfb. Never replace a running WM.
set -eu
if xprop -root _NET_SUPPORTING_WM_CHECK | grep -q 'window id'; then
    echo 'Use an isolated Xvfb without a window manager.' >&2
    exit 1
fi
base=$(mktemp -d /tmp/summon-test-wm-XXXXXXXX)
export HOME="$base" XDG_RUNTIME_DIR="$base" XDG_CONFIG_HOME="$base/config"
export XDG_DATA_HOME="$base/share" XDG_CACHE_HOME="$base/cache"
unset SESSION_MANAGER
GDK_BACKEND=x11 xfwm4 --compositor=off --vblank=off >"$base/xfwm.log" 2>&1 &
wm=$!
trap 'kill "$wm" 2>/dev/null || true' EXIT
for ((i=0;i<50;i++)); do
    if xprop -root _NET_SUPPORTING_WM_CHECK | grep -q 'window id'; then
        python3 -u tests/ui-desktop.py "$@"
        exit
    fi
    sleep 0.1
done
echo "Isolated window manager failed to start. See $base/xfwm.log" >&2
exit 1
