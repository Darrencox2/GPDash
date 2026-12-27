// The last 30 releases. Everything older lives in lib/changelog-archive.js,
// which the app loads only when someone asks to see it, so the release
// history is not shipped to every browser on every visit. Prepend new
// entries here as before; when this list grows past about 40, move the
// oldest into the archive (newest first there too).
export const CHANGELOG = [
  {
    version: '4.185.0',
    date: '2026-12-27',
    title: 'Audit log that sticks, one demand figure, one site staffing rule',
    changes: [
      { type: 'feature', text: 'The audit log is now kept. Entries pages write, such as a spend decision, a status change or an EMIS upload, are stored with who made them and are still there after a reload. The log also shows membership changes and TeamNet syncs. It is a permanent record, so the Clear log button has gone.' },
      { type: 'improvement', text: 'Site staffing on Capacity planning, Monthly, now counts a clinician at a site when they have any bookable slots there, urgent or routine, the same rule as Weekly and Week review. A site with one GP doing only urgent work no longer reads as short on Monthly and fine on Weekly. Expect fewer short days on Monthly.' },
      { type: 'improvement', text: 'Today, the morning briefing and the wall board now predict demand from the same inputs, including the weather forecast, so all three show the same figure.' },
      { type: 'improvement', text: 'The wall board has a coloured tile again, labelled Against predicted demand: urgent slots as a share of what predicted demand would need. The gauge beside it still reads against your urgent target.' },
      { type: 'improvement', text: 'The rota projection on Capacity planning, Weekly, used for weeks the EMIS export does not reach, now leaves out anyone with recorded absence that day: leave, long term absence, study and people past their leaving date. A half day of leave removes only that session.' },
      { type: 'fix', text: 'Reassigning buddy cover by hand now records its audit entry. The old one was refused by the database every time.' },
      { type: 'improvement', text: 'The EMIS report help card no longer shows a personal email address.' },
    ]
  },
  {
    version: '4.184.0',
    date: '2026-12-27',
    title: 'Polish across every screen',
    changes: [
      { type: 'improvement', text: 'Every screen, dialog and editor has been gone over in the new design, in dark and light, on desktop and on a phone: Rooms and room setup, Working days, Buddy settings, the people editors, every Practice settings editor, the setup wizard, Account, Changelog, sign-in, sign-up, password reset, two-step sign-in, invites, the admin pages, the legal pages and the error pages.' },
      { type: 'improvement', text: 'Today: the urgent gauge now reads against the urgent target, the same basis as the headline and the wall board, so the three no longer disagree. With no target set it shows a plain count and a link to set one.' },
      { type: 'improvement', text: 'Team People and Staff changes now give the same sessions figure. People says how many are in working patterns and who is not working them this month.' },
      { type: 'improvement', text: 'Buddy cover uses one vocabulary: people are in or not in, and not in is away or on a day off. Capacity planning shows site staffing as one chip per site in each day. Week review lists every open item by day, worst first.' },
      { type: 'improvement', text: 'Dialogs and side panels keep keyboard focus inside, close on Escape and hand focus back. Deletes and resets ask first and say what is lost, and the starting focus on a destructive confirm is Cancel. Buttons, links and switches are large enough to tap on a phone.' },
      { type: 'fix', text: 'Locum spend: session rates and every Confirm or Not an extra decision were lost on reload. They are now saved.' },
      { type: 'fix', text: 'The public buddy page no longer sends the free text reason or time of a manual cover change in its data. Neither was ever shown on the page.' },
      { type: 'fix', text: 'Practice settings: slot filters, targets, buddy rules, the TeamNet address, practice details and the data clears could say saved when the change had been refused. Each now names the failure and puts the control back.' },
      { type: 'fix', text: 'Buddy cover: the Working days grid no longer fails to open, Reassign saves against the right person, and annual leave no longer shows as a day off. Changes record your name, not your email.' },
      { type: 'fix', text: 'Rooms: monthly room bookings now apply, people in less common staff groups appear in the list, and viewers can no longer change bookings or room setup from the page.' },
      { type: 'fix', text: 'Planner: a plain click on a name no longer counts as a move, and a saved plan that cannot be read stops with an error, where before it opened as a blank board that could overwrite the plan.' },
      { type: 'fix', text: 'Today no longer scrolls sideways on a phone. The wall board no longer cuts off the last site under In today, and with no appointment report it shows a dash, not nought percent. The briefing prints on one page.' },
      { type: 'fix', text: 'Week review no longer says a week was marked as reviewed when the save failed. Pausing a scheduled report no longer makes it read as holding no reports. Closing the person details drawer or Working days quickly no longer loses the last edit.' },
      { type: 'fix', text: 'Setup wizard: the EMIS step now accepts a dropped file, and the details step no longer accepts an invalid postcode or list size. The admin errors page now requires two-step sign-in like the other admin pages.' },
    ]
  },
  {
    version: '4.183.0',
    date: '2026-12-27',
    title: 'Every page rebuilt to the new design',
    changes: [
      { type: 'feature', text: 'Every page has a new layout. Each opens with one row: a headline sentence on the left, the views of that place and its actions on the right. Underneath, panels, stat strips, coloured slot tiles and status chips replace the older cards. Every function is still there.' },
      { type: 'feature', text: 'Today has an urgent gauge, morning and afternoon cards with the duty doctor, this week as bars, who is in grouped by site with each person and their morning and afternoon urgent slots, routine capacity as four rings, and the noticeboard.' },
      { type: 'feature', text: 'Morning briefing is three columns that print on one page. The wall board is redrawn for reading across a room, with routine capacity and the forecast on a second view.' },
      { type: 'feature', text: 'Buddy cover has a card per day, a table of who covers whose results, a Check against EMIS card, a Share with the team card and attendance by site.' },
      { type: 'feature', text: 'Capacity planning is one six week grid on desktop and phone, with a stat strip under it. Week review has a strip of the week, a list of checks and a list of open items.' },
      { type: 'feature', text: 'Team People shows each person with their site, week pattern, sessions and status. Staff changes opens on the next six months, with the year view one click away. Planner shows the normal week as tiles with the design check beside it.' },
      { type: 'feature', text: 'Reports, Locum spend, Meetings and My rota are rebuilt in the same way. Practice settings is now a menu on the left with the chosen setting on the right, and slot filters can be switched there.' },
      { type: 'feature', text: 'Phones get a bar along the bottom for Today, Buddy, Capacity, My rota and More.' },
      { type: 'improvement', text: 'Text is now drawn at true size by default, not magnified by a quarter, so more fits on a screen. Large is still in the menu at the bottom of the sidebar.' },
      { type: 'fix', text: 'Site staffing on Capacity planning no longer fails when switched on, and its count of short days is no longer always nought.' },
      { type: 'fix', text: 'The Set status menu on Buddy cover no longer fails when clicked. Someone away whose coverer is no longer in now shows as No cover.' },
      { type: 'fix', text: 'Saving capacity targets in Practice settings no longer overwrites a slot filter change made since the page was opened.' },
    ]
  },
  {
    version: '4.182.0',
    date: '2026-12-27',
    title: 'EMIS leads who is in',
    changes: [
      { type: 'feature', text: 'Buddy cover now takes who is in from EMIS. Where the EMIS upload covers a date, anyone with a session that day counts as in, including admin and meeting sessions, and anyone with nothing counts as not in. This holds on days that are not their usual working days too, so a partner working a different day no longer needs marking in by hand. Beyond the end of the upload, working days and TeamNet are used as before.' },
      { type: 'feature', text: 'A usual working day with nothing in EMIS and no leave recorded is read from its neighbours. One such day on its own, with the person working either side, is treated as a swapped day off and cover only views results. Two or more in a row are treated as away and cover files and actions results.' },
      { type: 'feature', text: 'If EMIS has a session for someone on a day TeamNet has them on leave, they are shown as in and the day is flagged on Buddy cover as Shown as in, EMIS has sessions but TeamNet has leave, so one of the two can be corrected.' },
      { type: 'improvement', text: 'A manual in or out change now applies to the person changed and nobody else. Before, one change froze the whole day, so later EMIS or TeamNet updates for everyone else were ignored. Setting someone back to what EMIS says removes the manual change.' },
      { type: 'improvement', text: 'An absence entered by hand in GPDash, and a leaving or long-term absence period, still win over EMIS. A leaver with sessions left in EMIS is not brought back, and the day is flagged instead.' },
      { type: 'improvement', text: 'Today, the wall board and the Briefing use the same order: manual change, hand-entered absence, EMIS, then TeamNet leave. The public buddy page reads who is in from the cover stored for the day, so it always agrees with the cover it shows.' },
      { type: 'improvement', text: 'Buddy cover says which EMIS upload it is following, and the hover on each person explains in plain words why they are in, off or away.' },
      { type: 'fix', text: 'The record of who was changed by hand on a day was lost each time the page reloaded. It is now kept.' },
      { type: 'fix', text: 'The public buddy page is never sent the name of the person who made a manual change.' },
      { type: 'tweak', text: 'Saving no longer rewrites the stored in and out rows for every hand-changed day when only one day changed.' },
    ]
  },
  {
    version: '4.181.0',
    date: '2026-12-26',
    title: 'Every working page opens with the answer',
    changes: [
      { type: 'feature', text: 'Buddy cover, Capacity planning, Staff changes and Locum spend now each start with one sentence, as Today does. Buddy cover says how many are away and whether everyone is covered. Capacity planning says how many short days are in the weeks ahead and which comes first. Staff changes says sessions a week now against the end of the view, and the low point on the way. Locum spend says the month total and how many sessions are waiting for a decision. Each sentence is worked out from the figures already on the page.' },
      { type: 'improvement', text: 'Where a headline says no urgent target is set, managers get a Set targets link straight to Settings, Targets and demand. Buddy cover has a Buddy rules button that opens that tab in Settings.' },
      { type: 'improvement', text: 'On a phone the tabs at the top of a page stay on one row and scroll sideways rather than wrapping onto a second line.' },
      { type: 'tweak', text: 'Buddy cover and Capacity planning sit on the same flat ground as every other page in the dark theme. On Locum spend the month total and the All paid extras button are no longer amber, which is kept for things that need a look.' },
      { type: 'fix', text: 'Someone who is not a manager and opened Team, People by its address saw Staff changes with no tab lit. They are now moved to the Staff changes tab properly.' },
    ]
  },
  {
    version: '4.180.0',
    date: '2026-12-26',
    title: 'Today opens with the answer',
    changes: [
      { type: 'feature', text: 'Today now starts with one sentence that says how the day stands: Short day, Tight morning, On target or Over target, with the number of urgent slots short or spare and the morning and afternoon figures beside it. It is worked out from the same totals and the same bands as the two session panels underneath, so it cannot disagree with them. On a day with no urgent target it says so rather than guessing.' },
      { type: 'tweak', text: 'On Today, CSV uploaded is now a quiet status with a green dot rather than a green button, and Upload CSV is the one indigo button while it is still to do. The Huddle board button is now called Wall board, matching its tab, and is no longer purple, which is the colour for the duty doctor.' },
      { type: 'note', text: 'Five components that nothing had used for some time have been removed: the old Team members page, the old buddy week view, the demand and capacity connector, the old login screen and the clinician linker. Nothing visible changes.' },
    ]
  },
  {
    version: '4.179.0',
    date: '2026-12-26',
    title: 'Marking someone off leads to Buddy cover',
    changes: [
      { type: 'improvement', text: 'When you mark a clinician off today from the Today page and they are part of buddy cover, you are now taken straight to Buddy cover once it is saved, because that is where their results get picked up and where the cover is checked. The dialog says this before you confirm. Marking off someone who is not in buddy cover works as before and you stay on Today.' },
      { type: 'note', text: 'The absence itself is recorded exactly as it was, with its reason. Both pages already read the same absences, so they agree on who is in.' },
    ]
  },
  {
    version: '4.178.0',
    date: '2026-12-26',
    title: 'Settings lists every setting',
    changes: [
      { type: 'feature', text: 'Settings has a new Page settings tab. Slot filters, staffing minimums, ward rounds and activities, locum rates, and sites and rooms are each set on the page they affect, and until now you had to know which page had the cog. They are listed here with a line on what each one decides, and each opens its page with the editor already open.' },
      { type: 'improvement', text: 'Settings tabs are named for what they hold: Buddy rules, Targets and demand, and TeamNet and imports. The selected tab is marked in indigo like everything else that is selected. Wording on Today that pointed to Practice, Demand model now says Settings, Targets and demand.' },
      { type: 'note', text: 'The editors themselves have not moved and nothing is stored differently.' },
    ]
  },
  {
    version: '4.177.0',
    date: '2026-12-26',
    title: 'Team has a People page',
    changes: [
      { type: 'feature', text: 'The clinician table and the working days grid have moved out of Practice settings and into Team, under a new People tab. It is the same table doing the same job; it sits there because it is the team, not configuration, and it now lives beside Staff changes and the Planner, which are about the same people.' },
      { type: 'improvement', text: 'Every link that used to open Practice settings at the Clinicians tab now opens Team, People, including the unconfirmed staff banner on Today, the working pattern buttons on Buddy cover and the setup strip. An old link or bookmark to the Clinicians tab is redirected rather than broken.' },
      { type: 'note', text: 'People is shown to managers, because it edits the team. Everyone else opens Team on Staff changes. When you leave People after making changes, the rest of the dashboard refetches so it is not working from a stale team list.' },
    ]
  },
  {
    version: '4.176.0',
    date: '2026-12-26',
    title: 'Eight places instead of twelve',
    changes: [
      { type: 'improvement', text: 'The sidebar is now a list of places and each place shows its views as tabs across the top of the page. Today holds Overview, Briefing and the Wall board. Capacity planning holds Monthly, Weekly, Week review and Rooms. Team holds People, Staff changes and the Planner. Reports, Locum spend, Meetings and My rota stand alone. Nothing has been removed; pages that were separate sidebar rows are now one click further in, beside the pages they belong with.' },
      { type: 'improvement', text: 'Practice settings has left the list, since it is not somewhere you go during the day. Managers reach it from the cog beside the practice name at the foot of the sidebar, from the menu next to it, or from the command palette.' },
      { type: 'note', text: 'Section addresses have not changed, so bookmarks, emailed links and the command palette still land where they did. Rooms had been hidden while unfinished; it is back as a tab for practices that have rooms set up, and for managers so they can set them up.' },
    ]
  },
  {
    version: '4.175.0',
    date: '2026-12-26',
    title: 'Slate: colour only where it means something',
    changes: [
      { type: 'improvement', text: 'In the dark theme, card headers no longer each carry their own tint and the large panes no longer glow violet, blue or cyan. Surfaces are flat steps of the same slate. The colours left on the page are the ones with a meaning: the four capacity states, the three site colours, and indigo for the thing that is selected.' },
      { type: 'tweak', text: 'The sidebar is one solid tone, a step darker than the page, instead of a gradient.' },
      { type: 'note', text: 'The light theme is unchanged.' },
    ]
  },
  {
    version: '4.174.1',
    date: '2026-12-26',
    title: 'Four links that went nowhere',
    changes: [
      { type: 'fix', text: 'The NHS benchmarks prompt on Today linked to a page that does not exist. It now opens your practice settings.' },
      { type: 'fix', text: 'The button in a scheduled report email, and the one in the unsubscribe notice, opened the practice picker instead of Reports. The link now names the practice and the section survives the redirect.' },
      { type: 'fix', text: 'The command palette listed manager-only and leadership-only pages to everyone, and choosing Practice from it showed an empty page. It now follows the same rule as the sidebar, and Practice settings opens properly.' },
      { type: 'fix', text: 'Locum spend could be opened by address by someone who is not a manager. It now says who the page is for instead of showing figures.' },
      { type: 'fix', text: 'The section render test failed at weekends and on bank holidays, because Today correctly says the practice is closed on those days. The test now accepts that.' },
    ]
  },
  {
    version: '4.174.0',
    date: '2026-11-09',
    title: 'Week in review reads at a glance and opens up on demand',
    changes: [
      { type: 'improvement', text: 'The first version put every check for every day on screen at once, which was too much to take in. The page is now built in layers. A status line says whether the week is reviewed and how much is open. Five day tiles each carry a verdict, the duty doctors and the urgent percentages. Below them, one line per check across the week with a verdict: urgent capacity, predicted demand, clinicians per site, duty doctor, ward rounds, other activities, plan against EMIS, staff changes' },
      { type: 'feature', text: 'Click a day and its full checklist opens underneath, one line per item with a dot for its state and the acknowledge button beside anything flagged. Click a check and its five-day detail opens underneath. Open items sit in their own list, acknowledged ones hidden behind a toggle, and the explanation of how the checks work is folded away' },
      { type: 'feature', text: 'Everything you might want to follow is a link. A name opens that person on My rota, a day opens on Today, an urgent or site figure opens the capacity week view, a ward round opens its set-up, a staff change opens Staff changes, and an open item jumps to its day' },
    ]
  },
  {
    version: '4.173.0',
    date: '2026-11-09',
    title: 'Week in review: the pre-flight check for next week',
    changes: [
      { type: 'feature', text: 'A new Week in review page under Planning. It opens on next week, the week there is still time to fix, with one column per day and one row per thing that must be right before the week goes live on EMIS: urgent slots against the target set in Capacity planning, GPs with bookable slots at each site against the site minimum, who is duty doctor each session, who holds each ward round, other activities such as teaching and clinics, predicted demand against the urgent slots offered, and where the rota and EMIS disagree' },
      { type: 'feature', text: 'Everything that is not fine is also a flag underneath: needs fixing, worth a look, or for information. A reviewer can acknowledge a flag with a reason, which the next reviewer sees, and an admin or leader marks the week reviewed when it has been looked at. Who reviewed it and when sits at the top of the page' },
      { type: 'feature', text: 'Ward rounds are set up on the page itself: each home, the days it happens, and who usually does it. The EMIS ward round slot says a GP is doing a round but not which home, because its location is the base surgery of the GP, so holders are matched to a home by the usual GP. A round nobody holds is red, a round held by someone other than the usual GP is amber, so cover is visible and checkable' },
      { type: 'feature', text: 'Plan against EMIS compares the session rota and absences with who actually has slots. Someone on the rota with no EMIS slots is not set up. Someone away who still has slots needs them blocked. Names in the export that match nobody on the register, usually locums, are listed for information' },
      { type: 'feature', text: 'Staff changes that start or end in the week, a new starter, a leaver, a change of sessions, leave beginning or ending, are listed beside the flags so the rota can be checked against them' },
      { type: 'note', text: 'Which slot types count as a ward round or an activity is suggested from the export and can be changed with the cog. Reviews are stored per practice per week in a new table, readable by every member and written by admins and leadership, the same rule as day notes' },
    ]
  },
  {
    version: '4.172.0',
    date: '2026-10-21',
    title: 'Next week on the buddy board starts on Monday again, not Sunday',
    changes: [
      { type: 'fix', text: 'The week arrows on the buddy board moved the view by exactly seven times twenty four hours. The week the clocks go back has an extra hour in it, so stepping from Monday 19 October landed at 11pm on Sunday 25 October. The whole of the next week then ran a day early: the Monday tab showed and saved Sunday, Tuesday showed Monday, and so on to Friday showing Thursday, and every week after it stayed a day out until the page was reloaded' },
      { type: 'fix', text: 'The arrows and the [ and ] keys now step by calendar weeks, on both the daily and weekly buddy views, so the date is right whichever side of a clock change it falls' },
      { type: 'note', text: 'Nothing was saved against a shifted date before the fix: the database has no buddy allocations, daily overrides or closed days on a weekend' },
    ]
  },
  {
    version: '4.171.0',
    date: '2026-10-11',
    title: 'CPD is covered like a day off, not like annual leave',
    changes: [
      { type: 'improvement', text: 'A clinician away on CPD used to be treated exactly like annual leave, so whoever covered them had to file and action every result. They come back the next working day to deal with those themselves, so CPD now gets the same treatment as a day off: the buddy views their results and leaves the rest' },
      { type: 'improvement', text: 'The exception is when the next day they are actually in is annual leave. Then nobody is coming back, so cover goes up to file and action as before. Further CPD days are skipped when looking for that next day in, and leave before a CPD day does not count' },
      { type: 'improvement', text: 'A CPD entry also stops upgrading a neighbouring ordinary day off. Before, a day off followed by a CPD day was treated as if the CPD day were leave' },
      { type: 'feature', text: 'Anyone in the View column because of CPD is tagged CPD, on the daily and weekly buddy views, on the public buddy page, and in the copied EMIS report as AB (CPD), so the buddy knows why they are out and that nothing more is needed' },
      { type: 'fix', text: 'The status hover on the buddy page never explained an ordinary day off, because it checked for a status spelled differently from the one it was given. It does now, and it explains CPD days too' },
      { type: 'note', text: 'Half day CPD is unchanged: someone on CPD for one session of a two session day is still in. Eight new tests pin the rules' },
    ]
  },
  {
    version: '4.170.0',
    date: '2026-10-09',
    title: 'Staff changes no longer forget a change once the rota catches up with it',
    changes: [
      { type: 'fix', text: 'The sessions figure beside each name on Staff changes is what the working pattern says today, which the buddy board and capacity need it to be. But every month on the chart started from that same figure, so a change recorded for a date that has already passed read as no change at all: Justin on 6 today with a June change from 4 to 6 was drawn at 6 all year with nothing in June. Worse, the day a working pattern was updated to match a future change, that change went quiet too and the months before it were redrawn at the new number. The year now starts from what the person worked before their first past change, and only the months after a change show its new number' },
      { type: 'improvement', text: 'Change sessions now asks from X to Y rather than just the new total. The from figure fills in with what the person is on at that date and follows the date until you type over it. For a date that has already passed the rota already shows the new number, so the dialog says to check the from figure, which is what draws the step on the chart and in the months before it' },
      { type: 'improvement', text: 'A change still in the future that was recorded before this release learns its from figure the next time the plan is saved, so it keeps its step once its date passes. A change that has already happened and has no from figure is left as it was and still reads as no change' },
    ]
  },
  {
    version: '4.169.0',
    date: '2026-10-03',
    title: 'A finished leaver stays left, saves stop tripping over each other, and buddy cover has a Refresh button',
    changes: [
      { type: 'fix', text: 'When a Has left wind-down reached its end date, the person was meant to be marked as left. That step only ran in an editor browser after the EMIS data had loaded, and until it did the person read as active with their cover absence over, so the buddy engine put them straight back on the rota covering colleagues. A finished leaver wind-down now counts as left from the day after its end date for everyone, the moment the data loads, and the server writes the change to the clinician record' },
      { type: 'fix', text: 'The someone else saved a change banner kept appearing when nobody else was editing. Saves from the same tab could overlap: a slow save was still on its way when the next one started, so the second one carried a version number the first had just used and was refused as a conflict. Saves now go one at a time, and edits made while one is in flight are sent together straight after it' },
      { type: 'improvement', text: 'Buddy cover has a Refresh button. It loads the latest saved staff, absences and cover without reloading the page, then rebuilds the next four weeks if anything changed, so a status set in Practice settings or by someone else shows up straight away. The Reload button on the conflict banner now does the same' },
    ]
  },
  {
    version: '4.168.0',
    date: '2026-10-02',
    title: 'Why verification codes never arrived, traced in the auth logs and closed off',
    changes: [
      { type: 'fix', text: 'Resend code could promise an email that would never come. When the link in the first email had already been opened by a mail scanner or another device, the account was confirmed without the user knowing, and from then on the authentication service accepted every Resend with a success response and sent nothing, by design, so as not to reveal which addresses exist. Our screen said New code sent. Seen in the logs for a real user on 29 September: the link was opened 27 seconds after signup from a different browser, Resend returned success three times, nothing arrived, she gave up. The signup screen now holds the password and simply tries to sign in, before every resend, after any rejected code, and each time you return to the tab from your mail client. If the account is already confirmed you go straight in and never see the code screen again' },
      { type: 'fix', text: 'The invite page offered Sign in and Create an account as equals to someone with no account yet. The same user tried to sign in twice and asked for a password reset three times before pressing Create an account, and none of those five attempts could produce an email because there was no account to reset. The page now knows whether an account exists for the invited address and leads with the right door: Create an account for a new person, Sign in with a Forgot password beside it for an existing one, and a note about the confirmation code for an account that was started but never confirmed' },
      { type: 'fix', text: 'The reset password screen says plainly that if you have never created an account, no email will come, with a link to create one. It cannot say so for your particular address without revealing which addresses are registered, so it says it in general' },
      { type: 'improvement', text: 'The confirmation and reset emails now lead with the 6-digit code and demote the link, saying why: the link only works in the browser that started the process, and on NHS mail it is often opened by the virus scanner first. Reset emails were link first and code second, and in two days of logs no reset link was clicked by any human. The new templates are in the email templates document and need pasting into the authentication settings; that is a settings change, not a code one' },
      { type: 'tweak', text: 'The set new password screen quoted the old password rule, a letter and a digit, when refusing a weak password. It now quotes the real one' },
    ]
  },
  {
    version: '4.167.0',
    date: '2026-09-15',
    title: 'Every headline number says what it is a ratio of, and the page reads to a screen reader',
    changes: [
      { type: 'fix', text: 'The wall board and Today disagreed about the same morning. The board said 85 per cent where Today said 94, 765 routine slots where Today said 649, and 10 clinicians where Today said 19. Two of those were real differences that nothing on screen explained, and one was simply wrong: the board tile labelled Routine 28 days was adding up 30 days of them' },
      { type: 'fix', text: 'The coverage dial had no caption at all, so the largest number on the page did not say what it was a ratio of. It now prints the count and the target under the needle and names where that target came from, predicted demand or the expected capacity table, which is the whole of the difference between the two readings' },
      { type: 'fix', text: 'The dial also used its own set of band thresholds, so 80 per cent was called Good there and Tight on the bar directly below it. Both now use the same scale. On top of that the dial averaged the two sessions, so a comfortable morning could hide a short afternoon: it keeps the average as its number but takes its colour and its word from the worse of the two. A headline greener than its own detail is the one that gets acted on' },
      { type: 'fix', text: 'Clinicians today means two different things in two places. On Today it counts clinicians offering bookable slots; on the board it counts who is in the building. Both said of 39 active and nothing else. Each now names which question it is answering' },
      { type: 'improvement', text: 'The Today page had exactly one heading in the whole of it, the word Today. Urgent on the day, Who is in today, Routine GP wait times, Routine Capacity, Morning, Afternoon and the rest were all plain text, so a screen reader user had no heading navigation and had to arrow through 3600 pixels in a straight line. They are real headings now, which changes nothing on screen' },
      { type: 'improvement', text: 'Added a skip link, and the sidebar now marks its active row with aria-current. Every section change used to re-present eleven nav buttons with no way past them and nothing saying which one you were on' },
      { type: 'fix', text: 'Toasts were never announced. That included the save conflict message, so a screen reader user was told nothing at all when an edit was refused' },
      { type: 'fix', text: 'A refused save is now a banner that stays, with a Reload button, carrying the whole explanation. It used to be a toast that dropped the second half of the sentence and left after twelve seconds, which is the one state on the page that actually requires an action' },
      { type: 'fix', text: 'Site and role badges were white text on the brand colours: 1.98 to 1 on Banwell lime, 2.15 on amber, 2.80 on Locking orange, against a floor of 4.5. These are the 22 by 13 chips that say which building a colleague is in, and two clinicians here share initials. The hue is the identity and has not moved; the ink now picks whichever of dark or white reads on it. Winscombe violet sits exactly on the crossover and could not clear the floor either way, so for that one the fill is a shade deeper' },
      { type: 'fix', text: 'Off today and the hide control were spans inside a button. That is invalid, and it meant every clinician announced as Off today X ME Madeleine Edwards Salaried GP 9 B, the destructive verb first. They are real buttons beside the card now, reachable by keyboard, visible on focus as well as hover so they exist on a phone, and at least 24 by 24 rather than 11 by 20' },
      { type: 'improvement', text: 'Everything now honours prefers reduced motion. Nothing did: not the slide and fade keyframes, not the transition on every nav row and person card, not the dial sweep, and not the progress bar, which loops forever' },
      { type: 'fix', text: 'Sidebar section labels were 2.36 to 1 at 11 pixels. They now clear the contrast floor against both ends of the sidebar gradient' },
      { type: 'fix', text: 'The buddy cover attendance grid stops at two columns until 1400 pixels. At three it was cutting every name to about five characters on the page whose entire job is saying who is covering whom' },
      { type: 'tweak', text: 'CCAS, NHS, PCN and EMIS join CPD and the rest in surviving sentence casing, so they stop appearing as Ccas and Emis' },
    ]
  },
  {
    version: '4.166.0',
    date: '2026-09-15',
    title: 'Today opens on the morning question instead of the summary',
    changes: [
      { type: 'improvement', text: 'Urgent on the day now leads the Today page. The morning and afternoon bars, their targets and the duty doctor sit in the first screen rather than just past it. On a 1440 by 900 laptop that section used to begin 21 pixels below the fold, so the first thing anyone saw was a gauge and a national benchmark and the answer to are we short this morning was a scroll away. On a phone it now starts 144 pixels down rather than roughly 1400' },
      { type: 'improvement', text: 'The summary gauge and its four tiles moved below that section, and on the days with no notices they run as a single row rather than a 2 by 2 block beside an empty panel. The gauge is smaller. Together those take about 470 pixels out of the top of the page and 185 out of its total height' },
      { type: 'improvement', text: 'The noticeboard gives its column back on the days it has nothing in it. It was holding a 251 by 506 pixel empty rectangle in the best position on the page. It is now a single line under the summary with the add box inline, and it takes the full panel back the moment a notice exists' },
      { type: 'fix', text: 'The Post button on the noticeboard was drawn 27 pixels outside its own card, because the text box beside it would not shrink below the width of its own placeholder' },
      { type: 'fix', text: 'On a phone the noticeboard used to render first, so a duty GP opened the dashboard on an empty box with a text field in it. It was also first in the keyboard tab order on a desktop, ahead of any content. Both came from the summary and the noticeboard sitting in the markup in the opposite order to the one they are drawn in, corrected with a display override that only applied on wide screens. The markup order is now the real order and the override is gone' },
      { type: 'improvement', text: 'The NHS demand ribbon moved to the foot of the page. It is a monthly comparison against other practices, not a morning read, and it was taking 73 pixels of the first screen every day' },
      { type: 'fix', text: 'The Urgent on the day heading no longer wraps its slot filter onto a second line on a phone' },
    ]
  },
  {
    version: '4.165.2',
    date: '2026-09-13',
    title: 'Hovering a card on the right of the buddy board no longer takes the board down',
    changes: [
      { type: 'fix', text: 'Resting on a clinician card near the right of the buddy cover board replaced the whole section with an error page. The explanation tooltip measures where it actually landed and slides itself back on screen if it overhangs the edge, but its entrance animation was overriding that slide, so the measurement never changed, the correction was applied again and again, and React stopped the page rather than loop forever. The slide and the animation now sit on separate elements, so the correction takes effect on the first try' },
      { type: 'fix', text: 'The same correction now gives up after a few attempts whatever the browser reports, so a tooltip that cannot be placed perfectly sits slightly off rather than taking the section down with it' },
    ]
  },
  {
    version: '4.165.1',
    date: '2026-09-04',
    title: 'The email signature card is hosted here now',
    changes: [
      { type: 'feature', text: 'The signature card is served from www.gpdash.net/signature.png, so an email signature can link to it rather than attach a copy to every message that goes out' },
      { type: 'improvement', text: 'That single file is the only thing on the site permitted to load cross origin. Every response we send carries a resource policy of same origin, which is exactly what a browser based mail client would use to refuse to render the image, so this one path opts out and everything else keeps the strict setting. The header is emitted once rather than twice, because the site wide rule now excludes this path instead of relying on override order. It is also cached for a year, the URL being fixed' },
    ]
  },
  {
    version: '4.165.0',
    date: '2026-09-04',
    title: 'Two people can edit at once without one of them losing the work',
    changes: [
      { type: 'feature', text: 'Saving a structural change now takes an optimistic lock. Every practice carries a version number; the browser holds the one it loaded and hands it back when it saves, and a save whose version has moved on is refused with an explanation rather than applied. Until now the second of two people editing the same practice silently overwrote the first, with no error and nothing on screen to say a change had just been undone' },
      { type: 'improvement', text: 'The lock covers structural saves only, which is the rota, the clinician list, absences, settings and closed days. In and Out toggles, rota notes and buddy allocations still take the fast path, because those write one key at a time and last-write-wins is the behaviour you actually want on a shared board. A refused save keeps your edits on screen and adopts the other version, so repeating the action deliberately goes through' },
      { type: 'fix', text: 'Forty seven database functions could be called without signing in, including the ones that delete a user and delete a practice. Every migration locked its functions down by revoking from PUBLIC, but Supabase grants execute directly to the anonymous role, which a revoke from PUBLIC does not touch, so the lockdown line had never done anything. Nothing was exploitable, because each function checks the caller itself and those checks are what has been holding the line, but there was no second layer behind them. There is now' },
      { type: 'fix', text: 'The demand history summary view ran as its owner and so ignored row level security. It groups by practice with no filter of its own, so any signed in user who dropped the practice filter the app happens to send could read row counts, date ranges and upload times for every practice on the platform. It now honours the same policy as the table underneath it' },
      { type: 'fix', text: 'Recurring meeting dates were generated one day early through British Summer Time. A weekly Wednesday schedule produced Tuesdays from late March to late October and then corrected itself at the October clock change, because the date was formatted by converting local midnight to UTC first. This is why a series could appear to move mid run' },
      { type: 'fix', text: 'A practice user who was not linked to any clinician could edit a rota note that had no clinician attached, because two undefined values compared as equal. Both sides must now actually exist' },
      { type: 'improvement', text: 'Six trigger functions now pin their search path, and the linter finally reports on our own code. It was returning ninety eight errors from the build output directory because nothing was ignored, which buried the real warnings so thoroughly that nobody read them. Those warnings are now all resolved: seventeen were memo dependencies rebuilt on every render, which meant the memo below never memoised anything, and the rest are either fixed or carry a written reason for staying as they are' },
      { type: 'improvement', text: 'Roughly a hundred and twenty new unit tests over the parts that had none: role permissions, retention policy, the huddle CSV retention window, the calendar feed, recurring meeting dates, rate limit buckets, setup completion and the shared API input guards. Two of the bugs above were found by writing them. There is also a new SQL script in supabase tests that proves the anonymous role cannot reach the privileged functions, to be run after any migration that adds a function or a view' },
    ]
  },
  {
    version: '4.164.0',
    date: '2026-09-03',
    title: 'Light mode rebuilt: the dark theme measured onto a light ground',
    changes: [
      { type: 'feature', text: 'Light mode is now Clear, and it is the dark theme translated rather than inverted. The page is a cool grey blue, cards are white, and depth runs the same direction it does in dark: whatever is in front is lighter. Paper is gone. Dark remains the default and is unchanged' },
      { type: 'feature', text: 'The sidebar stays dark in light mode. It reads from its own set of colours that do not flip with the theme, so the half of the screen you navigate by never glares and the app still looks like itself. That is the thing that makes this a translation rather than a flip' },
      { type: 'fix', text: 'The four capacity state chips on capacity planning were unreadable in light. Their colours were hardcoded to the dark palette, pale text on a fifth of a tint, with no light values and no theme branch, so chips that run at 7.5 to 1 on the dark page were sitting at 1.4 to 1 on a cream card. They now carry a value per theme and clear 5.5 to 1' },
      { type: 'fix', text: 'About 880 colours across 145 files were written as literal hex codes chosen for a dark page, which is why light mode kept producing pale text on pale backgrounds. Every one that is drawn as text now reads a token that has a value in both themes. The dark value behind each token is exactly the hex it replaced, so dark renders unchanged' },
      { type: 'fix', text: 'Tailwind palette classes had the same problem as the slate ones fixed in v4.153.0. Amber, red, emerald, cyan, purple, indigo, violet, blue and sky at their 200 to 400 weights are tints picked against a dark page and had no light value at all, so amber 300 sat at 1.3 to 1 on a white card. The 600 weights were barely better at 3.2 to 1' },
      { type: 'fix', text: 'White was being used as an ink as well as a fill. On a saturated chip that is correct in either theme, but as a heading colour it was white on a white card. Headings now use a token that is white in dark and near black in light, and white on coloured fills is untouched' },
      { type: 'improvement', text: 'The colour fingerprint on panel headers is calmer. A light header carried its hue at 52 per cent plus two radial gradients plus a coloured glow, against 18 per cent fading to nothing in dark, so the two themes did not read as one design. It is now a flat 12 per cent band with a hairline beneath it' },
      { type: 'improvement', text: 'The quiet end of the text ramp exists again. Faint and mute were both the same grey in light, so the quietest tier had nothing below it to be quieter than. There are three distinct steps now and every one clears the readability floor on every surface in the theme, including the deepest inset' },
      { type: 'fix', text: 'Pages using the shared shell, which is practice settings, the setup wizard and the whole platform admin area, had the dark page colour written into them directly, so in light mode they stayed dark with light mode text on top' },
      { type: 'fix', text: 'The GP in the logo vanished in light mode, because it read the ink that flips while sitting on a sidebar that does not' },
      { type: 'note', text: 'Verified against real practice data on every dashboard screen in both themes: no text on any screen now falls below the 4.5 to 1 contrast floor in light mode. Auth pages, the public buddy board and the loading screens keep their own dark colours on purpose and were left alone' },
    ]
  },
  {
    version: '4.163.0',
    date: '2026-09-02',
    title: 'Buddy cover on a phone, and the app keeps working when the wifi drops',
    changes: [
      { type: 'feature', text: 'On a phone, Buddy cover shows one day at a time: a row of day chips, then that day at full width, instead of five columns squeezed into a sideways scroll with Wednesday cut in half. The week ahead on the morning briefing wraps to two columns on a narrow screen' },
      { type: 'feature', text: 'If the surgery wifi drops, the app still opens and shows the last copy it saw, with an amber line saying when that copy was saved and that changes will not save until the connection is back. It always asks the live server first, so a new release is never hidden behind an old copy; the saved copy is used only when the live request fails' },
      { type: 'note', text: 'A change made while offline is refused with a clear message rather than quietly lost' },
    ]
  },
  {
    version: '4.162.0',
    date: '2026-09-02',
    title: 'Reporting opens on last week',
    changes: [
      { type: 'feature', text: 'The reporting page now opens on the numbers that matter for the most recent finished week, against the week before: fill rate, urgent slots offered, routine slots offered, how evenly duty was shared, and the busiest day. Each is signed, up or down, coloured by whether that is good news, and each tile opens the report behind it with everything already set. The catalogue of reports sits underneath as before' },
      { type: 'note', text: 'The digest is built from the same facts every report uses, so a tile and the chart behind it cannot disagree. It picks the most recent week that has actually finished, so the future weeks the export covers do not make the fill rate look empty' },
    ]
  },
  {
    version: '4.161.0',
    date: '2026-09-02',
    title: 'The locum review queue is one row per person per week',
    changes: [
      { type: 'improvement', text: 'The review queue used to list every session outside a pattern on its own line, each ending in the same sentence, twenty seven of them on a busy month. It now shows one row per clinician per week: how many sessions were outside their pattern, the week total against their usual, and whether that reads as paid extras or swaps. Decide the whole week with one click, or open the row to decide session by session. Every decision is still recorded and undone individually' },
      { type: 'tweak', text: 'The rule the queue applies is stated once in the header rather than under every row' },
    ]
  },
  {
    version: '4.160.0',
    date: '2026-09-02',
    title: 'Every screen is rendered in the test suite before it ships',
    changes: [
      { type: 'improvement', text: 'The test suite now draws every dashboard section, fourteen of them, with an invented practice of ten clinicians across three sites, and fails the build if any screen throws or comes out without the words it should carry. The bugs that have bitten this app were wiring bugs, a helper that no longer existed, a prop that changed shape, which a test over the maths alone can never see. This catches them in three seconds, with no browser and no database' },
    ]
  },
  {
    version: '4.159.0',
    date: '2026-09-02',
    title: 'Jump anywhere with the keyboard, and a lighter changelog',
    changes: [
      { type: 'feature', text: 'Press Cmd K, or Ctrl K on Windows, and type where you want to be: a section, a clinician for their rota, a date for the Today page such as next tuesday or 14 sep, or week 3 for the weekly capacity view. Arrow keys move, Enter goes, Escape closes' },
      { type: 'feature', text: 'The square brackets step through time. On Today, [ and ] move a day back and forward; on Buddy cover they move a week. Neither fires while you are typing in a box. Press ? anywhere for the list of shortcuts' },
      { type: 'improvement', text: 'When the app has changed since you last opened it, one line at the bottom says what is new. The full changelog is still under the sidebar menu' },
      { type: 'improvement', text: 'The changelog no longer ships every release ever to every browser. The last thirty travel with the app; the other four hundred load only when someone asks to see them. Half a megabyte less on every visit' },
    ]
  },
  {
    version: '4.158.0',
    date: '2026-09-02',
    title: 'No more browser pop-ups',
    changes: [
      { type: 'improvement', text: 'Every remaining browser prompt, alert and confirm box is gone. The weekly routine target, a new room type and a wind-down end date are set in a proper dialog with a labelled field, validation that says what is wrong, and Escape to cancel. Marking swaps as not extras, filling sessions from EMIS history and undoing a wind-down ask in the same dialog the rest of the app uses' },
      { type: 'tweak', text: 'Copying a buddy week that still has days without cover now says so in a toast rather than a browser alert' },
    ]
  },
  {
    version: '4.157.1',
    date: '2026-09-02',
    title: 'Unsubscribe links worked everywhere except when clicked',
    changes: [
      { type: 'fix', text: 'Every unsubscribe link said it was no longer valid, whatever the token. The lookup that finds which scheduled email a token belongs to was handing the database a list where it needed text, which the column rejected outright, and the rejection came back looking exactly like no match found. So a perfectly good link reported itself as expired. Caught by clicking one on the live site rather than by any test, because the fault was in how the query was phrased rather than in any of the logic around it' },
      { type: 'note', text: 'The phrasing now lives in one named, tested place, so it cannot be tidied back into a list by someone who reasonably assumes a list is the natural thing to pass' },
    ]
  },
  {
    version: '4.157.0',
    date: '2026-09-02',
    title: 'Stop sending this to me',
    changes: [
      { type: 'feature', text: 'Every scheduled report email now ends with a Stop sending this to me link. It works without a GPDash login, which matters because the people most likely to use it are the ones who have no account, such as a PCN or ICB contact on a practice report' },
      { type: 'feature', text: 'The link opens a page that names what they are about to stop, who sends it and how often, and changes nothing until a button is pressed. Two choices: stop this particular email, or stop every report email from that practice. Stopping everything is remembered permanently rather than just removing them from todays schedules, so adding the address to a new schedule next month does not quietly start it up again' },
      { type: 'feature', text: 'Whoever created the schedule gets an email saying who opted out, which report they left, whether it was this one email or all of them, and whether the schedule has stopped as a result. It says no action is needed. The point is that the recipient list cannot change without the person who built it knowing' },
      { type: 'feature', text: 'A schedule whose last recipient leaves switches itself off and records why, and the setup screen shows that reason. An active schedule that can never send anything is a lie, and the alternative was one that woke every fifteen minutes to do nothing' },
      { type: 'feature', text: 'People who have opted out stay on the list in the setup screen, struck through, with the date they left. Watching a recipient list silently shrink tells an admin nothing. They cannot be re-added by an admin either, because that would let the practice undo somebody elses unsubscribe' },
      { type: 'feature', text: 'Misclicked in a footer? The confirmation page keeps an Undo on screen afterwards, which puts them back and restarts a schedule that had switched itself off. Without it the only way back is emailing the practice and asking, which most people would not do' },
      { type: 'improvement', text: 'Gmail and Outlook now show their own Unsubscribe button at the top of the message, using the standard mail headers for it. That is better for the reader than hunting for a footer link, and it is what mail providers look for when deciding whether a sender is legitimate' },
      { type: 'improvement', text: 'Report emails now go out as one message per person rather than one message addressed to everybody. That is what makes each unsubscribe link belong to a single recipient, and it also means people on a schedule can no longer see each other addresses in the To line' },
      { type: 'improvement', text: 'A send that reaches some recipients but not others is now reported as failed with the count, rather than as a success. Four out of five delivered is not a healthy Monday' },
      { type: 'note', text: 'The unsubscribe link acts only on a button press, never on being opened. Mail scanners and corporate link checkers follow links in emails on their own, and a link that acted on being fetched would let a scanner silently unsubscribe people who never clicked anything' },
      { type: 'note', text: 'No email address ever appears in an unsubscribe link. The link carries a single opaque token, so nobody personal details end up in server logs, proxies or browser history, and a token can only ever remove the one person it was issued to' },
      { type: 'fix', text: 'A report comparing one person against the group quoted a different benchmark in the sentence above the chart than the one the chart itself drew. The chart marks fair share, which is the pooled figure across everyone, while the sentence used the plain average of the individual percentages. Both were correct arithmetic for different questions, but they sat inches apart with nothing to tell them apart, so a report could say 20.4% overall and 18.1% average in the same breath and look broken. The sentence now uses the same fair share the chart draws' },
      { type: 'note', text: 'The two figures diverge whenever people work different amounts. Three duty sessions out of ten and eleven out of thirty two are each one row, but only one of them is a tenth of the practice workload, so averaging the row percentages counts a part time week the same as a full one. Fair share is the honest benchmark for whether work is evenly spread: if it were shared in proportion to sessions worked, everyone would sit exactly on it' },
      { type: 'note', text: '17 new tests, 303 total' },
    ]
  },
  {
    version: '4.156.0',
    date: '2026-09-02',
    title: 'A calmer look: solid surfaces, colour that means something, and a quieter sidebar',
    changes: [
      { type: 'improvement', text: 'Dark mode is built from solid surfaces now rather than white at a few percent over navy. A card is lighter than the page and an inset is lighter than the card, so depth does the work that faint hairlines were failing to do and panels have a front and a back' },
      { type: 'improvement', text: 'Colour is reserved for meaning. Sidebar icons are one ink, lit only on the row you are on, and the active row is the accent. The big numbers on Today are ink unless they carry a state, and the demand gauge is one colour, the state at the needle, instead of a rainbow. The four capacity states, short, tight, on target and over, are now the only colours that speak' },
      { type: 'improvement', text: 'Quantities are set in DM Sans with tabular figures, so columns still line up and size and weight carry hierarchy again. Space Mono is kept for codes: initials, versions, absence codes and clock times. Small structural labels like AM, PM and the month headers moved out of mono into small caps' },
      { type: 'improvement', text: 'The week ahead on the morning briefing draws urgent slots against expected requests as a bar in the state colour, the same mark the week view uses. The gap is the empty part of the bar. Capacity planning keeps its tiles, whose colours are useful at that scale' },
      { type: 'improvement', text: 'Weeks with no export collapse into one sentence that says how far the export reaches, which weeks are missing and what fixes it, instead of fifteen boxes saying No data. My rota stops writing No data in every future cell, and Buddy cover says nothing allocated yet in words rather than with a clipboard' },
      { type: 'improvement', text: 'Dark mode gets the light theme fingerprint: each panel header carries its own hue at low strength, fading across the band, so the two themes read as one design at two lightnesses. Amber and pink are held lower because those hues also mean warning and danger elsewhere' },
      { type: 'improvement', text: 'The sidebar is narrower and quieter. Section names are small caps without rules either side, and the footer is one row: practice, your role, and a menu that holds theme, text size, My account, the changelog with its version number, and collapse. Those are set once a year, not once a day' },
      { type: 'improvement', text: 'Light mode is now Paper: a warm off white page, cream cards, near black ink and the same four states one step darker. It suits a bright room at eight in the morning. Dark stays for the huddle screen' },
    ]
  },
  {
    version: '4.155.0',
    date: '2026-09-02',
    title: 'Monthly and weekly are places in the sidebar now',
    changes: [
      { type: 'feature', text: 'Capacity planning has Monthly and Weekly beneath it in the sidebar. Which view you want is a place you go to, not a setting on the page, and the sidebar is where the app says where you are' },
      { type: 'tweak', text: 'The 6 weeks and Week detail buttons in the page header are gone, since the sidebar now does that job' },
      { type: 'tweak', text: 'Clicking a week in the monthly grid still jumps straight to that week, and it now moves the sidebar with it so the nav never disagrees with the page. Switching between the two views no longer reloads the page, so it remembers which week you were looking at' },
    ]
  },
  {
    version: '4.154.0',
    date: '2026-09-02',
    title: 'Send reports to people every week without opening GPDash',
    changes: [
      { type: 'feature', text: 'Saved reports can now be emailed on a schedule. Open a saved report, click Email on a schedule, and pick how often, at what time and who gets it. Daily, weekly, every two weeks, a date each month, or a weekday each month such as the second Wednesday. The schedule follows the saved report rather than freezing a copy, so when you improve the report the people it goes to get the better version without anyone re-doing the setup' },
      { type: 'feature', text: 'One email can carry several reports. Add as many saved reports as you like to a single schedule and drag them into the order you want, and they arrive as one digest with a contents list at the top and a titled section with its own chart for each. So a practice gets one Monday email rather than four landing at once. Every schedule for the practice is listed when you open the dialog, and any that does not yet include the report you are looking at says so, which makes adding this report to the Monday email you already have a single click' },
      { type: 'feature', text: 'The setup screen shows the real email next to the controls, not a mockup. It is rendered by the same code the server sends, from the same figures the charts on screen were drawn from, and it redraws as you change the settings, including as you add reports or reorder them. There is a Desktop and Phone width so you can see what lands on a phone at eight in the morning' },
      { type: 'feature', text: 'The chart leads the email. It is drawn as coloured table cells rather than a picture, because Gmail strips vector graphics and both Gmail and Outlook block remote images until the reader asks for them, which would leave the main thing invisible when the email is first opened. Bars, stacked bars and the colour scale all match what the report shows on screen, including reports where a high number is the bad one and the scale is inverted' },
      { type: 'feature', text: 'The full figures ride along as CSV attachments, one per report, named after it. The chart trims to a chosen number of rows and says so when it does. The CSVs are produced by the same code as the CSV button in the report builder, so the file you download and the file that arrives cannot disagree' },
      { type: 'feature', text: 'Recipients can be picked from your practice in one click, or typed in for anyone else. Anyone who is not a member of your practice is marked amber with a plain warning that they will receive practice appointment data including named clinicians, and that every send is recorded. That covers emailing a PCN or ICB contact without pretending it carries no risk' },
      { type: 'feature', text: 'Send test to me runs the whole real path, bundle and all, and delivers only to you. It does not use up the next scheduled run and does not touch the delivery history. If the test arrives and looks right, the Monday send will too' },
      { type: 'feature', text: 'Every schedule reports whether it actually sent. Each one shows Sent, Skipped or Failed against its last run with the reason, the same way pending invites started reporting delivery in v4.139.0. A send that quietly failed must never look like one that arrived' },
      { type: 'improvement', text: 'Reports with no data, or a practice whose appointment CSV has not been uploaded for a while, are handled honestly. A report that matches nothing explains why in its own section rather than blanking it or quietly dropping it from the email, the reports either side of it still render, and data more than three days old carries a note saying how old it is, so a stalled upload gets noticed rather than quietly producing confident wrong numbers' },
      { type: 'note', text: 'Deleting a saved report removes it from every scheduled email that carried it, rather than leaving a schedule pointing at something that is no longer there. A schedule whose reports have all been deleted is skipped with that recorded as the reason' },
      { type: 'note', text: 'The timing runs on UK wall clock all year. Eight in the morning stays eight in the morning through the March and October clock changes, which is two different times in UTC, and the awkward hours that either do not exist or happen twice on those two Sundays are both covered by tests' },
      { type: 'note', text: 'The schedule clock runs inside the database rather than on Vercel, because the Vercel plan only allows two scheduled jobs a day and one is already taken by the nightly data cleanup, which cannot express a Monday morning. The wake-up checks whether anything is due before doing anything else, so almost every one of them costs nothing' },
      { type: 'note', text: 'The report chart colours, the CSV rows and the what stands out sentence now come from one place shared by the screen and the email, replacing three copies that had been kept in step by hand. 41 new tests, 287 total' },
    ]
  },
  {
    version: '4.153.1',
    date: '2026-09-01',
    title: 'The staff filter remembers where you left it',
    changes: [
      { type: 'fix', text: 'The staff filter on the capacity week view forgot your choice the moment you left the page, so it reset to the configured groups every visit. It now saves, and each screen keeps its own choice: the roles you want on the week view are not the roles you want on staff changes' },
      { type: 'tweak', text: 'Both filters now share one piece of code for remembering, so they cannot drift apart again. A saved role that has since been renamed or retired is dropped rather than filtering everyone out, because a stale preference should never look like nobody works here' },
    ]
  },
  {
    version: '4.153.0',
    date: '2026-09-01',
    title: 'Light mode you can actually read, and names on one line',
    changes: [
      { type: 'fix', text: 'Three colour tokens had never been given light values, so they kept their dark ones on a near white page. The worst was the one small print uses everywhere: 209 places across 45 files were drawing captions at 2.2 to 1 against the background, which is roughly half the readable minimum. Links on the signed out pages were worse still at 1.7 to 1. Both now clear the accessibility floor, which lifts every page in light mode, not just the ones listed below' },
      { type: 'fix', text: 'The capacity planning week view was close to unusable in light mode. Names, site labels, session headers and the duty badge were all drawn in pale colours meant for a dark page, so they were white on white. Everything in it now reads from the theme and flips properly' },
      { type: 'fix', text: 'Staff changes had the same problem in a milder form: the initials column was pure white and therefore invisible, and the chart drew its joins, leavers, absences and session changes in pale tints that washed out. The event colours are now one shared vocabulary that darkens for light mode and is unchanged in dark' },
      { type: 'tweak', text: 'Names in the week view fit on one line again. Ten session columns leave about 110 pixels, and no readable font size fits a long double barrelled name in that, so the long ones now give up their forename and show as B Okonkwo rather than wrapping. Short names are untouched and the detail strip always shows the name in full' },
      { type: 'tweak', text: 'The week grid gave up a little padding and a narrower label column so every column gained about eight pixels of name' },
    ]
  },
  {
    version: '4.152.0',
    date: '2026-09-01',
    title: 'The grid shows the change, and the week fits the page',
    changes: [
      { type: 'fix', text: 'A sessions change in the staff changes grid shows the change again, not the new total. A GP going up by two now reads +2 rather than 6, which was being read as the whole of that persons week. A join still names the level it starts at, because starting on six is a fact about the person rather than a move' },
      { type: 'tweak', text: 'The week view no longer scrolls sideways. The clinician detail has moved from a column on the right to a strip just above the grid, which hands the ten session columns back the 250px they were losing, so Friday PM is on screen at any width' },
      { type: 'tweak', text: 'The detail strip reads across rather than down: day, session and site, then the person, then their slot types as counted chips, then what is bookable. Same information, none of the height' },
    ]
  },
  {
    version: '4.151.0',
    date: '2026-09-01',
    title: 'Week view: a detail panel that is always there, and names you can read',
    changes: [
      { type: 'feature', text: 'The clinician detail now has its own column to the right of the week, always present. Point at any name and it fills with the actual slot types that person is running that session, named and counted, coloured by whether each type is on your urgent list, your routine list, or neither. It keeps the last person you pointed at rather than emptying the moment the pointer drifts, which is what made the floating version feel unreliable' },
      { type: 'fix', text: 'The duty doctor is back at the top of the session. Sorting by who is offering had pushed them down among everyone else, and duty is the first thing anyone looks for' },
      { type: 'tweak', text: 'Names are bigger and wrap rather than being cut off, so Alice Blackwell keeps her surname. The taller rows had the space for it' },
      { type: 'tweak', text: 'Each site is marked by a full height strip of its own colour down the left rather than a small dot, which was doing almost nothing to tie a row to its site' },
      { type: 'fix', text: 'Removed a line that claimed the staff filter was counting beyond the roles the minimums were set for. It was guessing: the stored setting is a group, not a list of roles, so it could not know' },
    ]
  },
];
