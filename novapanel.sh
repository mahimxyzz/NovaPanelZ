#!/usr/bin/env bash
# ==============================================================================
#  Aurelia - private server management
#  Install, run, repair and back up your panel.   bash novapanel.sh help
# ==============================================================================
set -euo pipefail

NOVA_VERSION="2.0.0"
NODE_PINNED="22.20.0"
APP_NAME_PM2="novapanel"
TUNNEL_PM2="novapanel-tunnel"
LEGACY_PM2=("ptero-js" "ptero-js-cloudflared")
SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -n "${APP_DIR:-}" ]]; then APP_DIR="${APP_DIR%/}"
elif [[ -f "$SRC_DIR/app.ts" ]]; then APP_DIR="$SRC_DIR"
else APP_DIR="/opt/novapanel"; fi
LOG_FILE="${NOVA_LOG:-${TMPDIR:-/tmp}/novapanel-setup-$(id -u).log}"
ASSUME_YES="${NOVA_YES:-0}"

# ---------------------------------------------------------------- look & feel --
# Change the look with:  bash novapanel.sh theme <name> ["Brand Name"]
THEMES=(neon matrix arctic amber mono)
THEME_FILE="${XDG_CONFIG_HOME:-${HOME:-/root}/.config}/novapanel/style"

TTY=0; [[ -t 1 && "${TERM:-dumb}" != "dumb" && -z "${NO_COLOR:-}" ]] && TTY=1
case "${LC_ALL:-${LC_CTYPE:-${LANG:-}}}" in *[Uu][Tt][Ff]*) UTF=1 ;; *) UTF=0 ;; esac
[[ "${NOVA_ASCII:-0}" == 1 ]] && UTF=0
TRUECOLOR=0; [[ "${COLORTERM:-}" == *truecolor* || "${COLORTERM:-}" == *24bit* ]] && TRUECOLOR=1

valid_theme() { local t; for t in "${THEMES[@]}"; do [[ "$t" == "$1" ]] && return 0; done; return 1; }
clean_brand() { local b="${1//[^A-Za-z0-9 ]/}"; printf '%s' "${b:0:14}"; }

# paint "R;G;B" 256code [fg|bg] -> escape sequence
paint() {
    local layer=38; [[ "${3:-fg}" == bg ]] && layer=48
    if (( TRUECOLOR )); then printf '\e[%s;2;%sm' "$layer" "$1"; else printf '\e[%s;5;%sm' "$layer" "$2"; fi
}

apply_theme() {
    local saved_theme="" saved_brand=""
    if [[ -r "$THEME_FILE" ]]; then { IFS= read -r saved_theme; IFS= read -r saved_brand; } <"$THEME_FILE" || true; fi
    THEME="${NOVA_THEME:-$saved_theme}"; valid_theme "$THEME" || THEME=neon
    BRAND="$(clean_brand "${NOVA_BRAND:-$saved_brand}")"; [[ -n "${BRAND// /}" ]] || BRAND="Aurelia"

    # accent and second accent (truecolor|256)
    local a a8 b b8
    case "$THEME" in
        neon)   a="34;211;238"  a8=45  b="244;114;182" b8=205 ;;
        matrix) a="74;222;128"  a8=78  b="190;242;100" b8=155 ;;
        arctic) a="147;197;253" a8=111 b="226;232;240" b8=254 ;;
        amber)  a="251;191;36"  a8=214 b="251;146;60"  b8=208 ;;
        mono)   a="229;229;229" a8=254 b="163;163;163" b8=248 ;;
    esac

    if (( TTY )); then
        R=$'\e[0m' B=$'\e[1m' D=$'\e[2m'
        V="$(paint "$a" "$a8")" C="$(paint "$b" "$b8")"
        BAR="$(paint "$a" "$a8" bg)$(paint "12;12;16" 233)$B" TAG="$(paint "$b" "$b8" bg)$(paint "12;12;16" 233)$B"
        G="$(paint "134;184;134" 108)" Y="$(paint "222;180;98" 179)" E="$(paint "214;106;106" 167)"
        M="$(paint "138;134;126" 245)" W="$(paint "244;244;245" 255)"
    else
        R="" B="" D="" V="" C="" BAR="" TAG="" G="" Y="" E="" M="" W=""
    fi
}
apply_theme

if (( UTF )); then
    I_OK="✓" I_NO="✕" I_WARN="!" I_DOT="■" I_PTR="»" I_SEL="▶" I_LINE="━" I_LEAD=" "
    SPIN=('▖' '▘' '▝' '▗')
