# Studied.u

Turn your notes into a study plan. Studied.u finds small learning goals in your notes (we call them *stats*, like
"Kann die Lichtreaktion erklären"), plans short daily sessions with spaced repetition (FSRS) and practice tasks,
prepares you for exams and plays interactive quiz packs. Everything is stored as plain files in your vault.

> **Languages:** the app and the AI speak English, German, Spanish, French, Italian and Simplified Chinese. Tasks and
> stats are written in the language of your notes. Studied.u grew out of German upper secondary school (Oberstufe,
> Abitur), so its exam features follow that system.

## Features

- **Learning goals from your notes.** The AI proposes stats for each note block; you accept, edit or reject them.
  An accepted stat gets a `^su-…` block ID, so it always points back to its source.
- **Daily session.** A timed session across your subjects, planned from what you are about to forget. A streak and a
  calendar show how regularly you study.
- **Tasks on three levels** (recognize, recall, apply): multiple choice, cloze, matching, ordering, numbers, short
  answers graded against a rubric, step-by-step calculations, flashcards, image labelling and mini lessons.
- **Exams.** Add an exam with its scope to the calendar; a Test-Prep session trains exactly that scope.
- **Focus and Repeatly.** Practise one note or topic, or go over what went wrong.
- **Quiz packs.** Put a `pack.json` (and optional interactive HTML quizzes) into `Studied.u/packs/` and its tasks show
  up in your sessions.
- **Podcasts.** A short two-voice audio episode about a topic, with points to recall.
- **Phone layout.** Held upright, a phone gets its own Home and Daily.
- **Languages.** English, German, Spanish, French, Italian and Simplified Chinese (Settings › Language; Automatic follows
  Obsidian). AI feedback, chat answers, lessons and podcasts use that language; a subject can have its own AI language,
  and tasks made from your notes keep the language of the notes.

## Getting started

1. **Back up your vault first.** Accepting stats writes `^su-…` block IDs into your notes.
2. Install Studied.u from **Community plugins** and enable it. Open it with the ribbon icon or the command
   *Studied.u: Open*.
3. **Settings › AI:** add a DeepSeek API key (first choice) and/or a Gemini API key (fallback, and the podcast audio).
   Keys are kept in Obsidian's secret storage on this device and are never synced. Enter them on every device that
   should use AI.
4. **Settings › Device & data:** turn on *Main device* on one device only. Only the main device extracts stats and
   writes IDs into notes; other devices practise and log.
5. **Settings › Maintenance › Extract a subject:** start with a small part of one subject, then review the proposals.
   Tasks and topics follow in the background. With DeepSeek, 10 notes cost roughly $0.015 and the tasks for an accepted
   stat about $0.0005. Large jobs on weekdays may wait for DeepSeek's off-peak hours.
6. Start your first Daily from Home. `obsidian://studied-u?open=daily` opens today's Daily directly (handy for a
   shortcut or a home-screen link).

To undo: *Settings › Maintenance › Remove all Studied.u IDs* removes the block IDs from your notes. Your history stays
in the `Studied.u` folder.

## Your data

Studied.u keeps everything in a `Studied.u/` folder in your vault: stats, tasks, sessions, settings, exams, quiz packs
and one log per device (`log/<device>/<month>.jsonl`), as JSON and Markdown files. Sync the vault with whatever you
already use. Each device writes its own log files, and only the main device writes the shared files, so two devices
never edit the same file.

## Disclosures

- **Network use.** The AI features use two remote services, only with your own API keys:
  - **DeepSeek API** (`api.deepseek.com`): proposes stats from your notes, groups them into topics, writes and grades
    tasks, explains stats, writes podcast scripts, answers chat questions and analyses exams you add.
  - **Google Gemini API** (`generativelanguage.googleapis.com`): the same jobs when DeepSeek is not set up or fails,
    and the podcast audio (text to speech).
  - What is sent: the note blocks and stats a job is about, your typed answers when they are graded, your chat
    messages, and exam texts or photos you add for an exam analysis. Without an API key nothing is sent. Studied.u
    makes no other network requests.
- **Accounts and payment.** The AI features need an account and an API key at DeepSeek and/or Google, and both bill
  you by usage. Proposing stats from your notes needs AI. Studied.u itself is free.
- **No telemetry.** Studied.u collects no usage data.
- **Files.** Studied.u reads and writes only inside your vault.

## Quiz packs

A pack is a folder `Studied.u/packs/<name>/` with a `pack.json`: tasks with their level and the stats they train
(format and checks: `src/core/packs/`). The main device imports packs after a sync. *Settings › Quiz packs* lists
every pack with any problems and has a *Practise* button; an exam's pack also shows on the exam's page and goes first
in its Test-Prep. Interactive quizzes (`html` tasks) run in a sandboxed frame; start from a template in
`packs/templates/` (image labels, hotspots, sorting, graph reading, step-by-step calculations, find the error).

Helpers for pack authors (Node, read-only on the vault):

- `node scripts/pack-context.mjs <vault> <exam name | subject id> [--filter text] [--tasks]`: the stats with mastery
  and level, their notes and the tasks that exist already.
- `node scripts/pack-check.mjs <vault> [pack folder] [--shots dir]`: the app's own import checks, scope coverage, a
  sympy check of calculation tasks (`scripts/calc-check.py`) and the quiz check below.
- `node scripts/quiz-check.mjs <quiz.html …> [--stats id,id] [--shots dir] [--size 896x616]`: plays each quiz's
  self-test in headless Chrome; it must score 100 % with no errors.

## Development

| Command | What it does |
|---|---|
| `npm install` | install dependencies |
| `npm run build` | production bundle: `dist/main.js`, `dist/styles.css`, `dist/manifest.json` |
| `npm run dev` | watch mode; also copies every build into `~/dev/studied-u-dev-vault/.obsidian/plugins/studied-u/` |
| `npm test` | vitest (`tests/**/*.test.ts`) |
| `npm run check` | `tsc` (runtime code without Node types, then tests) + `svelte-check` (warnings fail) + `npm run lint` |
| `npm run lint` | ESLint with [eslint-plugin-obsidianmd](https://github.com/obsidianmd/eslint-plugin), set up like the community directory's review (`eslint.config.mjs`) |
| `npm run preview -- <route> <out.png> [--state k=v ...] [--size 1920x1080]` | screenshot one page in headless Chrome with fake data, no Obsidian (`SU_VAULT` = vault for icons) |
| `npm run deploy -- [--route r] [--shot out.png]` | build, install into the dev vault and an Android emulator (`StudiedU_Tablet`), open the view |

Routes: `home`, `session`, `calendar`, `stats`, `trophies`, `settings`. Example:
`npm run preview -- session shot.png --state task=match --size 360x740` shows a match task on a phone.

Needs Node 22+ and `google-chrome`. The plugin itself uses no Node or Electron APIs, so it runs on mobile too.

## License

[MIT](LICENSE)
