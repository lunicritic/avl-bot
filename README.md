# AVL Bot

[Public changelog](CHANGELOG.md) · [Development history](docs/history.md) · [Contributing](CONTRIBUTING.md)

A single-guild Discord bot for league registration, roster transactions, weekly match operations, results, and season administration. The optional graphics tools render match cards and event assets.

## Local setup

Install Node.js 24 LTS and run `npm ci`. Copy `.env.example` to `.env` in this directory. Use your own Discord application, guild and role IDs. Keep all tokens and private state outside version control.

Set `DISCORD_TOKEN`, `DISCORD_APPLICATION_ID`, and `DISCORD_GUILD_ID`. Configure the league roles in `src/config.js` and the corresponding channel IDs and webhooks for the workflows you enable. The startup role checks require Council, Referee, Media, Bloxlink Verified, Discord Verified, Captain, Vice Captain, and Roster Locked roles. Place the bot role above roles it manages. Discord developer portal settings must permit the gateway intents requested by the bot.

Optional reaction-role panels can let members choose roles with ordinary channel access. Roles with staff authority or access to protected match, staff, AI or application rooms are ineligible. Universal divider roles must be decorative. Review the intended audience and channel overwrites when setting `REACTION_ROLE_PANELS_JSON` or `BORDER_ROLE_IDS`.

The initial data describes an empty Season V. Local JSON storage lives in `data/`. For hosted deployments, configure `DATA_BACKEND=postgres` and `DATABASE_URL`, run `npm run db:init` and `npm run db:import` against a new empty database, and retain a private backup thereafter. The locked import seeds an empty database. For an intentional restore, set `DATA_IMPORT_DIR` to your own private export. Start with `npm start` after setting up a dedicated test guild. Start one bot instance per guild.

## Verification

Run `npm run check` and `npm test` for offline source checks and regression tests. The optional graphics checks and renderer instructions are in `gfx/README.md`. Google Sheets, Discord, Bloxlink, model providers, Railway, Roblox Studio and optional graphics tools need separate setup to exercise their connected workflows.

## Deployment-specific content

The images in this distribution are generated neutral examples. The country badge filenames preserve the existing country-selector lookup. Configure league copy, optional channel announcements, spreadsheet layouts, and service links for your installation. Provider API URLs and generated example values in tests serve different purposes from operator-supplied credentials. Font licensing and copyright notices accompany each bundled font.

## License

The bot code is available under the [MIT License](LICENSE). Bundled fonts retain their accompanying license notices.