else
    I_OK="+" I_NO="x" I_WARN="!" I_DOT="*" I_PTR=">" I_SEL=">" I_LINE="-" I_LEAD="."
    SPIN=('|' '/' '-' '\')
fi

say()  { printf '  %s\n' "$*"; }
ok()   { printf '  %s%s%s  %s\n' "$G" "$I_OK" "$R" "$*"; }
warn() { printf '  %s%s%s  %s\n' "$Y" "$I_WARN" "$R" "$*"; }
err()  { printf '  %s%s%s  %s\n' "$E" "$I_NO" "$R" "$*" >&2; }
hint() { printf '     %s%s%s\n' "$M" "$*" "$R"; }

WIDTH=62
rule() { local s=""; local i; for ((i = 0; i < ${1:-$WIDTH}; i++)); do s+="$I_LINE"; done; printf '%s' "$s"; }
bar() { # bar "colour" "left text" "right text"  - a solid full-width strip
    local gap=$(( WIDTH - ${#2} - ${#3} - 4 )); (( gap < 1 )) && gap=1
    printf '  %s  %s%*s%s  %s\n' "$1" "$2" "$gap" "" "$3" "$R"
}
card_open()  { local t="${1^^}"; printf '\n  %s %s %s\n' "$TAG" "$t" "$R"; }
card_line()  { printf '  %s%s%s %b\n' "$V" "$I_PTR" "$R" "${1:-}"; }
card_kv()    { card_line "$(printf '%s%-14s%s %s' "$M" "$1" "$R" "$2")"; }
card_close() { :; }

banner() {
    (( TTY )) && printf '\e[H\e[2J\e[3J'
    printf '\n'
    bar "$BAR" "${BRAND^^}  //  SERVER CONSOLE" "v$NOVA_VERSION"
    printf '  %s%s%s\n' "$C" "$(rule)" "$R"
}

title() { banner; printf '\n  %s%s %s%s\n' "$V$B" "$I_PTR$I_PTR" "${1^^}" "$R"; }

# run_step "label" command...  - progress animation, output goes to the log, stops on failure
STEP_NOW=0 STEP_TOTAL=0
run_step() {
    local label="$1"; shift
    local rc=0 i=0 pid began=$SECONDS tag=""
    if (( STEP_TOTAL )); then
        STEP_NOW=$((STEP_NOW + 1))
        tag="$(printf '%2d/%-2d  ' "$STEP_NOW" "$STEP_TOTAL")"
    fi
    printf '\n### %s\n' "$label" >>"$LOG_FILE"
    ( set -e; "$@" ) >>"$LOG_FILE" 2>&1 &
    pid=$!
    if (( TTY )); then
        while kill -0 "$pid" 2>/dev/null; do
            printf '\r\e[K  %s%s%s  %s%s%s%s %s%ss%s' "$V" "${SPIN[i++ % ${#SPIN[@]}]}" "$R" "$M" "$tag" "$R" "$label" "$M" "$((SECONDS - began))" "$R"
            sleep 0.12
        done
        printf '\r\e[K'
    fi
    wait "$pid" || rc=$?
    if (( rc == 0 )); then ok "$M$tag$R$label $M$((SECONDS - began))s$R"; return 0; fi
    err "$tag$label"
    hint "Last lines of ${LOG_FILE}:"
    tail -n 15 "$LOG_FILE" | sed 's/^/      /' >&2
    return "$rc"
}

# --------------------------------------------------------------------- prompts --
ask() { # ask VAR "Question" "default"
    local __v="$1" q="$2" def="${3:-}" a=""
    if [[ "$ASSUME_YES" == 1 ]]; then printf -v "$__v" '%s' "$def"; return 0; fi
    read -r -p "  ${V}${I_PTR}${R} ${q}${def:+ ${M}[${def}]${R}}  " a || { err "No input."; exit 1; }
    printf -v "$__v" '%s' "${a:-$def}"
}
confirm() { # confirm "Question" y|n
    local def="${2:-y}" a=""
    if [[ "$ASSUME_YES" == 1 ]]; then [[ "$def" == y ]]; return; fi
    read -r -p "  ${V}${I_PTR}${R} $1 ${M}$([[ $def == y ]] && echo '[Y/n]' || echo '[y/N]')${R} " a || return 1
    a="${a:-$def}"; [[ "${a,,}" == y || "${a,,}" == yes ]]
}

# choose "item|description"...  -> sets CHOICE (index), returns 1 on back/quit
CHOICE=0
choose() {
    local items=("$@") n=$# cur=0 i key rest label desc
    if (( ! TTY )) || [[ ! -t 0 ]]; then
        for i in "${!items[@]}"; do printf '  %2d) %s\n' "$((i + 1))" "${items[$i]%%|*}"; done
        printf '   0) Back\n'
        read -r -p "  Select: " key || return 1
        [[ "$key" =~ ^[0-9]+$ ]] && (( key >= 1 && key <= n )) || return 1
        CHOICE=$((key - 1)); return 0
    fi
    printf '\e[?25l'
    while true; do
        for i in "${!items[@]}"; do
            label="${items[$i]%%|*}"; desc="${items[$i]#*|}"
            if (( i == cur )); then
                local row; row="$(printf ' %s [%d] %-12s %-42s' "$I_SEL" "$((i + 1))" "$label" "$desc")"
                printf '\e[K  %s%s%s\n' "$BAR" "${row:0:WIDTH}" "$R"
            else
                printf '\e[K     %s[%s%d%s]%s %-12s %s%s%s\n' "$M" "$V" "$((i + 1))" "$M" "$R" "$label" "$M" "$desc" "$R"
            fi
        done
        printf '\e[K\n\e[K  %sUP/DOWN move  //  ENTER run  //  Q back%s\n' "$M" "$R"
        IFS= read -rsn1 key || { printf '\e[?25h'; return 1; }
        if [[ "$key" == $'\e' ]]; then
            rest=""; IFS= read -rsn2 -t 0.1 rest || true
            key="$key$rest"
        fi
        case "$key" in
            $'\e[A'|k) cur=$(( (cur - 1 + n) % n )) ;;
            $'\e[B'|j) cur=$(( (cur + 1) % n )) ;;
            "") CHOICE=$cur; printf '\e[?25h\n'; return 0 ;;
            q|Q|0|$'\e') printf '\e[?25h\n'; return 1 ;;
            [1-9]) (( key <= n )) && { CHOICE=$((key - 1)); printf '\e[?25h\n'; return 0; } ;;
        esac
        printf '\e[%dA' $((n + 2))
    done
}

# ------------------------------------------------------------------- detection --
as_root() {
    if [[ $(id -u) -eq 0 ]]; then "$@"
    elif command -v sudo >/dev/null 2>&1; then sudo "$@"
    else echo "root or sudo is required for: $*" >&2; return 1; fi
}
prime_sudo() { # ask for the password before any spinner hides the prompt
    if [[ $(id -u) -ne 0 ]] && command -v sudo >/dev/null 2>&1; then sudo -v || warn "sudo unavailable"; fi
}
use_runtime_path() {
    local d
    for d in "$APP_DIR/runtime/bin" "$APP_DIR/runtime/node/bin"; do
        [[ -d "$d" && ":$PATH:" != *":$d:"* ]] && PATH="$d:$PATH"
    done
    export PATH
}
node_bin() {
    local c v
    for c in "$APP_DIR/runtime/node/bin/node" "$(command -v node 2>/dev/null || true)"; do
        [[ -n "$c" && -x "$c" ]] || continue
        v="$("$c" -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
        (( v >= 22 )) && { echo "$c"; return 0; }
    done
    return 1
}
java_bin() {
    local c
    for c in "$APP_DIR"/runtime/java/temurin-{21,25,17}/bin/java "$(command -v java 2>/dev/null || true)"; do
        [[ -n "$c" && -x "$c" ]] && { echo "$c"; return 0; }
    done
    return 1
}
pm2_bin() { use_runtime_path; command -v pm2 2>/dev/null; }

