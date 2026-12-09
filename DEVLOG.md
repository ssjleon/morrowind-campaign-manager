# Devlog

# Introduction
These are notes about myy decisions and workflow throught this project. I had initially forgotten to add this file when I started but I was still keeping track of what i had done in a different notes file, only the first few days are revised from previous work, everything from 2026-12-08 onward is written here when it was developed. All of my commits on the repo coincide with this log.

## 2026-12-05: Setup

**Worked on**
- Installed the tools, created the Angular project, and set up GitHub and Firebase (Auth, Firestore, Hosting).
- Turned my five rulebooks into JSON data files for the app, and wrote `CLAUDE.md` with the project rules for Claude Code.

**Decisions**
- No server-side rendering. Almost everything is behind a login, so it would add cost and complexity for nothing.
- Plain Firebase SDK instead of AngularFire.

**AI**
- AI helped me with the setup steps and with exporting the book data to JSON.
- It got wrong: the setup guide said to use `ng add @angular/fire`, which installed an empty 0.0.0 package because AngularFire doesn't support my Angular version yet. I noticed when nothing got configured, removed it, and used the plain SDK.
- It got wrong: it pointed me to a "Build → Authentication" menu that doesn't exist in the current Firebase console. I found the pages by their direct links.

**Stuck**
- `git push` gave error 403. Windows had saved my other GitHub account. Fixed by removing it in Credential Manager and putting my username in the remote URL.
- GitHub flagged my Firebase API key as a leaked secret. I learned that Firebase web keys are public by design, closed the alert, and restricted the key to my domains.
- `npm audit` suggested `--force`, which would have downgraded Firebase to a 2022 version. I didn't run it. The warnings are only for Node servers, not browsers.

## 2026-12-07: Rules engine and login

**Worked on**
- Data models, and the rules as pure functions with unit tests: health, magicka, fatigue, encumbrance, armor class.
- Home page, login, dashboard, and the Morrowind-style look.

**Decisions**
- One account type instead of separate Player and DM accounts (my proposal's version). You're the DM of campaigns you create, so one person can do both.
- Inventory goes in its own Firestore subcollection so the DM can edit items. I rejected moving gold there too: the player manages their own gold, like at my real table.
- A score increase counts from the level it's taken. I rejected the retroactive option because magicka adds the whole Intelligence score each level, so it would give huge jumps.

**AI**
- Claude Code wrote the rule functions and tests from my books' examples, e.g. High Elf + Mage = 60 magicka.
- It got wrong: it committed to a feature branch instead of `main` without telling me. I saw it in its final message, merged on GitHub, and added the branch workflow to `CLAUDE.md`.
- It read "Intelligence mod (minimum 1)" differently from what I meant. I caught it in its summary and had to decide the rule myself.
- It asked about rules my books don't cover (rounding, racial armor bonuses with mixed armor, Overloaded penalties). I had to decide each one. My books need small fixes for these.

## 2026-12-08: Character creation

**Worked on**
- Email verification and password reset, random backgrounds from my own Morrowind screenshots, the fan-project footer, illustrations and the app icon.
- Step-by-step character creation with auto-saved drafts.

**Decisions**
- No official game art anywhere; backgrounds are my own screenshots, and the illustrations and icon are original.
- The site rolls attributes by default, but players can type in their own physical dice rolls.

**AI**
- It got wrong: The Warrior birthsign's "Enter my own roll" option had no input field, so you couldn't continue. I found it by clicking through the creator myself.
- It got wrong: the dice on rolled attributes were unlabelled and squeezed onto the card border, so they looked like random numbers. I sent screenshots so it could fix them.

**Stuck**
- Fake keyboard-mash emails could create accounts. That's why I added email verification.