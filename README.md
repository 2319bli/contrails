# Contrails

A local multiplayer browser game for 2–8 players. Each player steers a growing trail across an arena, trying to outlast the competition while grabbing power-ups that can turn the tide. This repository contains the HTML5 Canvas client and a small Node/Express backend for optional accounts and custom maps.

## Requirements

- [Node.js](https://nodejs.org/) 18 or newer (LTS recommended)
- npm (comes with Node.js)
- A modern web browser

## Installation

1. Download or clone the project:

   ```bash
   git clone https://github.com/yourusername/contrails.git
   cd contrails
   ```

   Or download the ZIP from GitHub and extract it, then open a terminal in the extracted folder.

2. Install the dependencies:

   ```bash
   npm install
   ```

   `better-sqlite3` is a native module. On most platforms npm will download a prebuilt binary automatically. If the install fails with a build error, make sure you have the platform build tools installed:

   - **macOS:** run `xcode-select --install` to install the Command Line Tools.
   - **Windows:** install the [Visual C++ Redistributable](https://aka.ms/vs/17/release/vc_redist.x64.exe) and, if needed, the "Desktop development with C++" workload from Visual Studio Build Tools.

## Running the game

Start the server:

```bash
npm start
```

Then open your browser to:

```
http://localhost:3000
```

The server also serves the game client as static files, so anyone on the same network can connect to your machine's IP address on port `3000` if your firewall allows it.

### Optional environment variables

- `PORT` — the port the server listens on (default: `3000`)
- `DB_PATH` — where the SQLite database is stored (default: `./data/accounts.db`)
- `SESSION_SECRET` — secret used for session cookies (default: a built-in placeholder; change this in production)

Example on macOS/Linux:

```bash
PORT=8080 SESSION_SECRET=your-secret npm start
```

Example on Windows PowerShell:

```powershell
$env:PORT=8080; $env:SESSION_SECRET="your-secret"; npm start
```

## How to play

- Choose the number of players on the main menu.
- Each player uses their own keys shown in the control boxes. Share a keyboard (or two, for larger groups) or use touch controls on phones and tablets.
- Toggle **AI players** on to fill slots with computer-controlled worms.
- Pick a map, set the points needed to win, and press **Start**.
- Avoid walls, your own trail, and everyone else. Be the last worm standing.

## Running tests

The project uses [Playwright](https://playwright.dev/) for automated tests. Install browser binaries first:

```bash
npx playwright install chromium
```

Then run the test suites:

```bash
# Core game tests
npm test

# Account/login tests (requires the main server running on port 3000)
npm run test:auth

# Map editor tests
npm run test:maps
```

## Credits

Contrails is based on [the original Noodles game](http://noodles.blade.sk/).