# pm2_info NAME -> "status|restarts|memoryMB|cwd"
pm2_info() {
    local p n
    p="$(pm2_bin)" || { echo "no-pm2|0|0|"; return 0; }
    n="$(node_bin)" || { echo "unknown|0|0|"; return 0; }
    "$p" jlist 2>/dev/null | "$n" -e '
        let s = "";
        process.stdin.on("data", (d) => (s += d)).on("end", () => {
            let a;
            const at = s.search(/\[\s*(\{|\])/);
            try { a = JSON.parse(s.slice(at)).find((x) => x.name === process.argv[1]); } catch {}
            const e = (a && a.pm2_env) || {};
            console.log([a ? e.status : "not-added", e.restart_time || 0, Math.round(((a && a.monit && a.monit.memory) || 0) / 1048576), e.pm_cwd || ""].join("|"));
        });' "$1" || echo "unknown|0|0|"
}
pm2_state() { local i; i="$(pm2_info "${1:-$APP_NAME_PM2}")"; echo "${i%%|*}"; }

state_badge() {
    case "$1" in
        online)    printf '%s%s In service%s' "$G" "$I_DOT" "$R" ;;
        errored)   printf '%s%s Fault, run Repair%s' "$E" "$I_DOT" "$R" ;;
        stopped|stopping) printf '%s%s Suspended%s' "$Y" "$I_DOT" "$R" ;;
        launching|"waiting restart") printf '%s%s Preparing%s' "$Y" "$I_DOT" "$R" ;;
        not-added) printf '%s%s Not launched%s' "$M" "$I_DOT" "$R" ;;
        no-pm2)    printf '%s%s PM2 not installed%s' "$M" "$I_DOT" "$R" ;;
        *)         printf '%s%s %s%s' "$Y" "$I_DOT" "$1" "$R" ;;
    esac
}

env_get() {
    [[ -f "$APP_DIR/.env" ]] || return 0
    grep -E "^$1=" "$APP_DIR/.env" | head -n1 | cut -d= -f2- | tr -d "\"'\r" || true
}
env_set() {
    local f="$APP_DIR/.env"
    if grep -qE "^$1=" "$f"; then sed -i "s|^$1=.*|$1=$2|" "$f"; else printf '%s=%s\n' "$1" "$2" >>"$f"; fi
}
panel_port() { local p; p="$(env_get PORT)"; echo "${p:-3000}"; }
is_installed() { [[ -f "$APP_DIR/.env" && -d "$APP_DIR/node_modules" ]]; }
port_busy() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }
free_port() { local p="$1"; while port_busy "$p"; do p=$((p + 1)); done; echo "$p"; }
server_ip() {
    local ip=""
    ip="$(curl -fsS --max-time 3 https://api.ipify.org 2>/dev/null || true)"
    [[ -z "$ip" ]] && ip="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
    echo "${ip:-127.0.0.1}"
}
require_app() {
    [[ -f "$APP_DIR/app.ts" ]] && is_installed && return 0
    err "$BRAND is not installed in $APP_DIR yet. Choose Set up first."
    return 1
}
nova_cli() { use_runtime_path; (cd "$APP_DIR" && "$(node_bin)" --import tsx --disable-warning=ExperimentalWarning scripts/nova-cli.ts "$@"); }

# ---------------------------------------------------------------- provisioning --
step_system_tools() {
    local need=() t
    for t in curl tar xz unzip openssl git python3; do command -v "$t" >/dev/null 2>&1 || need+=("$t"); done
    python3 -c "import ensurepip" >/dev/null 2>&1 || need+=(python3-venv)
    (( ${#need[@]} == 0 )) && return 0
    if command -v apt-get >/dev/null 2>&1; then
        export DEBIAN_FRONTEND=noninteractive
        as_root apt-get update -qq
        as_root apt-get install -y -qq curl ca-certificates tar xz-utils unzip openssl git procps python3 python3-venv python3-pip
    elif command -v dnf >/dev/null 2>&1; then as_root dnf install -y -q python3 curl ca-certificates tar xz unzip openssl git procps-ng
    elif command -v yum >/dev/null 2>&1; then as_root yum install -y -q python3 curl ca-certificates tar xz unzip openssl git procps-ng
    elif command -v apk >/dev/null 2>&1; then as_root apk add --no-cache bash python3 curl ca-certificates tar xz unzip openssl git procps
    else echo "Install these first: ${need[*]}"; return 1; fi
}
step_project_files() {
    if [[ "$SRC_DIR" != "$APP_DIR" && -f "$SRC_DIR/app.ts" && ! -f "$APP_DIR/app.ts" ]]; then
        mkdir -p "$APP_DIR"
        tar -C "$SRC_DIR" --exclude=node_modules --exclude=.env --exclude='storage/*.sqlite*' -cf - . | tar -C "$APP_DIR" -xf -
    fi
    [[ -f "$APP_DIR/app.ts" ]] || { echo "Panel files not found. Run novapanel.sh from inside the unzipped folder."; return 1; }
    mkdir -p "$APP_DIR"/storage/{servers,backups,logs} "$APP_DIR"/runtime/java
}
step_node() {
    node_bin >/dev/null && return 0
    local arch tmp
    case "$(uname -m)" in x86_64|amd64) arch=x64 ;; aarch64|arm64) arch=arm64 ;; *) echo "Unsupported CPU: $(uname -m)"; return 1 ;; esac
    tmp="$(mktemp)"
    curl -fsSL "https://nodejs.org/dist/v${NODE_PINNED}/node-v${NODE_PINNED}-linux-${arch}.tar.xz" -o "$tmp"
    mkdir -p "$APP_DIR/runtime/node"
    tar -xJf "$tmp" -C "$APP_DIR/runtime/node" --strip-components=1
    rm -f "$tmp"
}
step_java() {
    java_bin >/dev/null && return 0
    local arch tmp dest="$APP_DIR/runtime/java/temurin-21"
    case "$(uname -m)" in x86_64|amd64) arch=x64 ;; aarch64|arm64) arch=aarch64 ;; *) echo "Unsupported CPU: $(uname -m)"; return 1 ;; esac
    tmp="$(mktemp)"
    curl -fsSL "https://api.adoptium.net/v3/binary/latest/21/ga/linux/${arch}/jre/hotspot/normal/eclipse" -o "$tmp"
    mkdir -p "$dest"
    tar -xzf "$tmp" -C "$dest" --strip-components=1
    rm -f "$tmp"
}
step_pm2() {
    use_runtime_path
    command -v pm2 >/dev/null 2>&1 && return 0
    local npm; npm="$(dirname "$(node_bin)")/npm"
    if [[ -w "$("$npm" prefix -g)/lib" ]]; then "$npm" install -g pm2
    else as_root env "PATH=$PATH" "$npm" install -g pm2; fi
    command -v pm2 >/dev/null 2>&1
}
step_dependencies() {
    use_runtime_path
    cd "$APP_DIR"
    # node_modules copied from Windows/macOS has the wrong binaries and crashes on start
    if [[ -d node_modules ]] && ! "$(node_bin)" --import tsx -e 0 >/dev/null 2>&1; then rm -rf node_modules; fi
    "$(dirname "$(node_bin)")/npm" install --omit=dev --no-audit --no-fund
}
step_env() {
    local port="$1"
    if [[ ! -f "$APP_DIR/.env" ]]; then
        cp "$APP_DIR/.env.example" "$APP_DIR/.env"
        env_set APP_KEY "\"$(openssl rand -hex 32)\""
        env_set JWT_SECRET "\"$(openssl rand -hex 32)\""
        env_set DB_CONNECTION sqlite
    fi
    env_set NODE_ENV production
    env_set PORT "$port"
    env_set APP_URL "\"http://localhost:$port\""
    local j; j="$(java_bin || true)"
    [[ -n "$j" ]] && env_set DEFAULT_JAVA_PATH "$j"
    chmod 600 "$APP_DIR/.env"
}
step_port_permission() {
    local port; port="$(panel_port)"
    if (( port < 1024 )) && [[ $(id -u) -ne 0 ]]; then
        command -v setcap >/dev/null 2>&1 || { echo "Port $port needs root. Pick a port above 1023."; return 1; }
        as_root setcap 'cap_net_bind_service=+ep' "$(readlink -f "$(node_bin)")"
    fi
}

