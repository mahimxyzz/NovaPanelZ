#!/usr/bin/env bash
# Give a Minecraft Java server a public address.
set -euo pipefail
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATH="$SRC/runtime/bin:$SRC/runtime/node/bin:$PATH"
die() { echo "✖ $*" >&2; exit 1; }

cat <<'MENU'

  1) Cloudflare Tunnel  your own domain; every player must run cloudflared
  2) playit.gg          players just type the address; nothing to install
  3) Stop a Cloudflare Minecraft tunnel
MENU
read -rp "Choose [1-3]: " c
if [[ $c == 2 ]]; then
    echo "In the panel open Admin > Playit, enable it, then use Playit on your server page."; exit 0
fi
read -rp "Server port [25565]: " PORT; PORT=${PORT:-25565}
[[ $PORT =~ ^[0-9]{1,5}$ ]] || die "Invalid port."
NAME="novapanel-mc-$PORT"
command -v pm2 >/dev/null || die "PM2 not found. Install the panel first."
if [[ $c == 3 ]]; then pm2 delete "$NAME"; pm2 save; exit 0; fi
[[ $c == 1 ]] || die "Unknown choice."

if ! command -v cloudflared >/dev/null; then
    case $(uname -m) in x86_64) A=amd64 ;; aarch64) A=arm64 ;; *) die "Unsupported CPU." ;; esac
    mkdir -p "$SRC/runtime/bin"
    curl -fL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$A" -o "$SRC/runtime/bin/cloudflared"
    chmod +x "$SRC/runtime/bin/cloudflared"
fi
CF=$(command -v cloudflared)
read -rp "Address players will use, e.g. mc.example.com (domain must be on Cloudflare): " HOST
[[ $HOST =~ ^[A-Za-z0-9.-]+\.[A-Za-z]{2,}$ ]] || die "Invalid domain."
[[ -f $HOME/.cloudflared/cert.pem ]] || { echo "Open the link below and pick your domain."; "$CF" tunnel login; }
"$CF" tunnel info "$NAME" >/dev/null 2>&1 || "$CF" tunnel create "$NAME"
"$CF" tunnel route dns "$NAME" "$HOST" || die "DNS failed. If $HOST already has a record, delete it in Cloudflare or pick another name."
CONF="$HOME/.cloudflared/$NAME.yml"
printf 'ingress:\n  - hostname: %s\n    service: tcp://localhost:%s\n  - service: http_status:404\n' "$HOST" "$PORT" > "$CONF"
pm2 delete "$NAME" >/dev/null 2>&1 || true
pm2 start "$CF" --name "$NAME" --interpreter none -- tunnel --config "$CONF" run "$NAME"
pm2 save

mkdir -p "$SRC/player-files"
printf '@echo off\r\necho Keep this window open. In Minecraft join: localhost:25565\r\ncloudflared access tcp --hostname %s --url localhost:25565\r\npause\r\n' "$HOST" > "$SRC/player-files/join-server.bat"
echo
echo "✔ Tunnel running."
echo "Send players $SRC/player-files/join-server.bat. They need cloudflared installed,"
echo "run the file, then join localhost:25565 in Minecraft."
