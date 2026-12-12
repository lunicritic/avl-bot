# AVL Bot development history

AVL Bot started with Season III match schedules, announcements and reminders. This archive follows how it grew into the bot AVL published under MIT in December 2026. The final section also records league production changes through 12 December. See the [public changelog](../CHANGELOG.md) for public repository releases.

**Browse by period** · [Before All-Stars](#before-the-all-stars-changelogs) · [All-Stars and Season IV](#all-stars-and-season-iv) · [Season V development](#season-v-development) · [Season V polish and automation](#season-v-polish-and-automation) · [Late October through December](#late-october-through-december)

Dates under each title refer to the development record. The deployment line gives the earliest matching Railway production record found. A direct match is tied to the archived commit or pull request merge. A later match contains the same commit or an equivalent patch. The timestamps show when Railway created the deployment records. They do not establish when the bot was ready to use. Times are in Brisbane (AEST). Some features were revised or retired later.

## Before the All-Stars changelogs

The first surviving source snapshot, dated 23 April 2026, already shows a working Season III match bot. These features describe how it developed before the changelog series opened with the All-Stars semi-finals on 11 July.

### Match schedules and round announcements
Match scheduling and Discord publication were already present in the first saved April snapshot.

- Preview a round with `/preview` in the formatting channel before it goes public.
- Publish a full round with `/commence`, or target an individual match when releasing part of a round.
- Publish or update the matchup block in `#league-matchups` and share the round header in the relevant updates, reminders, results, Pick’em and reschedule channels.
- Keep fixture announcements, staffing, results and reschedules tied to the same match ID.
- Refresh tracked matchup posts when the schedule changes. The season-finalization tools could turn team mentions in tracked posts into plain team names.

### Officials and reminders
- Claim or give up match assignments with `/claim` and `/unclaim`.
- Apply the league’s referee and media role limits when members claim assignments.
- Track staffing slots separately from the fixture itself, so officials and media can see who is assigned.
- Post the day-of schedule reminder at **7:00 AM Brisbane time**.
- Post the one-hour reminder relative to the current scheduled start time.
- Catch up on due reminders with `/refresh`.

### Rescheduling and Council overrides
- Start a captain reschedule request with `/reschedule` using Brisbane date and time.
- Give authorized team leaders **Accept**, **Deny** and **Revoke** controls on the request.
- Save the request and its outcome with the match.
- Let Council set a new time with `/forcesched` without waiting for captain approval.
- Cancel outstanding reschedule requests and clear match personnel when a replacement time is accepted or forced.
- Refresh posted fixtures after schedule corrections and keep staff assignments when a sheet refresh does not reschedule the game.

### Results and playoff progression
- Publish a formatted match result with `/results` and correct an existing post with `/resultsedit`.
- Block results before the scheduled start and prevent duplicate submissions.
- Validate best-of-three and best-of-five set scores, including the two-point margin and the 15-point deciding set in best-of-five.
- Record winning and losing MVPs and check that each belongs to the corresponding team.
- Record quotes, the main referee, side referees, recorder and streamer with the result.
- Generate playoff matchups and address the Grand Final and possible bracket reset as playoff rounds.
- Use `/refresh` to pick up generated playoff matchups and update their tracked posts.

### Season IV registration and application tickets
The transition to Season IV kept Season III’s fixtures, results, teams and transactions in the archive. Current commands used Season IV records.

- Run registration, qualifiers and playoffs as stages under the Season IV competition.
- Give Council the ability to publish the application panel with `/sendapp` and enable or disable **Apply** with `/setapp`.
- Open one private application channel per applicant, with the Season IV banner, instructions and a **Close Application** button.
- Give the applicant, bot and authorized staff access to the ticket.
- Record who opened each application, its number, channel, status and open and close times.
- Let Council filter the application log with `/s4applogs`, including open tickets that predated the log.

### Team roles, leadership and branding
- Create a Season IV team with `/cteam`, name its captain and claim one of eight reusable Discord slot roles.
- Keep Captain and Vice Captain responsibilities tied to the current team and leadership roles.
- Use `/setcaptains` to reassign leadership, update roster slots and refresh the permissions on future captain requests.
- View the active teams and their details with `/teamlist` and `/teaminfo` and set individual team-view preferences with `/teamignore`.
- Give teams a name, BrickColor, HEX colour, icon and Discord role.
- Keep team icons available in embeds. Council could enable Discord role icons with `/avlbooststatus` when the server supported them.
- Transfer captaincy, update team details and disband through the team commands available at the time.

### Roster moves and the transaction ledger
- Let captains make bulk roster additions and removals using `/transaction`.
- Cap Season IV rosters at 13 positions, including **C** and **VC**.
- Keep one active membership per player per season. A transfer closes the old membership and opens a new one.
- Update Discord team roles when players join, transfer or leave.
- Give Council `/roster` tools for repairs and overrides.
- Keep the original roster and transaction history and expose it through the read-only `/transactions` viewer.
- Resolve verified Roblox accounts through Bloxlink where configured, with usernames and avatar busts in transaction embeds.
- Support self-removal for non-captains, username updates and new team icons.

### Google Sheets, storage and recovery
- Maintain league documents for seasons, teams, people, roster memberships, fixtures, assignments, results, requests, rings and Discord publication state.
- Start with local JSON, then support PostgreSQL from May with database setup, JSON import and backup export tools.
- Start the scheduler independently during boot, retry transient startup failures and limit growth in the background write loop.
- Use stored message references and reminder state to update tracked posts.
- Synchronize team and roster information with the league spreadsheet and import draft data from the All-Stars sheet.
- Allow Council to set the bot’s status and presence from Discord.

### Ring checks and the All-Stars draft
By early July the signup and draft workflow already existed. The first changelog on 11 July covers the next step, the All-Stars semi-final release.

- Respond to the exact `ring check` phrase in configured channels with a role-linked OCE ring count and a Roblox portrait when the account is available.
- Publish captain and player signup panels for the OCE Draft Tournament.
- Let authorized staff view captain-shortlist applicants and inspect the draft pool and its grid positions.
- Assign the East, West, South and North captains in Sheets, grant their team roles and mark their draft entries unavailable.
- Use `/drafting` to start or close drafting and update signup availability.
- Draft a player from their signup-grid position with `/draft`, update the team sheet, grant the team role and post the signing.

Source snapshots `ee7df7e`, `8978e8d`, `8c8b642`, `d24c130`, `8e90f63`, `feb0f1e`, `621264a`, `82f5f4f`, `7df8d05` and `52c4f60`.

## All-Stars and Season IV

<a name="changelog-01"></a>

### All-Stars semi-finals

*11 July 2026 · All-Stars · AVL Season IV · #01*

Branch `agent/all-stars-semi-finals` · **Deployment** Production deployment recorded · 11 July 2026, 6:30 AM AEST

- Scheduled a single announcement block for the OCE semi-finals with matchups, prizes and Pick’em artwork.
- Added single-choice Pick’em polls and two reminders before each match, one at 60 minutes and one at 10 minutes.
- Included All-Stars in official claims, results and reschedules. Saved publication records let interrupted posts resume.

<a name="changelog-02"></a>

### All-Stars schedule updates

*11 July 2026 · All-Stars · AVL Season IV · #02*

Branch `agent/prevent-unchanged-header-edits` · **Deployment** Production deployment recorded · 11 July 2026, 6:44 AM AEST

- Left unchanged headers and artwork in place on refresh.
- Opened Pick’em polls eight hours before the scheduled match and closed them at match start.
- When a match moved, refreshed its announcements and replaced its poll for the new time.

<a name="changelog-03"></a>

### All-Stars finals

*18 July 2026 · All-Stars · AVL Season IV · #03*

Branch `agent/all-stars-finals` · **Deployment** Production deployment recorded · 18 July 2026, 9:53 AM AEST

- Added West vs North as a best-of-three and East vs South as a best-of-five, with a finals header and preview.
- Matchups, results, reminders and Pick'ems now use the revised compact presentation, including VS., simplified official listings and result information at the bottom.
- Council can attach VODs and statistics to results, with VOD posts linked back to the match result.
- Claim handling has been adjusted to protect assignments when several officials claim at the same time.

<a name="changelog-04"></a>

### Finals release controls

*18 July 2026 · All-Stars · AVL Season IV · #04*

Branch `agent/all-stars-finals-release` · **Deployment** Production deployment recorded · 18 July 2026, 10:11 AM AEST

- Council can now use `/allstarspreview` and `/allstarsfinals` to preview and release the Finals block.
- Finals polls and reminders will remain inactive until the release is explicitly triggered.
- The release uses the corrected artwork and the 4:00 PM / 4:30 PM GMT+10 match schedule, with saved release records retained until the operation succeeds.

<a name="changelog-05"></a>

### Finals rescheduling copy

*18 July 2026 · All-Stars · AVL Season IV · #05*

Branch `agent/simplify-all-stars-finals-footer` · **Deployment** Production deployment recorded · 18 July 2026, 10:42 AM AEST

The extra All-Stars-specific rescheduling bullet has been removed from the Finals footer. The standard rescheduling information remains.

<a name="changelog-06"></a>

### VOD publication check

*18 July 2026 · AVL Season IV · #06*

Branch `agent/verify-vod-webhook` · **Deployment** Production deployment recorded · 18 July 2026, 11:11 AM AEST

Added checks to the recording publication workflow for match selection, recorder credits, video URLs and the configured delivery destination.

<a name="changelog-07"></a>

### Results credits

*19 July 2026 · AVL Season IV · #07*

Branch `agent/allow-any-result-mentions` · **Deployment** Production deployment recorded · 19 July 2026, 4:14 PM AEST

- `/results` and `/resultsedit` now accept user mentions or Discord user references for result credits, including users who are no longer in the server or are not linked to a league profile.
- Team, Referee and Media roles are no longer required for the person being credited. Permissions for the person submitting the result still apply.

<a name="changelog-08"></a>

### Roster transaction cleanup

*23 July 2026 · AVL Season IV · #08*

Branch `agent/cleanup-transactions-and-snake-captains` · **Deployment** Production deployment recorded · 23 July 2026, 1:06 PM AEST

- Targeted historical transaction records and their pending states have been cleaned up, with missing old messages handled without stopping the repair.
- Captains cannot be recruited by another team through ordinary transaction requests. The restriction is checked again when a pending request is accepted.

<a name="changelog-09"></a>

### Team role colours

*24 July 2026 · AVL Season IV · #09*

Branch `agent/customupdate-team-role-colours` · **Deployment** Production deployment recorded · 24 July 2026, 5:59 AM AEST

- `/customupdate` now reads team colours from the visible TEAMS spreadsheet backgrounds and applies them to editable team roles.
- The separate `/refresh` and `/sheetsync` commands have been removed from this workflow. Placeholder and uneditable roles are skipped.

<a name="changelog-10"></a>

### All-Stars closeout

*24 July 2026 · All-Stars · AVL Season IV · #10*

Branch `agent/remove-all-stars-add-tally-pickems` · **Deployment** Production deployment recorded · 24 July 2026, 6:33 PM AEST

- All-Stars-specific commands, controls and scheduled work have been retired from the active bot workflow.
- `/tallypickems` has been added to count correct saved votes for current-season league matches and display the leaderboard from most to least correct picks.

<a name="changelog-11"></a>

### Pick’em tally command

*24 July 2026 · AVL Season IV · #11*

Branch `agent/move-pickem-tally-to-customupdate` · **Deployment** Production deployment recorded · 24 July 2026, 8:16 PM AEST

The Pick'em leaderboard has been moved into `/customupdate`, using saved votes and recorded match winners. The standalone `/tallypickems` command has been removed.

<a name="changelog-12"></a>

### Transaction windows

*24 July 2026 · AVL Season IV · #12*

Branch `agent/transactions-status` · **Deployment** Production deployment recorded · 24 July 2026, 8:50 PM AEST

- Council can now set `/transactions status:Open|Closed`, with the selected state kept across bot restarts.
- Closed transactions block ordinary roster changes and pending acceptances. Requests can still be denied, revoked or cancelled.

<a name="changelog-13"></a>

### Team slots and player consent

*04 August 2026 · AVL Season IV · #13*

Branch `agent/add-slot-9-self-remove-consent` · **Deployment** Production deployment recorded · 4 August 2026, 12:40 PM AEST

- A ninth Season IV team slot has been added to the role and spreadsheet configuration.
- Players who confirm their own removal from a team will require a targeted Accept / Deny invitation before being added again.
- These invitations expire after 24 hours and can be revoked by the requesting team's authorised Captain or Vice Captain.

<a name="changelog-14"></a>

### Season IV slot count

*04 August 2026 · AVL Season IV · #14*

Branch `agent/remove-slot-9` · **Deployment** Production deployment recorded · 4 August 2026, 1:50 PM AEST

The ninth team slot has been removed, restoring the Season IV configuration to 8 teams. The self-removal consent system remains in place.

<a name="changelog-15"></a>

### Qualifier results and publication

*16 August 2026 · AVL Season IV · #15*

Branch `fix/resultsedit-next-round` · **Deployment** Production deployment recorded · 16 August 2026, 12:31 PM AEST

- Qualifier results now synchronise set scores and their colours to the spreadsheet, with missing final official positions recorded as N/A.
- Claimed officials and accepted schedule changes are reconciled to their managed spreadsheet cells, including officials who are not rostered players.
- Result, VOD and statistics posts use recoverable publication queues. VOD and statistics announcements retain their configured notifications.
- `/resultsedit` updates the existing result without creating a separate the updates channel announcement.

<a name="changelog-16"></a>

### YouTube descriptions

*18 August 2026 · AVL Season IV · #16*

Branch `codex/youtube-description-generator` · **Deployment** Production deployment recorded · 18 August 2026, 9:30 PM AEST

- Generated YouTube titles and descriptions for completed matches using the results, credits, team branding and roster as it stood at match time.
- Split long descriptions across Discord messages.

<a name="changelog-17"></a>

### Qualifier spreadsheet previews

*19 August 2026 · AVL Season IV · #17*

Branch `codex/qualifier-round-3-sheet-import` · **Deployment** Production deployment recorded · 19 August 2026, 6:04 PM AEST

Qualifier previews will refresh the valid live spreadsheet data for Rounds I–III, even when a corresponding match is already saved in the bot.

<a name="changelog-18"></a>

### Team emoji refresh

*19 August 2026 · AVL Season IV · #18*

Branch `codex/customupdate-fnatic-emoji` · **Deployment** Production deployment recorded · 19 August 2026, 6:22 PM AEST

- `/customupdate` now reconciles Fnatic's stored branding with the current server emoji and refreshes the affected tracked matchup, result, reschedule and Pick'em announcement posts.
- Existing native poll options and votes are preserved; new polls use the updated emoji.

<a name="changelog-19"></a>

### Captain display reconciliation

*19 August 2026 · AVL Season IV · #19*

Branch `codex/live-captain-reconciliation` · **Deployment** Production deployment recorded · 19 August 2026, 6:30 PM AEST

- Tracked matchup cards refresh when team leadership changes or a relevant member joins or leaves the server, with a periodic reconciliation check.
- Absent Captains and Vice Captains are omitted from the live display without deleting their stored assignment history.

<a name="changelog-20"></a>

### Member lookup reliability

*19 August 2026 · AVL Season IV · #20*

Branch `codex/captain-reconcile-member-cache` · **Deployment** Production deployment recorded · 19 August 2026, 6:33 PM AEST

Captain reconciliation and spreadsheet membership checks now share a short-lived member cache and a single queued fetch, updated when members join or leave.

<a name="changelog-21"></a>

### Historical leadership credits

*19 August 2026 · AVL Season IV · #21*

Branch `codex/restore-historical-drx-vice` · **Deployment** Production deployment recorded · 19 August 2026, 8:56 PM AEST

Kept the recorded captain and vice captain on completed matchup cards, even after a player left the server. Upcoming cards still followed current membership.

<a name="changelog-22"></a>

### Team emoji editing

*19 August 2026 · AVL Season IV · #22*

Branch `codex/merge-teamemoji-into-teamedit` · **Deployment** Production deployment recorded · 19 August 2026, 8:59 PM AEST

- Team emoji editing has moved into `/avlteamedit`, accepting a server emoji mention, name or ID. The separate team-emoji command has been removed.
- Editable tracked team posts refresh after the change, while existing native polls and their votes remain intact.

<a name="changelog-23"></a>

### VOD and branding repair

*21 August 2026 · AVL Season IV · #23*

Branch `codex/vod-fnatic-live-repair` · **Deployment** Production deployment recorded · 21 August 2026, 9:27 PM AEST

- Short youtu.be links are normalised to the standard YouTube watch-link format, with empty video links rejected.
- Fnatic emoji repair now covers additional tracked posts and bot-owned league-channel history, replacing deleted mentions and literal emoji placeholders.
- Interrupted history scans can retry. User-authored messages and existing native poll votes are left alone.

<a name="changelog-24"></a>

### Scheduled roster closures

*22 August 2026 · AVL Season IV · #24*

Branch `agent/round-three-transaction-locks` · **Deployment** Included in a later production deployment record · 22 August 2026, 3:30 PM AEST

- Transactions for both teams are scheduled to close one hour before their current Qualifier match time, with a fenced confirmation in the transactions channel.
- The resulting roster restrictions are saved and reconciled to the relevant managed roles where possible, rather than being cleared by an ordinary sheet refresh.
- Rescheduling moves a pending deadline, and saved closure work can recover after a restart.

<a name="changelog-25"></a>

### Guided result builder

*22 August 2026 · AVL Season IV · #25*

Branch `agent/result-builder-alpha` · **Deployment** Included in a later production deployment record · 22 August 2026, 5:34 PM AEST

- A configured match can now start a guided result-builder workflow one hour before its scheduled time.
- The panel covers officials, setup and link collection, followed by match commencement, set scores, MVPs, the quote and result submission.
- `/setlink`, `/resultofficials` and `/resultmvps` provide the associated match inputs.
- Temporary panel access is cleaned up after the match workflow is completed.

<a name="changelog-26"></a>

### Missing match-link recovery

*23 August 2026 · AVL Season IV · #26*

Branch `agent/result-builder-live-state` · **Deployment** Included in a later production deployment record · 23 August 2026, 11:06 PM AEST

The targeted live result-builder repair will tolerate a deleted historical match-link message and clear its stale tracking record, rather than stopping on Discord's missing-message response.

<a name="changelog-27"></a>

### Playoff spreadsheet integration

*27 August 2026 · AVL Season IV · #27*

Branch `codex/playoff-sheet-integration` · **Deployment** Production deployment recorded · 28 August 2026, 1:17 AM AEST

- The bot can import the six-team Playoff bracket from the spreadsheet, checking team identities and seeded positions before publication.
- Results resolve the next bracket positions, including the Grand Final and a bracket reset when required.
- Set scores, officials, schedule changes, credits and supported media links are projected into their managed Playoffs cells.
- Previewing the imported bracket does not itself commence or publish the round.

<a name="changelog-28"></a>

### Result builder rehearsal

*28 August 2026 · AVL Season IV · #28*

Branch `agent/result-builder-simulation` · **Deployment** Included in a later production deployment record · 28 August 2026, 2:32 PM AEST

- A separate result-builder simulation can walk through officials, setup, links, scores, MVPs, the quote and the final result preview.
- The designated controller can use Timeskip and Go Back to inspect the workflow.
- The simulation keeps its state separate and does not submit a real result, change league assignments or publish a match result.

<a name="changelog-29"></a>

### Game setup commands

*29 August 2026 · AVL Season IV · #29*

Branch `agent/match-setup-macro` · **Deployment** Included in a later production deployment record · 29 August 2026, 6:04 AM AEST

- The official panel can generate a match-specific AutoHotkey v2 macro for Windows, using the current teams, roster usernames and BrickColors.
- The macro includes the team setup sequence, a contrasting referee colour and player-teaming controls.

<a name="changelog-30"></a>

### Referee setup sequence

*29 August 2026 · AVL Season IV · #30*

Branch `agent/result-builder-setup-guide` · **Deployment** Included in a later production deployment record · 29 August 2026, 6:19 AM AEST

- The panel now guides officials through the macro, map cleanup, substitution boxes and Recorder checks as separate confirmed steps, with Go Back controls.
- Score prompts show the left and right teams, with the relevant Captain and Vice Captain information available in the workflow.

<a name="changelog-31"></a>

### Concurrent match panels

*29 August 2026 · AVL Season IV · #31*

Branch `agent/dual-result-builders` · **Deployment** Production deployment recorded · 29 August 2026, 6:54 AM AEST

- The result builder now supports two separate match-specific officials and link channel pairs.
- Each pair uses the assigned match's officials, setup and result preview, keeping the two workflows separate.
- Temporary match permissions are removed after the completed workflow's cleanup delay.

<a name="changelog-32"></a>

### Match link preparation

*29 August 2026 · AVL Season IV · #32*

Branch `agent/referee-link-preflight` · **Deployment** Production deployment recorded · 29 August 2026, 1:32 PM AEST

- Added a pre-match step for the assigned Main Referee to supply the private-server link.
- Carried the saved link into match setup and included a manual alternative to the platform-specific setup macro.

<a name="changelog-33"></a>

### Match readiness checks

*29 August 2026 · AVL Season IV · #33*

Branch `agent/result-builder-match-readiness` · **Deployment** Included in a later production deployment record · 29 August 2026, 2:33 PM AEST

- Expanded readiness checks for substitution boxes, the map, recorder settings and match rules.
- Updated the existing match-link post when officials supplied a replacement link.
- Made the four MVP fields optional and displayed N/A for omitted positions.

<a name="changelog-34"></a>

### Playoff Round II release

*03 September 2026 · AVL Season IV · #34*

Branch `agent/r2-playoff-matchup-release` · **Deployment** Included in a later production deployment record · 3 September 2026, 6:34 PM AEST

- Playoff matchup cards are released as a complete block rather than waiting on the general announcement spacing.
- Completing the final match of a round no longer automatically releases the next round. Council receives a recurring reminder until it is commenced manually.
- Resolved teams and bracket positions are projected into the Playoffs spreadsheet, with corrections to the affected schedule reads and Round II release.

<a name="changelog-35"></a>

### Round II announcement headers

*03 September 2026 · AVL Season IV · #35*

Branch `agent/r2-header-repost` · **Deployment** Included in a later production deployment record · 3 September 2026, 6:44 PM AEST

- Round commencement now posts the full header and matchup block together in the matchup channel, without placing an eight-minute gap between those cards.
- Visual headers are kept out of the other operational channels in this version, while Pick'ems begin eight minutes after commencement and remain spaced apart.
- A targeted Round II repair can rebuild the affected matchup block and its pending Pick'em schedule.

<a name="changelog-36"></a>

### Limited playoff transactions

*03 September 2026 · AVL Season IV · #36*

Branch `codex/scoped-offence-togenashi-transactions` · **Deployment** Included in a later production deployment record · 3 September 2026, 9:08 PM AEST

- A scoped Season IV Playoff window allows Offence and Togenashi Togeari to sign unregistered players or transact with each other, while other rosters remain protected.
- The window does not become public until its opening announcement has been accepted by Discord.
- Each permitted team's window closes at its Playoff match time. Qualifier closures retain their one-hour deadline.

<a name="changelog-37"></a>

### Playoff transaction sources

*03 September 2026 · AVL Season IV · #37*

Branch `codex/expand-scoped-transaction-sources` · **Deployment** Included in a later production deployment record · 3 September 2026, 9:31 PM AEST

- The Offence / Togenashi Togeari transaction exception now allows players to be acquired from Astralis and TOG as source-only teams.
- Source-only teams cannot initiate transactions or receive players through this exception. Other protected rosters remain excluded.
- The permitted destination teams lose access to the exception when their own match-time closure runs.

<a name="changelog-38"></a>

### Local graphics production

*08 September 2026 · AVL Season IV · #38*

Branch `feat/gfx-production` · **Deployment** Included in a later production deployment record · 15 October 2026, 12:48 PM AEST

The local graphics runner is now available through `npm run gfx:run`, alongside the separate GFX production tooling.

<a name="changelog-39"></a>

### Repeatable match-card layout

*09 September 2026 · AVL Season IV · #39*

Branch `feat/gfx-local-director` · **Deployment** Included in a later production deployment record · 15 October 2026, 12:48 PM AEST

- A classic match-card compositor can build the supplied layout from existing PNG player subjects and team logos.
- The template uses explicit fonts and positioning, with comparison output and support for 4K scaling.
- This 2D composition path runs locally without needing a live database, Discord connection, Blender render or directing model.

<a name="changelog-40"></a>

### Round release and transaction closure

*09 September 2026 · AVL Season IV · #40*

Branch `fix/resultsedit-partial-sets` · **Deployment** Included in a later production deployment record · 9 September 2026, 7:11 PM AEST

- Round commencement again distributes the visual round header to the configured operational channels, alongside the full matchup block.
- Commencing Season IV Playoff Round III records the final TRANSACTIONS PERMANENTLY CLOSED notice and prevents the ordinary transaction window from being reopened.
- Later transaction maintenance and round-header notices are routed to the staff transactions channel, while the documented Council maintenance exceptions remain available.

<a name="changelog-41"></a>

### Queued roster operations

*09 September 2026 · AVL Season IV · #41*

Branch `fix/queue-transaction-interactions` · **Deployment** Included in a later production deployment record · 9 September 2026, 7:48 PM AEST

- Claims, reschedules, force transactions and ordinary roster interactions now wait in a shared queue instead of immediately asking the user to try again.
- Waiting interactions are acknowledged, while transaction-closure work keeps priority over queued roster changes.
- The branch also adds a targeted repair path for the affected Season IV Round III Pick'em post.

<a name="changelog-42"></a>

### Feature graphics pipeline

*10 September 2026 · AVL Season IV · #42*

Branch `feat/gfx-special-pipeline` · **Deployment** Included in a later production deployment record · 15 October 2026, 12:48 PM AEST

- A separate special GFX workflow supports team matchups, Playoff features, Player of the Week and individual player graphics from a structured brief.
- Reusable composition and finishing presets provide preview and final exports, with cached base images reused when only the finishing changes.
- The workflow produces a structured evaluation of measurable layout and copy issues, with bounded automatic adjustments where supported.
- Editorial copy is not rewritten automatically, and the existing classic match-card renderer remains separate.

<a name="changelog-43"></a>

### Automatic match panel allocation

*10 September 2026 · AVL Season IV · #43*

Branch `feat/automatic-league-result-builder-slots` · **Deployment** Production deployment recorded · 10 September 2026, 2:47 AM AEST

- Expanded the officials workflow to three reusable slots and allocated an available slot to a claimed match.
- Requested the Main Referee’s server link on match day and began full setup 30 minutes before the match.
- Removed temporary access at the end of the workflow.

<a name="changelog-44"></a>

### Result-builder preview editor

*11 September 2026 · AVL Season IV · #44*

Branch `codex/result-builder-live-editor` · **Deployment** Production deployment recorded · 11 September 2026, 9:53 PM AEST

- The preview now includes an Edit control for the author, body text, first two fields, thumbnail, image and footer.
- Confirmed changes are stored as result-builder templates and retained after restarts.
- Timeskip is limited to timed waits, and the completed preview can be restarted for another review.

<a name="changelog-45"></a>

### Shared panel templates

*12 September 2026 · AVL Season IV · #45*

Branch `codex/result-builder-global-live-editor` · **Deployment** Production deployment recorded · 12 September 2026, 2:02 PM AEST

- Expanded the editor to cover titles, links, colours, timestamps, author details, media, footers and reorderable fields.
- Saved reusable templates that could fill in the teams and match times automatically.

<a name="changelog-46"></a>

### Mid-match official changes

*12 September 2026 · AVL Season IV · #46*

Branch `fix/result-officials-state-machine` · **Deployment** Production deployment recorded · 12 September 2026, 8:03 PM AEST

- Updating officials no longer resets an ongoing result-builder step or invalidates the current prompt solely because an informational update was posted.
- A pending result preview refreshes its official credits while preserving the recorded scores and quote.
- Interrupted pending previews can be restored, and the authoritative result is saved before publication or bracket updates begin.

<a name="changelog-47"></a>

### Grand Final rescheduling

*13 September 2026 · AVL Season IV · #47*

Branch `codex/grand-final-reschedule-window` · **Deployment** Included in a later production deployment record · 13 September 2026, 10:12 PM AEST

- The Season IV Grand Final has its specific extended rescheduling window, without applying the same exception to a possible bracket reset.
- New standard round windows use the revised Thursday cutoff, while previously stored deadlines retain their existing values.
- Match footers use the relevant schedule window, and generated YouTube description text uses the intended contact wording.

<a name="changelog-48"></a>

### Championship ring roles

*27 September 2026 · AVL Season IV · #48*

Branch `feat/ringrole` · **Deployment** Production deployment recorded · 27 September 2026, 3:49 PM AEST

- Added `/ringrole` for Council to register a championship role, label its season and include it in ring check.
- Protected the previous championship record if the same role was registered for another season.

<a name="changelog-49"></a>

### Reminder worker fix

*27 September 2026 · AVL Season IV · #49*

Branch `fix/reminder-import` · **Deployment** Production deployment recorded · 27 September 2026, 5:05 PM AEST

The reminder worker's missing sent-reminder check has been restored to its imports.

<a name="changelog-50"></a>

### Season IV role archive

*27 September 2026 · AVL Season IV · #50*

Branch `feat/archive-season-four-roles` · **Deployment** Production deployment recorded · 27 September 2026, 6:09 PM AEST

- Active Captain, Vice Captain and team roles are cleared for the archived Season IV teams, while Fnatic is retained under this partial-archive step.
- Roster names and historical records remain stored, and the archived roster text stays white regardless of current server membership.
- A role sweep can identify leftover archived role assignments, including members outside the bot's current roster records.

<a name="changelog-51"></a>

### Pickups team commands

*01 October 2026 · AVL Season IV · #51*

Branch `task/pickups-team-command` · **Deployment** Production deployment recorded · 1 October 2026, 5:16 PM AEST

- Pickup queues can display teaming and setup commands in separate code blocks once NeatQueue's final teams are available.
- The workflow resolves Roblox usernames through Bloxlink where available and labels supported Discord-name fallbacks as unverified. Unresolved players prevent a complete teaming command from being posted.
- Tracked command posts are updated when the team post changes, with a recovery scan for queue posts missed during a restart.

<a name="changelog-52"></a>

### Pickups vote setup

*03 October 2026 · AVL Season IV · #52*

Branch `task/pickups-vote-setup` · **Deployment** Production deployment recorded · 3 October 2026, 8:55 PM AEST

- Posted the setup command when captain voting began and the player-teaming command when the draft finished.
- Tracked the source messages so missed setup posts could recover after a restart.

<a name="changelog-53"></a>

### Pickups command order

*03 October 2026 · AVL Season IV · #53*

Branch `task/pickups-setup-order` · **Deployment** Production deployment recorded · 3 October 2026, 9:02 PM AEST

- The pickup setup command now runs `f3x me` first, before the team creation, colours, names and gameplay display settings.
- Existing tracked setup posts can be updated to the corrected command without sending another host ping.

<a name="changelog-54"></a>

### Championship role restoration

*04 October 2026 · AVL Season IV · #54*

Branch `fix/ring-role-names-colours` · **Deployment** Included in a later production deployment record · 6 October 2026, 8:28 PM AEST

Preserved ring eligibility from a champion’s final archived roster across season changes and rejoins.

<a name="changelog-55"></a>

### Season IV ring retention

*04 October 2026 · AVL Season IV · #55*

Branch `fix/s4-ring-retention` · **Deployment** Production deployment recorded · 6 October 2026, 8:28 PM AEST

- Protected archived Season IV roster and playoff formatting from active-season spreadsheet synchronization.
- Restored championship roles independently of past team and captain roles.

<a name="changelog-56"></a>

### Live member count

*06 October 2026 · AVL Season IV · #56*

Branch `feat/live-member-count` · **Deployment** Production deployment recorded · 6 October 2026, 5:29 PM AEST

- The All Members voice channel will now show the current server member count, including bots.
- The count is reconciled at startup, after joins and departures, and through a periodic check. Member verification uses a rate-safe REST fetch rather than repeated gateway requests.

## Season V development

Applications, team entry and roster sheets took shape while the announcements still carried Season IV branding.

<a name="changelog-57"></a>

### Season V open applications

*08 October 2026 · AVL Season IV · #57*

Branch `feat/s5-open-applications` · **Deployment** Unverified in this archive.

- `/sendapp` can open the Season V Captain application panel, with private numbered tickets for the team name, BrickColor, HEX colour and uploaded logo.
- Submitted teams receive temporary roles and can build their rosters while their name is reviewed.
- The TEAM APPS spreadsheet supports 18 application slots and 12-player rosters, including role-derived flags, relative timezones and eligibility colours.
- The season transition preserves archived Season IV records and refuses to replace a populated season that has not been archived.
- Season V round artwork and Council controls are added, together with boost tracking from the dates Discord makes available.

<a name="changelog-58"></a>

### Season V application integration

*08 October 2026 · AVL Season IV · #58*

Branch `integrate/s5-open-applications` · **Deployment** Production deployment recorded · 8 October 2026, 9:43 PM AEST

- The Season V application system has been integrated into the main bot, including private Captain tickets, temporary team roles and team-name reviews.
- Team applications and rosters are connected to the 18 application slots in the Season V Spreadsheet, preserving the surrounding sheet layout.
- The season transition checks that Season IV has been archived before switching the active league context.
- Season V round artwork, transaction controls and boost tracking are included in the integrated workflow.

<a name="changelog-59"></a>

### Country flags and team role placement

*08 October 2026 · AVL Season IV · #59*

Branch `feat/s5-flag-images-role-divider` · **Deployment** Production deployment recorded · 8 October 2026, 9:59 PM AEST

- Country flags in the application spreadsheet now use the supplied image assets, matched to Discord country roles and stored through the bot's asset archive.
- New Season V team roles will be placed below the Teams divider.

<a name="changelog-60"></a>

### Team icons in application sheets

*08 October 2026 · AVL Season IV · #60*

Branch `fix/s5-team-icon-sheet` · **Deployment** Production deployment recorded · 8 October 2026, 11:23 PM AEST

- Team icon cells will refresh their image links from the saved Discord archive when applications are submitted, icons are edited and scheduled reconciliation runs.
- Empty icon slots are cleared without disturbing the spreadsheet's merged cells.

<a name="changelog-61"></a>

### Season V entry eligibility

*08 October 2026 · AVL Season IV · #61*

Branch `feat/s5-eligibility-entry` · **Deployment** Production deployment recorded · 8 October 2026, 11:45 PM AEST

- Teams with an approved name and at least 6 players will be marked eligible, then offered Enter Season V rather than being enrolled automatically.
- Confirmed entries are assigned an available TEAMS slot, with disbanded slots made available again.
- Names still awaiting review are withheld from the approved-team workflow until a decision has been made.

<a name="changelog-62"></a>

### Application presentation and branding

*09 October 2026 · AVL Season IV · #62*

Branch `feat/s5-application-formatting` · **Deployment** Production deployment recorded · 9 October 2026, 6:09 PM AEST

- The application panel and welcome steps now use the supplied Season V layout, with separate name, BrickColor, HEX and logo steps.
- Colour selections display matching swatches, with the uploaded logo included in the final application presentation.
- Existing current-season Captains and rostered players are prevented from opening conflicting applications.
- Team branding updates refresh the relevant emoji and role icon, while transaction messages use bold team names.

<a name="changelog-63"></a>

### Officials setup fixes

*09 October 2026 · AVL Season IV · #63*

Branch `fix/officials-command-workflow` · **Deployment** Production deployment recorded · 9 October 2026, 6:12 PM AEST

- Official match setup now provides copyable game commands instead of requiring the AutoHotkey setup path, in both the live panel and its simulation.
- Referee team colours are selected to avoid white, pale colours and colours too close to the participating teams. Substitution-box guidance includes the relevant previews.
- Match commencement now points officials back to unfinished setup instead of replacing the active setup step.
- Late starts, retries and restarts can recover the match workflow without discarding the saved scores or setup position.

<a name="changelog-64"></a>

### Format review and command statistics

*09 October 2026 · AVL Season IV · #64*

Branch `feat/superdump-command-audit` · **Deployment** Production deployment recorded · 9 October 2026, 6:17 PM AEST

- Added staff previews for match, application and other recurring bot messages, with a saved validation decision for each format.
- Showed native Pick’em questions, choices and durations in a preview without opening an actual vote.
- Added command usage counters. The format-preview publisher was later retired.

<a name="changelog-65"></a>

### Disband and reapplication

*09 October 2026 · AVL Season IV · #65*

Branch `fix/s5-disband-reapplication` · **Deployment** Production deployment recorded · 9 October 2026, 7:56 PM AEST

- Disbanding now saves the team's changed state before updating its Discord presentation, preventing a failed message update from restoring the old application state.
- The Apply entry point is refreshed for the affected member, with targeted recovery for applications stuck after a disband.

<a name="changelog-66"></a>

### Team colour contrast

*10 October 2026 · AVL Season IV · #66*

Branch `fix/s5-team-text-contrast` · **Deployment** Production deployment recorded · 10 October 2026, 5:56 PM AEST

Team name and BrickColor text will automatically use black or white according to the background colour in TEAM APPS and TEAMS, while preserving the existing font formatting.

<a name="changelog-67"></a>

### Season V webhook presentation

*10 October 2026 · AVL Season IV · #67*

Branch `feat/s5-webhook-branding` · **Deployment** Production deployment recorded · 10 October 2026, 10:44 PM AEST

- Managed AVL webhooks will be reconciled to the Season V name and avatar.
- Outdated message overrides are prevented from replacing the current season branding, with a preview-and-apply maintenance path for existing webhooks.

<a name="changelog-68"></a>

### Application submission and season entry

*10 October 2026 · AVL Season IV · #68*

Branch `feat/s5-application-entry` · **Deployment** Production deployment recorded · 10 October 2026, 11:14 PM AEST

- Submitted applications now show the intended green confirmation, with ticket deletion scheduled for 5 minutes and recoverable after a restart.
- Application creation is processed in order to prevent duplicate tickets, with the correct Season V role mentions.
- Eligible teams notify their current Captain and show Enter Season V. Entry checks eligibility and remaining capacity again when clicked.
- Outdated entry buttons are removed without repeatedly pinging the Captain.

<a name="changelog-69"></a>

### Spreadsheet layout recovery

*11 October 2026 · AVL Season IV · #69*

Branch `fix/s5-team-apps-sync` · **Deployment** Included in a later production deployment record · 11 October 2026, 9:08 AM AEST

- Team blocks are located by their numbered heading and C / VC labels, allowing application and entered-team slots to move across rows or columns.
- Roster additions, removals and Vice Captain promotions follow the detected block, with old cells cleared and the six-player eligibility indicator updated.
- Missing or duplicate required slots stop the update before team values or formatting are written to an unintended area.

<a name="changelog-70"></a>

### Application polish

*11 October 2026 · AVL Season IV · #70*

Branch `fix/s5-application-polish` · **Deployment** Production deployment recorded · 11 October 2026, 9:08 AM AEST

- Uploaded team logos are preserved as supplied. Small colour swatches are kept to the recorded and final application messages.
- The application conversation uses the intended initial webhook message followed by bot messages, with its counter reset correctly.
- Spreadsheet slots are located from their Captain and Vice Captain anchors, allowing moved slots to synchronise and disbanded cells to clear correctly.
- Transaction history can replace old team mentions with plain bold team names, with retries for interrupted repairs.

<a name="changelog-71"></a>

### Universities theme

*11 October 2026 · AVL Season IV · #71*

Branch `fix/s5-universities-theme` · **Deployment** Production deployment recorded · 11 October 2026, 9:13 AM AEST

The Season V application theme has been changed to Universities.

<a name="changelog-72"></a>

### Application confirmation styling

*11 October 2026 · AVL Season IV · #72*

Branch `fix/s5-recorded-green` · **Deployment** Production deployment recorded · 11 October 2026, 9:21 AM AEST

Recorded name, BrickColor, HEX and icon messages will use green accents again, including a skipped HEX step. Input prompts remain blue.

<a name="changelog-73"></a>

### Season V launch recovery

*11 October 2026 · AVL Season IV · #73*

Branch `fix/s5-launch-reliability` · **Deployment** Production deployment recorded · 11 October 2026, 12:13 PM AEST

- Application and roster spreadsheet updates now retry from the latest saved team state after failures, rather than leaving a failed update unresolved.
- Disbanded applications have their old review controls cancelled, and name decisions require the appropriate active Moderator access.
- Council has a recoverable Commence Season V control for the launch presentation, application panel and related season setup.
- The launch control keeps track of completed steps so it can resume without blindly reposting the same announcements.

## Season V polish and automation

<a name="changelog-74"></a>

### Spreadsheet text fitting

*11 October 2026 · AVL Season V · #74*

Branch `fix/s5-sheet-text-fitting` · **Deployment** Production deployment recorded · 11 October 2026, 11:31 PM AEST

- Team and player names are measured against their spreadsheet cell widths, using the intended fonts, and reduced where necessary to fit.
- Shorter names and cleared slots return to their normal font sizes. Text overflow is clipped without changing the existing cell widths or merges.

<a name="changelog-75"></a>

### Team name size thresholds

*11 October 2026 · AVL Season V · #75*

Branch `fix/s5-name-size-thresholds` · **Deployment** Production deployment recorded · 11 October 2026, 11:39 PM AEST

Team-name fitting now allows less spare padding before reducing the font size, keeping names at 12pt where they fit. Player username padding is unchanged.

<a name="changelog-76"></a>

### Long team name padding

*11 October 2026 · AVL Season V · #76*

Branch `fix/s5-name-padding` · **Deployment** Production deployment recorded · 11 October 2026, 11:42 PM AEST

Reduced the padding used to measure long team names so more could stay at 12pt. Player username sizing stayed the same.

<a name="changelog-77"></a>

### Startup webhook recovery

*11 October 2026 · AVL Season V · #77*

Branch `fix/s5-startup-webhook-block` · **Deployment** Production deployment recorded · 11 October 2026, 11:52 PM AEST

- Webhooks already using the correct Season V branding will no longer receive unnecessary repeated avatar updates.
- Branding reconciliation runs without blocking the bot from becoming ready to handle commands.

<a name="changelog-78"></a>

### Season V team role ordering

*12 October 2026 · AVL Season V · #78*

Branch `fix/s5-team-role-order` · **Deployment** Production deployment recorded · 12 October 2026, 12:03 AM AEST

- Team roles will be arranged with older teams at the top and newer teams at the bottom, using their role creation order.
- Renaming or enrolling a team will not move it to a new position solely because that action occurred later.

<a name="changelog-79"></a>

### Roster username display

*12 October 2026 · AVL Season V · #79*

Branch `fix/lightning-username-font` · **Deployment** Production deployment recorded · 12 October 2026, 12:07 AM AEST

Preserved an approved 8pt roster display exception after automatic spreadsheet synchronization.

<a name="changelog-80"></a>

### Spreadsheet image renewal

*13 October 2026 · AVL Season V · #80*

Branch `fix/spreadsheet-image-refresh` · **Deployment** Production deployment recorded · 13 October 2026, 5:40 PM AEST

Renewed expiring image references used in roster sheets. Failed updates could retry without rewriting roster values or formatting.

<a name="changelog-81"></a>

### Workspace consolidation

*15 October 2026 · AVL Season V · #81*

Branch `chore/consolidate-avl-workspaces` · **Deployment** Production deployment recorded · 15 October 2026, 12:48 PM AEST

- Previously separate AVL bot and local GFX development work has been brought into the repository's main development history.
- The GFX tools remain optional and separate from the Discord bot runtime, with workspace guidance and checks for the consolidated setup.

<a name="changelog-82"></a>

### Captain list command

*22 October 2026 · AVL Season V · #82*

Branch `feat/avlcaptains` · **Deployment** Included in a later production deployment record · 23 October 2026, 3:02 AM AEST

- `/avlcaptains` will post enrolled current-season teams and their Captains in the formatting channel, following the TEAMS spreadsheet order.
- The list uses team emojis and bold names without pinging Captains. Pending applications and disbanded teams are excluded.

<a name="changelog-83"></a>

### Transaction roster counts

*22 October 2026 · AVL Season V · #83*

Branch `fix/s5-transaction-roster-display` · **Deployment** Included in a later production deployment record · 23 October 2026, 3:02 AM AEST

Season V transaction messages will show rosters out of 12 players rather than 13, with a targeted repair for the affected existing roster displays.

<a name="changelog-84"></a>

### Unknown and International flags

*22 October 2026 · AVL Season V · #84*

Branch `fix/unknown-international-flag` · **Deployment** Included in a later production deployment record · 23 October 2026, 3:02 AM AEST

The Unknown / International flag has been replaced with a grey question mark, with the matching archived asset and spreadsheet repair support.

<a name="changelog-85"></a>

### Season V workflow reliability

*22 October 2026 · AVL Season V · #85*

Branch `feat/s5-workflow-reliability` · **Deployment** Included in a later production deployment record · 23 October 2026, 3:02 AM AEST

- Moved Google Sheets network writes out of the shared command queue.
- Gave `/avlsnake` recipients controls to accept, deny or block. Pending requests expired when the transaction window closed.
- Kept team-name review decisions visible and allowed team blocks to move without losing formatting.
- Queued sheet refreshes after country-role changes and preserved historical branding when cleaning up old emoji.
- Distinguished a failed Bloxlink lookup from a successful profile refresh.

<a name="changelog-86"></a>

### Automatic channel introductions

*22 October 2026 · AVL Season V · #86*

Branch `feat/channel-headers` · **Deployment** Production deployment recorded · 23 October 2026, 3:02 AM AEST

- Generated a branded header and purpose description for newly created text and announcement channels.
- Used the channel topic when available and rendered headers for channels without prepared artwork.
- Recovered partially completed introductions without sending duplicates. Application tickets retained their own flow.

<a name="changelog-87"></a>

### October integration snapshot

*22 October 2026 · AVL Season V · #87*

Branch `main` · **Deployment** Production deployment recorded · 23 October 2026, 3:02 AM AEST

Merged the [automatic channel introductions](#changelog-86) into the main branch. This entry records the integration of the same feature.

## Late October through December

These entries group related changes from the league’s production repository. The public project launched under MIT on 11 December with sample data and installation documentation. See the [public changelog](../CHANGELOG.md) for the public code release.

<a name="changelog-88"></a>

### Roster eligibility and new-channel defaults

*27 October 2026 · AEST · #88*

- Seasonal consent resets and player-status rules became part of roster operations. Country flags persist across departures and rejoins.
- Channel introductions use simpler descriptions, and NeatQueue channels are excluded.

Production PRs #89, #90, #91.

<a name="changelog-89"></a>

### Discord AI, pickup identity and introduction review

*28 October 2026 – 29 October 2026 · AEST · #89*

- Added a Discord assistant that can inspect the deployed repository. Responses moved to standalone messages with link previews suppressed.
- Pickup accounts refresh against current identity data. Staff can review and revise new-channel introductions before publication.

Production PRs #92, #93, #94, #95.

<a name="changelog-90"></a>

### AI routing, ring histories and season banners

*29 October 2026 – 30 October 2026 · AEST · #90*

- The assistant gained adaptive model selection, escalation, shared tools and interactive controls.
- Troll ring histories now split into readable embeds with a consistent first-card identity and continuation thumbnails.
- Channel introductions can be followed by the season banner. Updates channels retain their own presentation.

Production PRs #96, #97, #98, #99, #100, #101.

<a name="changelog-91"></a>

### Season V application modal and recording descriptions

*30 October 2026 · AEST · #91*

- The Apply button opens a modal for team name, BrickColor, HEX colour and a required icon. Older application buttons route into the modal too.
- An owner captain can preview application notifications. Season V YouTube descriptions use the revised links and formatting.

Production PRs #102, #103, #104, #105.

<a name="changelog-92"></a>

### Season banners, trophies and role colour recovery

*3 November 2026 – 14 November 2026 · AEST · #92*

- Added the Season III banner to Bot Updates and made trophy names follow role-icon availability.
- Hardened permissions and post recovery. Season V sheet reconciliation ignores JSON key order so equivalent records do not trigger spurious changes.
- Backed up original role colours so they can be restored when boosts expire.

Production PRs #106, #109, #110, #111.

<a name="changelog-93"></a>

### Giveaways and roster tools

*8 December 2026 · AEST · #93*

- AVL took over Carl-bot’s reaction roles, sticky role handling and giveaways. Staff can view giveaway participants.
- Roster transactions became quicker and the revised Discord workflows kept track of the relevant team and player state.

Production PRs #112, #113.

<a name="changelog-94"></a>

### Eligibility, captain transfers and disbandment

*11 December 2026 · AEST · #94*

- Eligibility embeds show the live roster count, Council name approval and an entry button. Transaction, profile and sheet links use regular link styling.
- Vice Captain appointments can be made directly. Captain transfer decisions edit the original request. Disbandment uses an embed and a temporary team-role ping.

Production PRs #114, #115.

<a name="changelog-95"></a>

### League permissions and production data

*10 December 2026 – 11 December 2026 · AEST · #95*

- Tightened Discord command and button permissions, protected private match delivery and checked self-service roles at the point of assignment.
- Removed production dependence on starter data and made spreadsheet writes use explicit literal values and formulas.

Production commits `f522ef9`, `6d46cc3`, `8924efa`.

<a name="changelog-96"></a>
<a name="changelog-97"></a>
<a name="changelog-98"></a>
<a name="changelog-99"></a>
<a name="changelog-100"></a>
<a name="changelog-101"></a>
<a name="changelog-102"></a>

### 12 December · Season V changes

*12 December 2026 · AEST · #96*

lunicritic has pushed **10 new changes** to the AVL bot, regarding Season V team management, applications, transactions and member roles.
#### Changes
**Team edits and approvals**
- Captains and Vice Captains can use `/avlteamedit` to change their own team’s name, BrickColor, HEX colour or icon. Changes show provisionally in Discord and Sheets while staff review them.
- Either team leader can revoke a pending request. If staff reject it, the bot restores the previous details. Council can make direct changes with `/avlforceedit`.
- Public edit embeds show the fields that changed. Role icon sync preserves the signed image URL so approved icon changes can finish.

**Applications and enrollment**
- The public **Team Applications** panel is a plain Discord message with its **Apply** button. Submitted and rejected logs in `#application-updates` use matching embeds with green or red sidebars, footer avatars and rejection reasons where applicable.
- Eligible captains get an **Enter Season V** button. After enrollment, the prompt displays the team’s slot with **Enrolled in Season V**.
- Slots **9 and 10** are supported across enrollment, the TEAMS sheet and the first-round readiness check.

**Transactions and disbandment**
- Transaction embeds use higher-resolution Roblox headshots hosted in `#assets`. The bot removed standalone files from seven affected posts and kept the thumbnails in place.
- Both disband commands now finish roster formatting correctly. Discord cleanup retries after the disband is saved, and the confirmation follows the saved change.

**Member roles and releases**
- Human members receive all five border roles automatically, and the bot restores missing borders. Existing borders were removed from Discord bot accounts.
- The repository now defaults to testing, merging, deploying and verifying requested bot changes in production.

#### What this means for you
Team leaders can manage edits and enter Season V through the current controls. The league can take up to ten teams, and transaction thumbnails stay inside their embeds.

Production PRs #116–129.