# --------------------------------------------------------------------- service --
pm2_persist() {
    local p; p="$(pm2_bin)"
    "$p" save >/dev/null 2>&1 || true
    if [[ -d /run/systemd/system && $(id -u) -eq 0 ]]; then "$p" startup systemd -u root --hp "$HOME" >/dev/null 2>&1 || true
    elif [[ -d /etc/cron.d && -w /etc/cron.d ]]; then
        # No systemd (containers, many VPS): bring the saved PM2 apps back after a reboot.
        printf '@reboot %s PATH=%s HOME=%s %s resurrect >/dev/null 2>&1\n' "$(id -un)" "$PATH" "$HOME" "$p" >/etc/cron.d/novapanel-resurrect
    fi
}
step_start() {
    use_runtime_path
    cd "$APP_DIR"
    local p; p="$(pm2_bin)"
    "$p" delete "$APP_NAME_PM2" >/dev/null 2>&1 || true
    rm -f "${PM2_HOME:-$HOME/.pm2}/logs/$APP_NAME_PM2"-*.log
    NOVA_NODE="$(node_bin)" "$p" start ecosystem.config.cjs
    sleep 4
    # A PM2 background process started from a folder that was since moved or deleted
    # cannot launch anything. Restart it from the current PM2 and try again.
    if pm2_daemon_stale; then
        echo "PM2 is running from files that no longer exist; restarting it."
        "$p" delete "$APP_NAME_PM2" >/dev/null 2>&1 || true
        "$p" kill
        "$p" resurrect || true
        "$p" delete "$APP_NAME_PM2" >/dev/null 2>&1 || true
        rm -f "${PM2_HOME:-$HOME/.pm2}/logs/$APP_NAME_PM2"-*.log
        NOVA_NODE="$(node_bin)" "$p" start ecosystem.config.cjs
    fi
    pm2_persist
}
pm2_daemon_stale() {
    grep -qs "Cannot find module .*ProcessContainer" "${PM2_HOME:-$HOME/.pm2}/logs/$APP_NAME_PM2"-*.log
}
step_health() {
    local port i state; port="$(panel_port)"
    for i in $(seq 1 40); do
        state="$(pm2_state)"
        [[ "$state" == errored ]] && break
        # require PM2 "online" too, so another program on the port cannot pass the check
        if [[ "$state" == online ]] && (( i > 3 )) && curl -fsS "http://127.0.0.1:$port/healthz" >/dev/null 2>&1; then return 0; fi
        sleep 1
    done
    echo "Panel did not come up (PM2: $(pm2_state)). Recent panel log:"
    show_errors 12
    return 1
}
show_errors() {
    local f="${PM2_HOME:-$HOME/.pm2}/logs"
    cat "$f/${APP_NAME_PM2}-out.log" "$f/${APP_NAME_PM2}-error.log" 2>/dev/null | grep -E 'ERROR|Error|EADDR|EACCES|Cannot' | tail -n "${1:-8}" || true
}
start_and_verify() {
    run_step "Starting panel with PM2" step_start
    run_step "Health check on port $(panel_port)" step_health
}

# ----------------------------------------------------- moving from an old copy --
import_legacy() {
    local p info cwd=""
    p="$(pm2_bin)" || return 0
    info="$(pm2_info "${LEGACY_PM2[0]}")"
    [[ "${info%%|*}" == not-added || "${info%%|*}" == unknown ]] && return 0
    cwd="${info##*|}"
    warn "An older panel is registered in PM2 (${LEGACY_PM2[0]}${cwd:+, $cwd})."
    confirm "Stop it so it does not block the port? (its files are kept)" y || return 0
    "$p" delete "${LEGACY_PM2[0]}" >/dev/null 2>&1 || true
    "$p" save >/dev/null 2>&1 || true
    if [[ -n "$cwd" && "$cwd" != "$APP_DIR" && -f "$cwd/.env" && ! -f "$APP_DIR/.env" ]] &&
        confirm "Copy its accounts, settings and server files into $BRAND?" y; then
        mkdir -p "$APP_DIR/storage"
        cp -a "$cwd/storage/." "$APP_DIR/storage/"
        cp -a "$cwd/.env" "$APP_DIR/.env"
        ok "Old data copied. Original left untouched in $cwd"
    fi
}

