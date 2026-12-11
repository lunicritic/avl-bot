# AVL Bot development history

This retrospective covers the original AVL bot from April to December 2026. See the [changelog](../CHANGELOG.md) for changes to the public project.

The numbered headings preserve the original Discord draft numbers. Their dates are branch or pull request record dates. The archive describes documented development. It does not establish a live deployment date for every change. Some workflows were revised or retired.

## Season III and early Season IV

- **23 April 2026 — First recorded source snapshot.** The bot already handled schedules, matchup posts, previews, officials, and reminders.
- **May 2026 — Persistence and recovery.** PostgreSQL support was added alongside JSON storage, followed by database import/export and startup and background-write fixes.
- **June 2026 — Season IV registration and rosters.** Team and roster commands expanded, team roles began following roster changes, and applications used dedicated tickets.
- **Early July 2026 — All-Stars preparation.** Signup, draft and captain controls preceded the first recorded All-Stars pull request.

## All-Stars and Season IV

### Changelog 01

**All-Stars semi-finals** · 11 July 2026

Added scheduled semi-final announcements, Pick’em polls, reminders and match administration.

### Changelog 02

**All-Stars schedule updates** · 11 July 2026

Used current match times for polls and refreshed announcements after rescheduling.

### Changelog 03

**All-Stars finals** · 18 July 2026

Added finals matchups, round presentation and previews.

### Changelog 04

**Finals release controls** · 18 July 2026

Separated preparing the finals announcement from releasing it.

### Changelog 05

**Finals rescheduling copy** · 18 July 2026

Simplified the rescheduling instructions in finals posts.

### Changelog 06

**VOD publication check** · 18 July 2026

Checked how match recordings were published through the bot.

### Changelog 07

**Results credits** · 19 July 2026

Allowed match results to credit eligible Discord users more flexibly.

### Changelog 08

**Roster transaction cleanup** · 23 July 2026

Cleaned up historical transaction displays and tightened captain transfer protections.

### Changelog 09

**Team role colours** · 24 July 2026

Added maintenance for team role colours.

### Changelog 10

**All-Stars closeout** · 24 July 2026

Retired completed event controls and introduced season Pick’em tallying.

### Changelog 11

**Pick’em tally command** · 24 July 2026

Moved tallying into the league maintenance workflow.

### Changelog 12

**Transaction windows** · 24 July 2026

Added a shared open or closed state for roster transactions.

### Changelog 13

**Team slots and player consent** · 04 August 2026

Added a ninth slot and a consent step for returning after self-removal.

### Changelog 14

**Season IV slot count** · 04 August 2026

Removed the temporary ninth slot.

### Changelog 15

**Qualifier results and publication** · 16 August 2026

Kept qualifier sheets and publication queues in step with results.

### Changelog 16

**YouTube descriptions** · 18 August 2026

Generated titles and descriptions for match recordings.

### Changelog 17

**Qualifier spreadsheet previews** · 19 August 2026

Read upcoming qualifier matchups for preview.

### Changelog 18

**Team emoji refresh** · 19 August 2026

Updated existing league posts when a team's emoji changed.

### Changelog 19

**Captain display reconciliation** · 19 August 2026

Refreshed captain and vice captain information on live matchup cards.

### Changelog 20

**Member lookup reliability** · 19 August 2026

Improved how the captain display handles current member information.

### Changelog 21

**Historical leadership credits** · 19 August 2026

Corrected leadership shown in records for completed matches.

### Changelog 22

**Team emoji editing** · 19 August 2026

Put team emoji changes into team editing.

### Changelog 23

**VOD and branding repair** · 21 August 2026

Reconciled recording links and older team branding in existing posts.

### Changelog 24

**Scheduled roster closures** · 22 August 2026

Scheduled transaction closures ahead of the qualifying round's matches.

### Changelog 25

**Guided result builder** · 22 August 2026

Introduced a guided Discord panel for match officials to prepare and record results.

### Changelog 26

