# Unofficial Morrowind Campaign Manager

A web app for playing my own tabletop RPG ruleset, based on *The Elder Scrolls III: Morrowind*. Players create and run their characters, and the Dungeon Master (DM) runs the campaign and its encounters.

**Live app:** https://morrowind-campaign-manager.web.app

College project by Leon Stancheski (ID 6127), University American College Skopje.

## About the project

I wrote five rulebooks for this game: Basic Rules, Classes, Spellbook, Armory and Bestiary. They convert Morrowind's races, classes, spells, items and creatures into a system that is played with a d20 and friends around a table. There are a lot of numbers to keep track of, so I built an app that does the math.

The app follows the rulebooks, but it doesn't play the game for you. It never counts rounds or turns, players stay in control of their own characters, and the DM decides everything that belongs at the table.

The rulebooks are in [`docs/rules/`](docs/rules/) and can also be downloaded from the app.

## Features

**For players**
- Character creation, step by step: race, class, birthsign, attributes and skills
- A live character sheet with every roll, bonus and save DC, and a breakdown of where each number comes from
- Levels 1 to 20 with 9 classes and 23 specialties, including levelling back down
- Spellcasting, enchanting, alchemy, poisons, diseases, durability and repairs, lockpicking, summons and animal companions
- An inventory and an armory with about 1,600 weapons, armor pieces and other items
- A Journal that logs everything the character does
- Trading items with other players in the same campaign

**For the DM**
- Campaigns that players join with a code or a link, once the DM accepts them
- A view of the whole party, with read-only access to each character sheet
- A full-screen DM screen with the initiative order, enemy Health, conditions and clickable attacks
- A searchable Bestiary of 80 creatures, 72 NPC stat blocks that can be given a race, and 15 named characters
- Encounters that can be prepared in advance and reused
- Custom items, and offering items and loot to players
- A shared party Journal, with private entries only the DM can see

## Trying it out

1. Create an account and verify your email, or sign in with Google.
2. On the dashboard, create a character. When it's finished, its sheet opens from the dashboard.
3. Items can be bought in the Armory on the sheet, or added for free.
4. To see the DM's side, create a campaign with the same account and open its DM screen. You can start an encounter and add enemies without any players.
5. To see how players and the DM work together, use a second account in another browser and join the campaign with its code.

## Technologies

| Part | Used for |
|---|---|
| Angular 22 and TypeScript | The app, with standalone components and signals |
| Angular CDK | Dialogs, and drag and drop in the initiative order |
| Firebase Authentication | Email and Google sign-in |
| Cloud Firestore | Characters, campaigns and live updates |
| Firebase Hosting | The live site |
| Vitest | Unit tests, and tests for the Firestore rules |

There is no server of my own. The Firestore security rules decide who can read and change what.

## How it works

- **The rules are separate from the interface.** They are plain TypeScript functions in `src/app/rules/`, with no Angular code, so each one can be tested on its own.
- **The rulebook content is data.** Races, classes, spells, items and creatures are JSON files in `public/data/`.
- **Only the player's choices are saved.** Numbers like armor class and maximum Health are calculated from them each time, so they can't go out of date.
- **The database protects itself.** For example, the DM can't edit a player's character, and players can't read a hidden enemy's real name, even with the browser's developer tools.

## Project structure

```
docs/rules/        the five rulebooks (PDF)
design/            original images, before they are converted for the app
public/data/       rulebook content as JSON
scripts/           scripts that convert the images
src/app/rules/     the game rules
src/app/pages/     the pages of the app
src/app/campaigns/ campaign and encounter logic
src/app/services/  reading and writing Firestore
firestore.rules    database security rules
firestore-tests/   tests for those rules
```

## Running it locally

You need [Node.js](https://nodejs.org) 24.15 or newer.

```bash
npm install
npm start
```

Then open http://localhost:4200. The local version uses the same Firebase project as the live site, so anything you save there is saved for real.

| Command | What it does |
|---|---|
| `npm start` | Runs the app locally |
| `npm run build` | Makes the production build |
| `npm test` | Runs the unit tests |
| `npm run test:rules` | Runs the Firestore rules tests in the emulator |

`npm run test:rules` also needs Java and the Firebase CLI (`npm install -g firebase-tools`).

## Testing

There are more than 2,700 unit tests, many of them taken from examples in the rulebooks, and about 300 tests for the Firestore security rules. The rules tests also level every class from 1 to 20 and back. Main features were also tested on the live site with separate DM and player accounts.

## How I used AI

I used AI throughout this project:
- **Claude Code** wrote most of the code. I decided what to build and how it should work, and approved its plans before it started on the larger features.
- **Claude** helped me write the prompts, check the plans against my rulebooks, draw the icons, and write this README and parts of the devlog that needed rewriting to more acurrately say what was done.
- **Gemini** made the race portraits and the rulebook cover. Claude converted them for the app.

The ruleset is my own. [`DEVLOG.md`](DEVLOG.md) describes the decisions I made, what the AI got wrong, and where I got stuck. [`CLAUDE.md`](CLAUDE.md) has the project rules that Claude Code follows.

## Known limits

- Most potions and buff spells show their effect, but the player applies it by hand.
- If the same character is open in two tabs, reload the second one before using it.
- A character's name can't be changed after creation.

## Disclaimer

This is an unofficial, non-profit fan project. It is not affiliated with or endorsed by Bethesda Softworks or ZeniMax Media. The Elder Scrolls and Morrowind are trademarks of ZeniMax Media Inc. The background images are in-game screenshots I took myself.