# --------------------------------------------------------------------- actions --
prompt_admin() {
    ADMIN_EMAIL="${NOVA_ADMIN_EMAIL:-}" ADMIN_USER="${NOVA_ADMIN_USER:-}" ADMIN_PASS="${NOVA_ADMIN_PASS:-}"
    while [[ ! "$ADMIN_EMAIL" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]]; do
        [[ "$ASSUME_YES" == 1 ]] && { err "Set NOVA_ADMIN_EMAIL, NOVA_ADMIN_USER and NOVA_ADMIN_PASS."; return 1; }
        ask ADMIN_EMAIL "Admin email"
    done
    while [[ ! "$ADMIN_USER" =~ ^[a-zA-Z0-9_.-]{2,32}$ ]]; do
        [[ "$ASSUME_YES" == 1 ]] && { err "NOVA_ADMIN_USER is missing or invalid."; return 1; }
        ask ADMIN_USER "Admin username" admin
    done
    while (( ${#ADMIN_PASS} < 8 )); do
        [[ "$ASSUME_YES" == 1 ]] && { err "NOVA_ADMIN_PASS needs 8+ characters."; return 1; }
        local again=""
        read -r -s -p "  ${V}${I_PTR}${R} Password ${M}[8+ characters]${R}  " ADMIN_PASS || return 1; printf '\n'
        read -r -s -p "  ${V}${I_PTR}${R} Repeat password  " again || return 1; printf '\n'
        [[ "$ADMIN_PASS" == "$again" ]] || { err "Passwords do not match."; ADMIN_PASS=""; }
    done
}

has_admin() {
    [[ -f "$APP_DIR/.env" ]] || return 1
    [[ "$(env_get DB_CONNECTION)" == mysql ]] && return 0
    local n; n="$(node_bin)" || return 1
    "$n" --disable-warning=ExperimentalWarning -e '
        const { DatabaseSync } = require("node:sqlite");
        const db = new DatabaseSync(process.argv[1], { readOnly: true });
        process.exit(db.prepare("SELECT 1 FROM users WHERE root_admin = 1 LIMIT 1").get() ? 0 : 1);
    ' "$APP_DIR/storage/database.sqlite" 2>/dev/null
}

action_install() {
    preflight
    title "Set up"
    use_runtime_path
    import_legacy
    local port def=80 have_admin=0
    [[ $(id -u) -ne 0 ]] && def=8080
    if [[ -f "$APP_DIR/.env" ]]; then def="$(panel_port)"; fi
    if has_admin; then have_admin=1; fi
    [[ "$(pm2_state)" != online ]] && def="$(free_port "$def")"
    while true; do
        ask port "Panel port" "${NOVA_PORT:-$def}"
        if [[ ! "$port" =~ ^[0-9]+$ ]] || (( port < 1 || port > 65535 )); then err "Enter a number from 1 to 65535."
        elif port_busy "$port" && ! { [[ "$(pm2_state)" == online ]] && [[ "$port" == "$(panel_port)" ]]; }; then
            err "Port $port is already used by another program. Try $(free_port "$port")."
        else break; fi
        [[ "$ASSUME_YES" == 1 ]] && return 1
    done
    local make_admin=1
    if (( have_admin )) && ! confirm "Existing data found. Create or reset an admin account too?" n; then make_admin=0; fi
    (( make_admin )) && prompt_admin

    card_open "Ready to install"
    card_kv "Folder" "$APP_DIR"
    card_kv "Port" "$port"
    card_kv "Database" "$([[ -f "$APP_DIR/.env" ]] && env_get DB_CONNECTION || echo sqlite)"
    (( make_admin )) && card_kv "Admin" "$ADMIN_USER <$ADMIN_EMAIL>"
    card_close
    confirm "Continue?" y || { warn "Cancelled."; return 0; }
    printf '\n'
    : >"$LOG_FILE"; chmod 600 "$LOG_FILE"
    prime_sudo
    STEP_NOW=0 STEP_TOTAL=$((11 + make_admin))
    run_step "System tools" step_system_tools
    run_step "Panel files" step_project_files
    run_step "Node.js 22+" step_node
    use_runtime_path
    run_step "Java runtime" step_java
    run_step "PM2 process manager" step_pm2
    run_step "Configuration" step_env "$port"
    run_step "Dependencies" step_dependencies
    run_step "Database" nova_cli seed
    (( make_admin )) && run_step "Admin account" nova_cli create-admin "$ADMIN_EMAIL" "$ADMIN_USER" "$ADMIN_PASS"
    run_step "Port permission" step_port_permission
    start_and_verify
    STEP_TOTAL=0

    card_open "$BRAND is live"
    card_kv "Address" "${C}http://$(server_ip):$port${R}"
    (( make_admin )) && card_kv "Login" "$ADMIN_USER"
    card_kv "Logs" "bash novapanel.sh logs"
    card_close
}

action_update() {
    title "Upgrade"
    require_app
    : >"$LOG_FILE"; prime_sudo
    action_backup quiet
    if [[ -n "${NOVA_REPO:-}" ]]; then
        [[ -d "$APP_DIR/.git" ]] || { err "$APP_DIR is not a git clone of $NOVA_REPO."; return 1; }
        run_step "Downloading latest code" git -C "$APP_DIR" pull --ff-only "$NOVA_REPO"
    elif [[ "$SRC_DIR" != "$APP_DIR" && -f "$SRC_DIR/app.ts" ]]; then
        run_step "Copying new files from $SRC_DIR" step_overlay
    else
        hint "No new source given (set NOVA_REPO, or run novapanel.sh from a newer copy)."
        hint "Refreshing dependencies and database instead."
    fi
    run_step "Dependencies" step_dependencies
    run_step "Database migrations" nova_cli migrate
    start_and_verify
}
step_overlay() {
    tar -C "$SRC_DIR" --exclude=node_modules --exclude=.env --exclude=storage --exclude=runtime -cf - . | tar -C "$APP_DIR" -xf -
}

action_admin() {
    title "Accounts"
    require_app
    hint "An existing email gets its password reset."
    prompt_admin
    run_step "Saving account" nova_cli create-admin "$ADMIN_EMAIL" "$ADMIN_USER" "$ADMIN_PASS"
}

action_start()   { require_app; prime_sudo; run_step "Port permission" step_port_permission; start_and_verify; }
action_stop()    { local p; p="$(pm2_bin)" || { err "PM2 is not installed."; return 1; }; run_step "Stopping panel" "$p" stop "$APP_NAME_PM2"; }
action_restart() { action_start; }

action_status() {
    title "Condition"
    local info state restarts mem cwd java
    info="$(pm2_info "$APP_NAME_PM2")"
    IFS='|' read -r state restarts mem cwd <<<"$info"
    card_open "Service"
    card_kv "State" "$(state_badge "$state")"
    card_kv "Installed" "$(is_installed && echo yes || echo no)"
    card_kv "Address" "http://127.0.0.1:$(panel_port)"
    card_kv "Memory" "${mem} MB"
    card_kv "Restarts" "$restarts"
    card_kv "Folder" "$APP_DIR"
    card_close
    card_open "Runtime"
    card_kv "Node.js" "$(n="$(node_bin)" && "$n" -v || echo missing)"
    java="$(java_bin || true)"
    card_kv "Java" "$([[ -n "$java" ]] && "$java" -version 2>&1 | grep -m1 " version " || echo missing)"
    card_kv "Tunnel" "$(state_badge "$(pm2_state "$TUNNEL_PM2")")"
    card_kv "Disk free" "$(df -h "$APP_DIR" 2>/dev/null | awk 'NR==2{print $4}' || echo '?')"
    card_close
    [[ "$state" == errored ]] && { printf '\n'; err "Recent errors:"; show_errors; hint "Fix automatically: bash novapanel.sh doctor"; }
    return 0
}

action_logs() {
    local p; p="$(pm2_bin)" || { err "PM2 is not installed."; return 1; }
    "$p" logs "$APP_NAME_PM2" --lines "${1:-40}" --nostream
    hint "Follow live with: pm2 logs $APP_NAME_PM2"
}

action_doctor() {
    title "Repair"
    [[ -f "$APP_DIR/app.ts" ]] || { err "No panel files in $APP_DIR."; return 1; }
    use_runtime_path
    local problems=0 need_deps=0 need_env=0 need_port=0 port state
    bad() { err "$1"; problems=$((problems + 1)); }
    if node_bin >/dev/null; then ok "Node.js $("$(node_bin)" -v)"; else bad "Node.js 22+ is missing"; fi
    if [[ -d "$APP_DIR/node_modules" ]] && node_bin >/dev/null && (cd "$APP_DIR" && "$(node_bin)" --import tsx -e 0 >/dev/null 2>&1); then
        ok "Dependencies load"; else bad "Dependencies are missing or broken"; need_deps=1; fi
    if [[ -f "$APP_DIR/.env" ]]; then ok ".env present"; else bad ".env is missing"; need_env=1; fi
    if java_bin >/dev/null; then ok "Java found"; else bad "Java is missing (Minecraft servers cannot start)"; fi
    if pm2_bin >/dev/null; then ok "PM2 installed"; else bad "PM2 is missing"; fi
    if [[ -w "$APP_DIR/storage" ]] || mkdir -p "$APP_DIR/storage" 2>/dev/null; then ok "Storage is writable"; else bad "Storage folder is not writable"; fi
    port="$(panel_port)"; state="$(pm2_state)"
    if [[ "$state" != online ]] && port_busy "$port"; then bad "Port $port is taken by another program"; need_port=1; else ok "Port $port"; fi
    case "$state" in
        online) ok "Service is online" ;;
        *) bad "Service is $state"; [[ "$state" == errored ]] && show_errors 5 | sed 's/^/      /' ;;
    esac
    printf '\n'
    if (( problems == 0 )); then ok "Everything looks healthy."; return 0; fi
    confirm "Fix $problems problem(s) and restart the panel?" y || return 0
    : >"$LOG_FILE"; prime_sudo
    run_step "System tools" step_system_tools
    run_step "Node.js" step_node
    use_runtime_path
    run_step "Java runtime" step_java
    run_step "PM2" step_pm2
    if (( need_port )); then port="$(free_port "$port")"; warn "Moving the panel to port $port"; fi
    if (( need_env || need_port )); then run_step "Configuration" step_env "$port"; fi
    if (( need_deps )); then run_step "Dependencies" step_dependencies; fi
    run_step "Database" nova_cli seed
    run_step "Port permission" step_port_permission
    start_and_verify
    ok "Repaired. Panel is at http://$(server_ip):$port"
    (( need_env )) && warn "A new .env was created: add an admin with: bash novapanel.sh admin"
    return 0
}

action_port() {
    title "Port"
    require_app
    local port="${1:-}"
    [[ -n "$port" ]] || ask port "New port" "$(panel_port)"
    if [[ ! "$port" =~ ^[0-9]+$ ]] || (( port < 1 || port > 65535 )); then err "Invalid port."; return 1; fi
    [[ "$port" != "$(panel_port)" ]] && port_busy "$port" && { err "Port $port is in use. Free port: $(free_port "$port")"; return 1; }
    prime_sudo
    run_step "Saving port $port" step_env "$port"
    run_step "Port permission" step_port_permission
    start_and_verify
}

backup_dir() {
    local d="${BACKUP_ROOT:-/var/backups/novapanel}"
    mkdir -p "$d" 2>/dev/null && [[ -w "$d" ]] || d="$HOME/novapanel-backups"
    mkdir -p "$d"; echo "$d"
}
step_backup() { # step_backup FILE with_servers
    local tmp; tmp="$(mktemp -d)"
    cp "$APP_DIR/.env" "$tmp/.env"
    mkdir -p "$tmp/storage"
    [[ -f "$APP_DIR/storage/.panel-secrets.json" ]] && cp "$APP_DIR/storage/.panel-secrets.json" "$tmp/storage/"
    if [[ "$(env_get DB_CONNECTION)" == mysql ]]; then
        nova_cli db-backup "$tmp"
    elif [[ -f "$APP_DIR/storage/database.sqlite" ]]; then
        # VACUUM INTO gives a consistent copy while the panel is running
        "$(node_bin)" --disable-warning=ExperimentalWarning -e '
            const { DatabaseSync } = require("node:sqlite");
            new DatabaseSync(process.argv[1]).exec("VACUUM INTO \x27" + process.argv[2].replace(/\x27/g, "\x27\x27") + "\x27");
        ' "$APP_DIR/storage/database.sqlite" "$tmp/storage/database.sqlite"
    fi
    local extra=()
    [[ "$2" == yes && -d "$APP_DIR/storage/servers" ]] && extra=(-C "$APP_DIR" storage/servers)
    tar -czf "$1" -C "$tmp" . "${extra[@]}"
    chmod 600 "$1"; rm -rf "$tmp"
}
action_backup() {
    [[ "${1:-}" == quiet ]] || title "Archive"
    require_app
    local servers=no f
    if [[ "${1:-}" != quiet ]] && confirm "Include Minecraft server files? (can be large)" n; then servers=yes; fi
    f="$(backup_dir)/novapanel-$(date +%Y%m%d-%H%M%S).tar.gz"
    run_step "Writing backup" step_backup "$f" "$servers"
    hint "$f"
}
action_restore() {
    title "Recover"
    require_app
    local f="${1:-}" files=()
    if [[ -z "$f" ]]; then
        mapfile -t files < <(ls -1t "$(backup_dir)"/novapanel-*.tar.gz 2>/dev/null | head -n 9)
        (( ${#files[@]} )) || { warn "No backups in $(backup_dir)"; return 0; }
        local items=() x
        for x in "${files[@]}"; do items+=("$(basename "$x" .tar.gz)|$(du -h "$x" | cut -f1)"); done
        choose "${items[@]}" || return 0
        f="${files[$CHOICE]}"
    fi
    [[ -f "$f" ]] || { err "No such file: $f"; return 1; }
    warn "This replaces the current database and .env."
    confirm "Restore $(basename "$f")?" n || return 0
    action_backup quiet
    local p; p="$(pm2_bin)" && "$p" stop "$APP_NAME_PM2" >/dev/null 2>&1 || true
    run_step "Removing old database journals" rm -f "$APP_DIR"/storage/database.sqlite-{wal,shm,journal}
    run_step "Extracting backup" tar -xzf "$f" -C "$APP_DIR"
    if [[ "$(env_get DB_CONNECTION)" == mysql ]]; then
        warn "MySQL: import the dump with: npx tsx scripts/nova-cli.ts db-restore <file.sql>"
    fi
    start_and_verify
}

action_java() {
    title "Java"
    require_app
    local vers=(8 11 17 21 25)
    choose "Java 8|Minecraft 1.8 - 1.16" "Java 11|older modded servers" "Java 17|Minecraft 1.18 - 1.20.4" \
        "Java 21|Minecraft 1.20.5 and newer" "Java 25|newest releases" || return 0
    : >"$LOG_FILE"
    run_step "Installing Java ${vers[$CHOICE]}" nova_cli java-install "${vers[$CHOICE]}"
}

# ------------------------------------------------------------ cloudflare tunnel --
step_cloudflared() {
    use_runtime_path
    command -v cloudflared >/dev/null 2>&1 && return 0
    local arch
    case "$(uname -m)" in x86_64|amd64) arch=amd64 ;; aarch64|arm64) arch=arm64 ;; armv7l|armhf) arch=arm ;; *) return 1 ;; esac
    mkdir -p "$APP_DIR/runtime/bin"
    curl -fsSL "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-$arch" -o "$APP_DIR/runtime/bin/cloudflared"
    chmod +x "$APP_DIR/runtime/bin/cloudflared"
}
parse_token() { # accepts a raw token or a whole "cloudflared service install <token>" line
    local c t
    c="$(printf '%s' "$1" | tr -d "\r\"'\`" | sed -E $'s/\x1b\\[[0-9;?]*[ -\\/]*[@-~]//g' | tr '\n\t' '  ')"
    t="$(printf '%s' "$c" | grep -Eo 'eyJ[A-Za-z0-9_+/=-]{20,}' | tail -n1 || true)"
    [[ -z "$t" ]] && t="$(printf '%s' "$c" | grep -Eo '[A-Za-z0-9_+/=-]{40,}' | tail -n1 || true)"
    [[ -n "$t" ]] && printf '%s' "$t"
}
tunnel_url() {
    local d="${PM2_HOME:-$HOME/.pm2}/logs"
    cat "$d/$TUNNEL_PM2"-*.log 2>/dev/null | grep -Eo 'https://[a-zA-Z0-9-]+\.trycloudflare\.com' | tail -n1 || true
}
action_tunnel() {
    title "Tunnel"
    local mode="${1:-}" p token="" url=""
    if [[ -z "$mode" ]]; then
        choose "Quick tunnel|free trycloudflare.com address" "Named tunnel|your own domain, needs a token" \
            "Show status|address and recent log" "Remove tunnel|stop and delete" || return 0
        local modes=(quick token status stop); mode="${modes[$CHOICE]}"
    fi
    case "$mode" in
        status)
            card_open "Tunnel"; card_kv "Service" "$(state_badge "$(pm2_state "$TUNNEL_PM2")")"
            url="$(tunnel_url)"; [[ -n "$url" ]] && card_kv "Address" "$url"; card_close
            p="$(pm2_bin)" && "$p" logs "$TUNNEL_PM2" --lines 15 --nostream || true ;;
        stop)
            p="$(pm2_bin)" || return 0
            "$p" delete "$TUNNEL_PM2" >/dev/null 2>&1 || true; "$p" save >/dev/null 2>&1 || true
            ok "Tunnel removed." ;;
        quick|token)
            if [[ "$mode" == token ]]; then
                local raw="${2:-${CLOUDFLARE_TOKEN:-}}"
                [[ -n "$raw" ]] || ask raw "Paste the tunnel token or install command"
                token="$(parse_token "$raw")" || { err "That does not look like a tunnel token."; return 1; }
            fi
            : >"$LOG_FILE"; prime_sudo
            run_step "System tools" step_system_tools
            run_step "Node.js" step_node
            run_step "PM2" step_pm2
            run_step "cloudflared" step_cloudflared
            use_runtime_path
            p="$(pm2_bin)"
            "$p" delete "$TUNNEL_PM2" >/dev/null 2>&1 || true
            rm -f "${PM2_HOME:-$HOME/.pm2}/logs/$TUNNEL_PM2"-*.log
            if [[ "$mode" == token ]]; then
                TUNNEL_TOKEN="$token" run_step "Starting named tunnel" "$p" start "$(command -v cloudflared)" --interpreter none --name "$TUNNEL_PM2" -- tunnel --no-autoupdate run
                hint "In Cloudflare, point your public hostname to http://127.0.0.1:$(panel_port)"
            else
                run_step "Starting quick tunnel" "$p" start "$(command -v cloudflared)" --interpreter none --name "$TUNNEL_PM2" -- tunnel --no-autoupdate --url "http://127.0.0.1:$(panel_port)"
                local i
                for i in $(seq 1 20); do url="$(tunnel_url)"; [[ -n "$url" ]] && break; sleep 1; done
                if [[ -n "$url" ]]; then ok "Public address: $url"; else warn "No address yet. Check: bash novapanel.sh tunnel status"; fi
            fi
            pm2_persist ;;
        *) err "Use: tunnel quick|token|status|stop"; return 1 ;;
    esac
}

