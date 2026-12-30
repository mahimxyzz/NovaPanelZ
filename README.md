# NovaPanel

A lightweight Minecraft server panel on Node.js, TypeScript and Java. One process, no PHP, Redis, Docker or Wings.

## Install

```bash
unzip novapanel.zip && cd novapanel
bash novapanel.sh
```

Pick **Install**. It sets up Node.js 22+, Java 21 and PM2, creates the database and your admin account, and starts the panel.

## Panel shows "errored"?

```bash
bash novapanel.sh doctor
```

Doctor checks Node, dependencies, `.env`, Java, PM2, storage and the port, shows the latest error and offers to fix it.

## Commands

| Command | What it does |
|---|---|
| `bash novapanel.sh` | Interactive menu (arrow keys or numbers) |
| `install` / `update` / `uninstall` | Set up, refresh or remove |
| `doctor` | Find and fix problems |
| `start` / `stop` / `restart` | Control the panel |
| `status` / `logs` | Health and output |
| `port [n]` | Change the port |
| `admin` | Create an admin or reset a password |
| `backup` / `restore [file]` | Save and roll back |
| `java` | Install Java 8, 11, 17, 21 or 25 |
| `tunnel quick\|token\|status\|stop` | Cloudflare Tunnel |

Unattended: `NOVA_YES=1 NOVA_PORT=8080 NOVA_ADMIN_EMAIL=... NOVA_ADMIN_USER=... NOVA_ADMIN_PASS=... bash novapanel.sh install`

## Coming from an older install

Run `bash novapanel.sh install` from the new folder. If the old panel is registered in PM2, it offers to stop it and copy your accounts, settings and server files. The original folder is left as it was.

## Interface

- 16 themes (4 light), custom accent colour, follow system light/dark
- Backgrounds (plain, aurora, grid, dots), solid or glass cards, corner and text size
- Dashboard search, online/offline filter, cards or rows
- `Ctrl/Cmd+K` quick actions, start/stop all, `?` for keyboard shortcuts
- Pinned servers, saved console commands, command presets, console focus mode
- Optional alerts when a server goes online or offline
- Export and import your look as a settings code

## Development

```bash
npm install
cp .env.example .env
npm run dev
npm test
```

`app.ts` is the entry point, `backend/` the API and server engine, `frontend/` the web interface.

## License

MIT, see [LICENSE](LICENSE). Built on [Pterodactyl Panel](https://pterodactyl.io) 1.15.2's interface.