**Missing match-link recovery** · 23 August 2026

Allowed the result builder to recover when a previous link message was unavailable.

### Changelog 27

**Playoff spreadsheet integration** · 27 August 2026

Connected playoff scores, standings and round progression to the spreadsheet.

### Changelog 28

**Result builder rehearsal** · 28 August 2026

Added a simulation for rehearsing the officials workflow.

### Changelog 29

**Game setup commands** · 29 August 2026

Generated match-specific commands for referees to copy into the game.

### Changelog 30

**Referee setup sequence** · 29 August 2026

Put setup instructions into an order officials could follow during prep.

### Changelog 31

**Concurrent match panels** · 29 August 2026

Allowed officials to run two result builders at the same time.

### Changelog 32

**Match link preparation** · 29 August 2026

Prompted the assigned referee to prepare the link ahead of a match.

### Changelog 33

**Match readiness checks** · 29 August 2026

Added checks between pre-match setup and the start of scoring.

### Changelog 34

**Playoff Round II release** · 03 September 2026

Coordinated round advancement with matchup publication.

### Changelog 35

**Round II announcement headers** · 03 September 2026

Restored round header artwork when publishing matchups.

### Changelog 36

**Limited playoff transactions** · 03 September 2026

Added a team-scoped exception to the closed transaction window.

### Changelog 37

**Playoff transaction sources** · 03 September 2026

Distinguished teams that could receive players from teams that could only release them.

### Changelog 38

**Local graphics production** · 08 September 2026

Added production tooling for match graphics.

### Changelog 39

**Repeatable match-card layout** · 09 September 2026

Introduced a reusable classic match-card composition.

### Changelog 40

**Round release and transaction closure** · 09 September 2026

Restored round headers and updated the Season IV transaction closure.

### Changelog 41

**Queued roster operations** · 09 September 2026

Coordinated overlapping roster commands so changes could finish in order.

### Changelog 42

**Feature graphics pipeline** · 10 September 2026

Added a workflow for feature posters and player graphics.

### Changelog 43

**Automatic match panel allocation** · 10 September 2026

Allocated result-builder panels across scheduled league matches.

### Changelog 44

**Result-builder preview editor** · 11 September 2026

Made match-panel previews editable before publication.

### Changelog 45

**Shared panel templates** · 12 September 2026

Added editing for templates used across officials panels.

### Changelog 46

**Mid-match official changes** · 12 September 2026

Preserved progress when match officials were reassigned.

### Changelog 47

**Grand Final rescheduling** · 13 September 2026

Updated the final's scheduling window and associated copy.

### Changelog 48

**Championship ring roles** · 27 September 2026

Added bot registration for championship roles.

### Changelog 49

**Reminder worker fix** · 27 September 2026

Restored a missing dependency used by scheduled reminders.

### Changelog 50

**Season IV role archive** · 27 September 2026

Began separating archived team roles from active season operations.

### Changelog 51

**Pickups team commands** · 01 October 2026

Provided copyable setup and team commands for pickup matches.

### Changelog 52

**Pickups vote setup** · 03 October 2026

Sent setup instructions at the captain voting stage.

### Changelog 53

**Pickups command order** · 03 October 2026

Reordered the setup commands for the normal game workflow.

### Changelog 54

**Championship role restoration** · 04 October 2026

Restored past championship role presentation from final rosters.

### Changelog 55

**Season IV ring retention** · 04 October 2026

Preserved championship roles while archiving historical roster records.

### Changelog 56

**Live member count** · 06 October 2026

Added a server member-count channel that updates when membership changes.

## Season V development

### Changelog 57

**Season V open applications** · 08 October 2026

Introduced open team applications and registration for the new season.

### Changelog 58

**Season V application integration** · 08 October 2026

Connected temporary registration to the season's team and roster workflows.

### Changelog 59

**Country flags and team role placement** · 08 October 2026

Updated flag presentation and where Season V team roles are placed.

### Changelog 60