action_uninstall() {
    title "Remove"
    # Only ever delete a folder that is recognisably this panel.
    [[ -f "$APP_DIR/app.ts" && -f "$APP_DIR/novapanel.sh" && -f "$APP_DIR/ecosystem.config.cjs" ]] || { err "$APP_DIR does not look like a $BRAND install. Nothing removed."; return 1; }
    case "$APP_DIR" in /|/root|/home|/opt|"$HOME") err "Refusing to delete $APP_DIR"; return 1 ;; esac
    warn "Deletes $APP_DIR including the database and ALL Minecraft worlds."
    if [[ "${1:-}" != --purge ]]; then
        confirm "Make a full backup first?" y && is_installed && { run_step "Full backup" step_backup "$(backup_dir)/novapanel-final-$(date +%Y%m%d-%H%M%S).tar.gz" yes; hint "Saved in $(backup_dir)"; }
        local word=""; ask word "Type DELETE to confirm"
        [[ "$word" == DELETE ]] || { warn "Cancelled."; return 0; }
    fi
    local p n
    if p="$(pm2_bin)"; then
        "$p" delete "$APP_NAME_PM2" >/dev/null 2>&1 || true
        "$p" delete "$TUNNEL_PM2" >/dev/null 2>&1 || true
        for n in $("$p" jlist 2>/dev/null | grep -Eo '"name":"nova-playit-[a-zA-Z0-9_-]+"' | cut -d'"' -f4 | sort -u || true); do
            "$p" delete "$n" >/dev/null 2>&1 || true
        done
        "$p" save --force >/dev/null 2>&1 || true
    fi
    rm -f /etc/cron.d/novapanel-resurrect 2>/dev/null || true
    cd /
    rm -rf -- "$APP_DIR"
    ok "$BRAND removed."
    exit 0
}

