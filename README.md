[English](README.md) | [简体中文](README.zh-CN.md)

# ClassKit

Bilingual classroom tools for a projector. Timers, name picking, groups, points, and the class board run with the network unplugged. When you want generated images or a lesson assistant, point the optional server at your own xAI Grok key.

**Live preview:** [https://riveraliberty530-eng.github.io/classroom-tools/](https://riveraliberty530-eng.github.io/classroom-tools/)

## Quick start

The pages are static HTML. There is no build.

| How | What to do | When |
| --- | --- | --- |
| Live site | Open the preview link above | Projector with a browser and HTTPS |
| **Recommended offline** | Double-click `start.bat` | Local class PC. The console window stays open. Microphone permission is requested once |
| Single file | Double-click `index.html` | Timer, name picker, groups, and dice. Microphone tools ask for permission on every visit |

Chrome or Edge. If port 8765 is taken, `start.bat` walks up to 8766, 8767, and so on, and prints the URL it actually bound.

## Offline tools

| Tool | File | What the class sees |
| --- | --- | --- |
| Noise balls | `tools/noise-balls.html` | Balls jump higher as reading gets louder |
| Quiet challenge | `tools/quiet-challenge.html` | A rocket, a flower, or a ring that only advances while the room is quiet |
| Quiet garden | `tools/quiet-garden.html` | Garden, forest, or sea. Quiet grows plants. Noise brings rain |
| Voice levels | `tools/voice-levels.html` | Cards or steps. The labels are editable |
| Timer | `tools/timer.html` | Ring, pie, bar, tank, or scoreboard, then a full-screen "Time's up!" |
| Schedule | `tools/schedule.html` | Passing-period countdown, plus a printable week |
| Class board | `tools/class-board.html` | Clock, schedule, duties, homework, notices, points, and countdowns on one screen |
| Name picker | `tools/name-picker.html` | Wheel, slots, or cards |
| Group maker | `tools/group-maker.html` | Number, animal, space, or fruit team names. Printable |
| Class points | `tools/class-points.html` | Students, groups, and the whole class, with pets, a shop, and a leaderboard. Stored on this browser |
| Dice | `tools/dice.html` | d6–d20, one to six dice |
| Semester garden | `tools/semester-garden.html` | One plant for each quiet stretch. Offline history stays on this machine |

The home page searches in both languages, filters by category, and remembers favorites and recent tools in the browser only. Each tool has five stage backgrounds and a light or dark theme.

**Keys:** `F` fullscreen · `H` hide the settings bar · `Space` start, spin, or roll · `R` reset · `M` mute

The microphone shows a relative level from 0 to 100. It does not report decibels and it does not record. The first two seconds measure room noise. Use "measure again" after changing rooms. Noise balls and the quiet challenge pause when the tab is hidden. Timers keep running.

## Optional Grok server

| Feature | Path | Notes |
| --- | --- | --- |
| Classroom assistant | `/assistant` | After sign-in. Model names and prices live in `server/config.json` |
| Image workbench | `/workbench` | After sign-in. The public example sends Grok's `aspect_ratio` |
| Account and admin | `/account`, `/admin` | Sign-up, credits, and visit stats |

The image model in the sample config is `grok-imagine-image-2.0` at `https://api.x.ai/v1`. How to place the key, and how the browser is kept away from it, is in [docs/GROK.md](docs/GROK.md). Server setup is in [server/README.md](server/README.md).

```powershell
node dev/scan-secrets.mjs
```

## Repository

| Path | Role |
| --- | --- |
| `index.html`, `tools/`, `assets/` | The site. Edit and refresh. No bundler |
| `start.bat`, `serve.ps1` | Local server via Windows PowerShell |
| `server/` | Node.js 22.13+ app for accounts, the assistant, and image generation |
| `docs/GROK.md` | Where the Grok key goes |
| `docs/SMART-DISPLAY-MIC-COMPATIBILITY.md` | Microphone notes for classroom displays |
| `secrets.example/` | Key-file templates. Real files belong in the ignored `secrets/` directory |
| `dev/` | Local tests |
| `deploy/` | Backup and update scripts for a server you run |
| `CHANGELOG.md` | History. The site version is `assets/js/config.js` |

Pages do not use ES modules, so `index.html` still opens from disk. Add `?fakemic=1` to exercise the microphone UI, and run `node dev/mic-test.js` for the logic tests.

## Security & Privacy

Classroom tools store rosters, points, and schedules in the browser unless a teacher turns on an optional sync. The Grok key is read by your server from `secrets/`, which git ignores. The sample value `your-api-key` makes the server skip that call. Leave mail on `"provider": "none"` until `secrets/smtp.json` has your own account.

## License

[MIT](LICENSE).
