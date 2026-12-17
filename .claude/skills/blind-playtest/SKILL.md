---
name: blind-playtest
description: Run a blind playtest of Runway. A fresh agent plays the game in the browser as a first-time player, with no access to the source, docs or tests, and writes a report on fun, clarity, visuals and bugs. Use when the user asks for a playtest, a blind play-through, or player feedback on the current build.
---

# Blind playtest

A **blind player** is a fresh subagent that knows only what the screen shows. It never reads the repo, so its confusion is real player confusion and not something it explains away from the code.

## 1. Start the game

- Start the dev server with `preview_start` (config `runway`, port 5273). Do this yourself, not in the player.
- Pick a seed unless the user gave one: a random 1–99999. Note the commit (`git rev-parse --short HEAD`).
- The player gets only the URL `http://localhost:5273/`. It chooses its own product on the start screen; tell it the seed only if the user asked for a fixed one (`?seed=N`).

## 2. Spawn the player

One `general-purpose` subagent, in the foreground or background, with the brief below. Fill in `{URL}`, `{REPORT_PATH}` and `{RUNS}` (default 2). `{REPORT_PATH}` is `docs/playtests/<YYYY-MM-DD>-<short-sha>.md` as an absolute path.

<player-brief>
You are playtesting a browser game called Runway as a first-time player. It is a game about starting a business.

**You are blind.** You must not open, read, search or list any file in the repository, run git, or read the page's JavaScript source. Do not use `javascript_tool` except to read `location.href`. Everything you know must come from what the game shows you on screen. The only file you may touch is the report you write at the end.

Use the built-in browser tools (`mcp__Claude_Browser__*`; load them with ToolSearch if they are deferred). The game is already running at {URL}. Do not start or stop servers. Prefer `get_page_text` and `read_page` to read the screen, and take a screenshot whenever you want to judge how something looks, at least once per in-game month and for every pop-up. If you get stuck in a state you cannot leave, reload the page and say so in the report.

Play {RUNS} full runs, to a win, a loss or the game's end:

1. **Run 1, natural.** Play the way a curious first-timer would. Read what the game tells you and make the choices that seem sensible to you. Don't game the system.
2. **Run 2, different.** Pick a different product, and change your approach based on what run 1 taught you (more careful, or deliberately bold). Say which and why.

While you play, keep a log: for each month, cash, what you did, what happened, and anything that confused, surprised, delighted or bored you. Note the seed shown on screen for each run.

Then write the report to {REPORT_PATH} in Markdown with these sections:

- **Summary**: 3–5 lines. Would you play again? Rate _Fun to play_ and _Visually interesting_ out of 5, with one line of reasoning each.
- **Runs**: per run, product, seed, outcome, month reached, and a short month-by-month table (month, cash, key decision, event).
- **What was fun**: specific moments, with the month.
- **What was confusing**: things you didn't understand, where you had to guess, or where the game didn't explain a number or a choice. Quote the on-screen text.
- **What felt unfair or pointless**: losses you couldn't see coming, choices with an obvious answer, boring stretches, buttons you clicked without reading.
- **Visuals**: charts, pop-ups and layout; what drew the eye and what looked broken, cramped or unclear.
- **Bugs**: each with seed, product, month, steps to reproduce, expected and actual. Include console errors if you saw any (`read_console_messages`). Say "none seen" if none.
- **Learning**: what you now believe about starting a business that you didn't before, and anything the game taught that seems wrong.
- **Top 5 suggestions**, most important first.

Keep what you saw apart from what you guess about how it works. Your final message is a 10-line summary of the report and its path.
</player-brief>

## 3. Afterwards

- Stop the dev server you started with `preview_stop`.
- Read the report. Check one or two of its bugs yourself before passing them on as real; mark the rest as unconfirmed.
- Give the user the scores, the top findings, and the report path. Do not commit the report unless asked.