preflight() { # warn early instead of failing halfway
    local mem disk
    mem=$(awk '/MemTotal/{print int($2/1024)}' /proc/meminfo 2>/dev/null || echo 0)
    disk=$(df -Pm "$SRC_DIR" | awk 'NR==2{print $4}')
    card_open "System check"; card_kv "Memory" "${mem} MB"; card_kv "Free disk" "${disk} MB"; card_close
    (( mem >= 1500 )) || warn "Under 1.5 GB RAM: Minecraft servers may crash."
    (( disk >= 3000 )) || warn "Under 3 GB free disk."
}

action_languages() {
    prime_sudo
    run_step "Refreshing package lists" as_root apt-get update
    run_step "Python, Go, Ruby, PHP, Lua, C/C++" as_root apt-get install -y python3 python3-venv python3-pip golang-go ruby-full php-cli lua5.4 build-essential
    use_runtime_path
    run_step "Bun and Deno" as_root env "PATH=$PATH" npm install -g bun deno || warn "Bun/Deno could not be installed."
}

action_theme() {
    local name="${1:-}" brand="${2:-}"
    if [[ -z "$name" ]]; then
        title "Style"
        choose "Neon|cyan and pink" "Matrix|terminal green" "Arctic|ice blue" "Amber|retro orange" \
            "Mono|black and white" || return 0
        name="${THEMES[$CHOICE]}"
        ask brand "Brand name shown in the header" "$BRAND"
    fi
    name="${name,,}"
    valid_theme "$name" || { err "Unknown theme. Choose: ${THEMES[*]}"; return 1; }
    brand="$(clean_brand "${brand:-$BRAND}")"
    [[ -n "${brand// /}" ]] || brand="$BRAND"
    mkdir -p "$(dirname "$THEME_FILE")"
    printf '%s\n%s\n' "$name" "$brand" >"$THEME_FILE"
    apply_theme
    banner; printf '\n'
    ok "Saved: $THEME theme, \"$BRAND\""
}

