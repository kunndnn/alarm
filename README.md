# ChronoFlow — Modern Clock & Alarm Studio

A sleek, offline-first Manifest V3 browser extension combining a modern **Analog/Digital Clock**, **World Clock**, **Multi-Timer & Precision Stopwatch**, and an ultra-flexible **Alarm Clock** supporting every scheduling combination.

## Features

### Every Alarm Combination
- **One-Time**: Specific date & time(s) or next occurrence, plus quick `+5m`, `+15m`, `+25m`, `+1h` relative chips.
- **Daily**: Every `N` days with one or multiple times per day.
- **Weekly**: Any combination of Sun–Sat, quick presets (Weekdays / Weekends / All), every `N` weeks.
- **Monthly**: Specific day(s) of month (`1–31`) + optional **Last day of month** & auto-clamp for shorter months, **OR** ordinal weekday (e.g., *1st Monday*, *Last Friday*), every `N` months.
- **Yearly**: Multi-select month(s) + specific day / last day **OR** ordinal weekday in month (e.g., *4th Thursday of November*), every `N` years.
- **Custom Interval**: Every `N` minutes / hours / days / weeks with optional **active time window** (overnight windows like `22:00–06:00` supported!) and optional **weekday filter**.
- **Multiple Times per Alarm**: Split any alarm across multiple times in a single schedule (e.g., `08:00`, `14:00`, `20:00`).
- **Global Constraints**: Start date, end date or max occurrence count, and **Skip / Exception dates** (holidays/vacations).
- **Live Preview**: Instant human-readable schedule summary and the **next 3 upcoming fire timestamps** as you configure.

### Sound, Snooze & Wake-Up Challenges
- 8 offline Web Audio synthesized tones (Sunrise Bell, Crystal Chime, Digital Pulse, Classic Ring, Ambient Chord, Gentle Harp, Zen Bowl, Urgent Wake) + **custom audio upload** (MP3/WAV/OGG via IndexedDB).
- Volume slider, **fade-in ramp**, loop & silent toggles, preview button.
- Custom snooze duration & max snooze count.
- Optional **Dismiss Challenges**: Math problem (Easy/Medium/Hard), Type a Phrase, or Hold Button (3s).
- Pre-alarm warning notification, auto-silence timer, auto-delete after final fire, and dedicated ringing popup window powered by Chrome MV3 Offscreen Audio.

### Clock Studio
- Modern Analog + Digital clock with sweeping second hand, 12h/24h toggle, seconds toggle, and full-tab mode (`Expand` button).
- **World Clock** with day/night indicators and live offset difference.
- **Countdown Multi-Timers** with circular SVG progress rings + **Precision Stopwatch** with lap delta splits (best/worst highlights).
- **Themes & Accents**: Midnight Slate (Dark), True Black (OLED), and Daylight (Light) + 5 accent colors.
- **Backup & History**: Export/Import JSON backups, mute-all toggle, toolbar badge count, and activity log.

## Load as Unpacked Extension (Chrome / Edge / Brave)

1. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
2. Enable **Developer mode** (top-right toggle).
3. Click **Load unpacked**.
4. Select this folder: `folder:\path\to\extension`.
5. Pin **ChronoFlow** to your toolbar and enjoy!

# alarm