**Team icons in application sheets** · 08 October 2026

Refreshed archived icons used for Season V applications.

### Changelog 61

**Season V entry eligibility** · 08 October 2026

Added qualification checks for eligible teams entering the season.

### Changelog 62

**Application presentation and branding** · 09 October 2026

Updated application messages and team icon and colour presentation.

### Changelog 63

**Officials setup fixes** · 09 October 2026

Improved the order and recovery of match setup steps.

### Changelog 64

**Format review and command statistics** · 09 October 2026

Added staff previews of bot message formats and command usage counters. The preview publisher was later retired.

### Changelog 65

**Disband and reapplication** · 09 October 2026

Fixed disband handling and allowed eligible captains to reapply.

### Changelog 66

**Team colour contrast** · 10 October 2026

Improved text contrast in team spreadsheet headers.

### Changelog 67

**Season V webhook presentation** · 10 October 2026

Updated league announcement branding for Season V.

### Changelog 68

**Application submission and season entry** · 10 October 2026

Refined registration and the transition from application to league entry.

### Changelog 69

**Spreadsheet layout recovery** · 11 October 2026

Located moved roster blocks so synchronization could still update them.

### Changelog 70

**Application polish** · 11 October 2026

Refined application images, team slots and historical transaction displays.

### Changelog 71

**Universities theme** · 11 October 2026

Set the Season V team-name theme to universities.

### Changelog 72

**Application confirmation styling** · 11 October 2026

Restored the success colour on recorded applications.

### Changelog 73

**Season V launch recovery** · 11 October 2026

Improved launch controls and retries for application spreadsheet updates.

## Season V polish and automation

### Changelog 74

**Spreadsheet text fitting** · 11 October 2026

Adjusted team names and roster text to fit their cells.

### Changelog 75

**Team name size thresholds** · 11 October 2026

Adjusted when spreadsheet team headers need smaller text.

### Changelog 76

**Long team name padding** · 11 October 2026

Improved team header space so long names can retain a readable size.

### Changelog 77

**Startup webhook recovery** · 11 October 2026

Kept webhook branding updates from holding up bot startup.

### Changelog 78

**Season V team role ordering** · 12 October 2026

Ordered team roles by registration sequence.

### Changelog 79

**Roster username display** · 12 October 2026

Adjusted spreadsheet font sizing for a roster username display case.

### Changelog 80

**Spreadsheet image renewal** · 13 October 2026

Refreshed expiring image URLs used by roster sheets.

### Changelog 81

**Workspace consolidation** · 15 October 2026

Consolidated development and local graphics tooling. This was a maintenance entry.

### Changelog 82

**Captain list command** · 22 October 2026

Added a way to list enrolled teams and their captains in slot order.

### Changelog 83

**Transaction roster counts** · 22 October 2026

Corrected how roster capacity is displayed in Season V transactions.

### Changelog 84

**Unknown and International flags** · 22 October 2026

Adjusted the fallback flag used when a country is unavailable.

### Changelog 85

**Season V workflow reliability** · 22 October 2026

Improved transaction presentation, team reviews, flag handling and roster-sheet synchronization.

### Changelog 86

**Automatic channel introductions** · 22 October 2026

Added branded headers and recoverable introductions for newly created league channels.

### Changelog 87

**October integration snapshot** · 22 October 2026

Recorded the channel-introduction change entering the main line. This is the same feature as entry 86.

## Late October through the public release

- **Late October — League operations.** Player status, country flags, pickups, Season V applications and YouTube descriptions were refined. Channel-introduction review and the Discord assistant were added or improved.
- **November — Reliability and archive work.** The staff format-preview publisher was retired. Publication recovery and role-colour retention were improved, along with championship-role presentation.
- **Early December — Community and roster workflows.** Added giveaways and participant views, updated member roles, and refined transaction presentation and Season V eligibility.
- **11 December — Public release.** Published the bot under MIT with sample data and installation-specific configuration. The public repository starts with the release snapshot.