usage() {
    cat <<USAGE
$BRAND v$NOVA_VERSION

  bash novapanel.sh                  interactive menu
  bash novapanel.sh install          install or reinstall
  bash novapanel.sh doctor           find and fix problems (PM2 "errored", ports, deps)
  bash novapanel.sh start|stop|restart
  bash novapanel.sh status|logs
  bash novapanel.sh port [number]    change the panel port
  bash novapanel.sh admin            create an admin or reset a password
  bash novapanel.sh backup
  bash novapanel.sh restore [file]
  bash novapanel.sh update
  bash novapanel.sh languages        install Python, Go, Ruby, PHP, Lua, C/C++, Bun, Deno
  bash novapanel.sh java             install another Java version
  bash novapanel.sh tunnel [quick|token|status|stop]
  bash novapanel.sh uninstall
  bash novapanel.sh theme [neon|matrix|arctic|amber|mono] ["Brand"]
  bash novapanel.sh version

Unattended install: NOVA_YES=1 NOVA_PORT=8080 NOVA_ADMIN_EMAIL=... NOVA_ADMIN_USER=... NOVA_ADMIN_PASS=... bash novapanel.sh install
USAGE
}

# Run an action with "stop on first error" intact. Never call this with "|| something":
# bash would then ignore set -e inside it and carry on past failed steps.
RC=0
run_action() {
    set +e
    ( set -e; "$@" )
    RC=$?
    set -e
}

menu() {
    [[ -t 0 ]] || { usage; return 0; }
    trap 'printf "\e[?25h\n"; exit 130' INT
    while true; do
        apply_theme
        banner
        card_open "System"
        card_kv "Panel" "$(state_badge "$(pm2_state)")"
        card_kv "Port" "$(panel_port)"
        card_kv "Folder" "$APP_DIR"
        card_close
        printf '\n'
        choose "Set up|install everything" "Repair|diagnose and mend faults" "Launch|start or restart" \
            "Suspend|take the panel offline" "Condition|health and resources" "Journal|recent activity" \
            "Manage|port, backup, Java, style" "Depart|close" || break
        local act=""
        case "$CHOICE" in
            0) act=action_install ;; 1) act=action_doctor ;; 2) act=action_start ;; 3) act=action_stop ;;
            4) act=action_status ;; 5) act=action_logs ;;
            6)
                banner; printf '\n'
                choose "Port|move to another port" "Accounts|create or reset an admin" "Archive|save database and settings" \
                    "Recover|return to an archive" "Upgrade|apply a newer version" "Java|add a runtime" \
                    "Tunnel|public address via Cloudflare" "Remove|uninstall everything" \
                    "Style|colours and name" || continue
                local more=(action_port action_admin action_backup action_restore action_update action_java action_tunnel action_uninstall action_theme)
                act="${more[$CHOICE]}" ;;
            *) break ;;
        esac
        run_action "$act"
        [[ "$act" == action_uninstall && ! -d "$APP_DIR" ]] && break
        printf '\n'; read -r -p "  ${V}${I_PTR}${R} ${M}Press Enter to return${R} " _ || break
    done
    say "Until next time."
}

cmd="${1:-menu}"; shift || true
case "$cmd" in
    menu) menu ;;
    install|update|admin|start|stop|restart|status|logs|doctor|port|backup|restore|java|languages|tunnel|uninstall|theme) run_action "action_$cmd" "$@"; exit "$RC" ;;
    cloudflare) run_action action_tunnel "$@"; exit "$RC" ;;
    version|--version) echo "$NOVA_VERSION" ;;
    help|--help|-h) usage ;;
    *) usage; exit 1 ;;
esac
