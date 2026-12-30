#!/usr/bin/env bash
# Usage: app-run.sh <language> <main file>   (runs inside the server folder)
set -eo pipefail
lang=$1; main=${2#./}; export PORT="${SERVER_PORT:-3000}"
need() { command -v "$1" >/dev/null || { echo "$1 is not installed. On the host run: bash novapanel.sh languages"; exit 1; }; }
starter() { [[ -f $main ]] || { mkdir -p "$(dirname -- "$main")"; printf '%s\n' "$1" > "$main"; echo "Created starter file $main"; }; }
changed() { [[ -f $1 && ( ! -f .deps-ok || $1 -nt .deps-ok ) ]]; }
node_deps() { if changed package.json; then echo "Installing packages..."; npm install --no-audit --no-fund; touch .deps-ok; fi; }
py_deps() { need python3; [[ -x .venv/bin/python ]] || python3 -m venv .venv
    if changed requirements.txt; then echo "Installing packages..."; .venv/bin/pip install -r requirements.txt; touch .deps-ok; fi; }

case $lang in
  discord-node)
    [[ -f package.json ]] || echo '{"type":"module","dependencies":{"discord.js":"^14"}}' > package.json
    [[ -f .env ]] || echo 'DISCORD_TOKEN=' > .env
    starter "import { Client, GatewayIntentBits } from 'discord.js';
if (!process.env.DISCORD_TOKEN) { console.log('Add DISCORD_TOKEN to the .env file, then restart.'); process.exit(0); }
const client = new Client({ intents: [GatewayIntentBits.Guilds] });
client.once('clientReady', () => console.log('Logged in as ' + client.user.tag));
client.login(process.env.DISCORD_TOKEN);"
    node_deps; exec node --env-file-if-exists=.env "$main" ;;
  discord-python)
    [[ -f requirements.txt ]] || printf 'discord.py\npython-dotenv\n' > requirements.txt
    [[ -f .env ]] || echo 'DISCORD_TOKEN=' > .env
    starter "import os, discord
from dotenv import load_dotenv
load_dotenv()
client = discord.Client(intents=discord.Intents.default())
@client.event
async def on_ready():
    print('Logged in as', client.user)
token = os.getenv('DISCORD_TOKEN')
client.run(token) if token else print('Add DISCORD_TOKEN to the .env file, then restart.')"
    py_deps; exec .venv/bin/python -u "$main" ;;
  node) starter "console.log('Hello from Node.js');"; node_deps; exec node --env-file-if-exists=.env "$main" ;;
  typescript) starter "const msg: string = 'Hello from TypeScript'; console.log(msg);"; node_deps; exec npx -y tsx "$main" ;;
  python) starter "print('Hello from Python')"; py_deps; exec .venv/bin/python -u "$main" ;;
  bun) starter "console.log('Hello from Bun');"; need bun; if changed package.json; then bun install; touch .deps-ok; fi; exec bun run "$main" ;;
  deno) starter "console.log('Hello from Deno');"; need deno; exec deno run -A "$main" ;;
  go) starter 'package main
import "fmt"
func main() { fmt.Println("Hello from Go") }'; need go; go build -o .app "$main"; exec ./.app ;;
  java) need java; [[ -f $main ]] || { echo "Upload your JAR as $main, then start again."; exit 1; }; exec java -jar "$main" ;;
  ruby) starter "\$stdout.sync = true; puts 'Hello from Ruby'"; need ruby; if changed Gemfile; then need bundle; bundle config set --local path vendor; bundle install; touch .deps-ok; fi; exec ruby "$main" ;;
  php) starter '<?php echo "Hello from PHP\n";'; need php; exec php "$main" ;;
  lua) starter "print('Hello from Lua')"; need lua; exec lua "$main" ;;
  c) starter '#include <stdio.h>
int main(void) { puts("Hello from C"); return 0; }'; need gcc; gcc -O2 "$main" -o .app; exec ./.app ;;
  cpp) starter '#include <iostream>
int main() { std::cout << "Hello from C++" << std::endl; }'; need g++; g++ -O2 "$main" -o .app; exec ./.app ;;
  bash) starter "echo Hello from Bash"; exec bash "$main" ;;
  *) echo "Unknown language: $lang"; exit 1 ;;
esac
