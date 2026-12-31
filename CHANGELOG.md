# Changelog

All notable changes to the **Enhancer for Physics Wallah** extension project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.2.0.0] - 2027-01-01

### Added

- **Firefox for Android Support (Phones & Tablets)**: Added Android support to the same Firefox Add-ons package (Firefox 140+ on desktop, Firefox 142+ on Android), including reliable Android detection even when Firefox's **Desktop site** mode is turned on.
- **Hide Player Controls ([#86](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/86))**: Added switches under **Focus → Distraction Cleaners** to hide Play/Pause, Rewind 10s, Fast Forward 10s, and Volume.
- **Recommended Tags**: Added **Recommended** tags with short hover tips on **Hide 'Ask AI'**, **Hide Settings Icon**, and **Hide Study Notes** under **Focus → Distraction Cleaners**.
- **Remove Dark Overlay ([#58](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/58))**: Added a switch under **Player → Extra Controls** (off by default) to lighten or clear the dark top and bottom edges on videos (`0%`–`100%`, starts at `30%`).
- **PW Dark Mode ([#78](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/78))**: Added a beta switch under **Player → PW Tools** (off by default). It skips Pi and notes pages, keeps images, videos, the player, and our controls normal, and makes sidebar icons and text white. Based on [FireHead90544/PWUtils](https://github.com/FireHead90544/PWUtils).
- **Open DPP in New Tab ([#71](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/71))**: Added an **Open DPP in New Tab** switch under **Player → PW Tools** to open DPPs in a new tab.
- **In-Player Volume Booster**: Extended PW's volume bar to `500%` when boost is on (yellow dot past `100%`, synced with the popup).
- **Subject & Chapter Name Icons**: Shows the picked icon inside the left side of the **Subject Name** and **Chapter Title** boxes while you pick icons and colors.

### Changed

- **Android Layout & Touch Controls**: Made the popup fill Android phone and tablet screens (while keeping the fixed `375×500` box on computers), enlarged touch targets across the popup, Study Planner, and video sliders, kept the Study Planner sidebar as a slide-out menu on sideways phones, made tapping the speed badge and speaker button open/close their sliders (and close when tapping outside) without popping up the phone keyboard, and broadened the Android backup picker so `.json` files stay visible.
- **Desktop-Only Features on Android**: Dimmed and locked off **Auto-Hide Controls & Cursor**, **Keyboard Shortcuts** (including Quick Exit), **Hold Space/Key to Speed Up**, **Scroll to Adjust Speed & Volume**, **Timeline Slide Viewer**, and **Scrollbar Styling** on Android devices without changing your saved computer settings. **Instant Hide Button**, **Native Browser PDF Viewer**, **Auto-Pause**, and PW's own press-and-hold 2x gesture stay enabled on Android.
- **New Default-ON Features**: Turned on **Constant Video Quality (720p)**, **Hold Space to Speed Up**, **Scroll to Adjust Volume**, **Native Browser PDF Viewer**, **Open DPP in New Tab**, and **Instant Hide Button** by default for new installs. Existing users keep their current settings on update. (**PW Dark Mode** stays off while in Beta.)
- **Time Display ([#75](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/75))**: Merged **Lecture Finish Time** and **Hide Time Display** into one **Time Display** menu and on/off switch under **Player → Smart Lecture Tools** (six presets, starts on `Default + Simple`, or switch off to leave PW's time row alone). Finish time moved to the bottom-left at the same size as the rest of the time row. Click it to cycle through the five visible presets, and narrow windows shrink the text so nothing gets cut off. On live classes, `Simple` and `Detailed` keep PW's time, falling behind shows `| -Xm behind` next to **Go Live**, `None` hides the red dot and **Go Live** too, and hovering lights up the time as one strip. Old settings and backups convert automatically.
- **PW Tools Card**: Put **Native Browser PDF Viewer**, **Open DPP in New Tab**, and **PW Dark Mode** in a new **PW Tools** card under **Player**.
- **Speed Controls Card**: Renamed **Speed Widget** to **Speed Controls** and moved **Speed Keyboard Shortcuts** and **Hold Space to Speed Up** into it. **Always Expand Speed Bar** and **Scroll to Adjust Speed** now use the softer sub-setting shade.
- **Smart Lecture Tools & Extra Controls**: Moved **Scroll to Adjust Volume** to **Smart Lecture Tools**. Moved **Auto-pause on Tab Switch**, **Auto-Skip Promo Ads**, **Block Recorded Poll Popups**, and **Thin Progress Bar** to **Extra Controls**, and placed **Extra Controls** at the bottom.
- **Volume Booster Slider**: Replaced the `-` and `+` buttons with a `100%`–`500%` slider, clickable markers, and a `100%` reset button.
- **Stricter Build Checks**: Builds now run the code checker first, including `src/background.js`. Checks that used to warn now fail the build, zero-delay timers are blocked, and normal warning, info, and error logs are allowed.
- **GitHub Checks**: Added a GitHub workflow that runs the full build and safety tests on pushes to `main` and pull requests.
- **Fewer Wait Timers**: Cut timers in `src/` from 65 to 53. Removed the three zero-delay timers in speed controls, quality setup, and hold-to-speed-up, and replaced stacked poll and timeline retries with single timers that cancel old runs.
- **Cleaner Types & Notes**: Tightened settings and build-config types, removed all 9 rule-skip comments in `src/`, replaced the filename character check with a plain loop, and cleaned up stale comments.
- **Live Task Description Editor**: Removed the **Preview** button from **Add Task** and **Edit Task**. Notes now format bold, italic, headings, lists, and checkboxes live as you type.
- **Flatter UI Polish**: Removed the boxes and icons from the four **Settings** card headers, the pill behind the label count and icon name (and matched the icon name color to its label), the resting circles on the **Reset** and **Gear** buttons, and the purple glow on the **Got it** and **Review** buttons.

### Fixed

- **Firefox & Android Compatibility Fixes**: Fixed the bundled Inter font path in Firefox builds, stopped **Open DPP in New Tab** from failing on Firefox for Android when `openerTabId` is unsupported (with a safe retry), stopped desktop-only scrollbar-hiding rules from applying on Android, and fixed the Study Planner storage meter fallback so it reports actual saved size instead of `0 B` when `getBytesInUse` is unavailable.
- **Safety Tests**: Updated the page-watcher order check to read actual code instead of comments, fixed the test counter labels, and added tests for poll dismissal, timeline sync cancellation, per-file timer limits, rule-skip bans, `vite.config.ts` types, and rule file paths.
- **Checklist Expand Bug**: Clicking the text on a checklist line now expands or collapses the note instead of checking it off. Clicking the square still checks it off.

## [1.1.3.0] - 2026-12-23

### Added

- **Today Tab**: Added a **Today** tab at the top of the sidebar with today's date inside its icon. It opens by default and shows overdue tasks, tasks due today (including Inbox tasks), and tasks you finished today, while **Tasks** stays as it was.
- **Overdue Reschedule**: Added a **Reschedule** button on the right side of every **Overdue** section in List and Board views. It opens the calendar pop-up with **Clear** hidden so you can move all overdue tasks in that section at once.
- **Tomorrow Calendar Shortcut**: Added a **Tomorrow** button next to **Today** at the bottom of the calendar pop-up.
- **Collapsible List Sections**: Added a left arrow on every **List** view date and label header so you can fold sections out of the way. Closed sections stay remembered per view after you refresh.
- **Task Description Tools**: Added a toolbar above **Description** for bullets, numbered lists, checklists, bold, italic, headings, and a **Preview** toggle. Pressing `Enter` keeps a list going (or exits on an empty line), and checkboxes work right on the task card with a `done/total` count.

### Changed

- **Settings Card Order**: Rearranged features inside their respective cards (**Smart Lecture Tools** and **Distraction Cleaners**).
- **Neutral Calendar Colors**: Removed the blue/purple accent from the calendar pop-up (selected day, today's outline, month/year picks, and **Today**/**Tomorrow** buttons) so it uses neutral gray, black, and white instead.
- **Chapter-Only Task Pills**: Task card pills now show only the chapter name (keeping the subject color) so long chapter names fit better.
- **Enhancer Sidebar Tab**: Moved **Player**, **Focus**, **Media**, and the **Enhancer for PW** switch into a new **Enhancer** tab at the top of the sidebar, using a chevron icon that matches your theme color.
- **Simpler Settings**: Removed the tabs from **Settings** so it opens as one clean page again.
- **Player Tab**: Renamed **Playback** to **Player** with a play icon, and moved **Smart Lecture Tools** and **Auto-pause on Tab Switch** into it.
- **Extra Controls & Video Speed**: Merged **Volume Scroll** into **Extra Controls**, and made **Video Speed** match the white text on other cards.
- **Silence Threshold Slider**: Switched **Silence Threshold** to the plain gray slider with a purple dot and placed **Strict** and **Aggressive** below it.
- **Cleaner Popups, Corners & Icons**: Lightened dark-mode popups and dropdowns so they stand out over cards, matched nested rounded corners and icon weights, added soft fade-and-blur icon swaps when buttons change state, faded overflowing board and chip edges, and respected the Reduce Motion setting.
- **Better Screen-Size Fit**: Updated the dashboard for phones, split-screen windows, and big monitors. The sidebar shrinks to icons on medium windows and opens as a slide-out menu on narrow ones without changing your desktop setting. Small screens keep the top bar on one row with icon-only **Feedback** and **Display** buttons, tighten **Board** columns and cards, and keep **Settings**, **Enhancer**, menus, and popups from getting cut off.

### Fixed

- **Description Scrollbar**: Matched the scrollbar inside the **Description** editor, preview, and expanded card notes to the dashboard's thin dark scrollbar, and respected **Hide Dashboard Scrollbars**.
- **Dashboard Scrollbar Jump**: Reserved scrollbar space in the dashboard so content no longer shifts sideways when scrollbars appear or disappear (and still hides cleanly when **Hide Dashboard Scrollbars** is on).
- **Video-Only Shortcuts & Hiding**: Kept shortcuts, Hold Spacebar, and hiding rules only on video pages so they do not affect Home, Batches, Tests, or Notes (Promo Ad Skipper and Native PDF Viewer still work everywhere on PW).
- **Cleanup on Leaving Videos**: Cleared hiding rules and player tools right away when you leave a lecture or close a test video solution.
- **Hide Chat & Doubts Watcher**: Fixed a bug where hiding Live Chat or Doubts stopped the extension from noticing page changes.
- **Safer Audio & Skip Silence**: Tried audio features on protected lectures first and showed a one-time warning only if the browser rejects them. Waited for videos to load and sound to unlock, registered the sound meter once per tab, kept audio playing if setup fails midway, and stopped retrying failed videos over and over.
- **Hands-Off Video Quality**: Left the player's quality settings alone when **Constant Video Quality** is off, stopped losing your picked quality on toggle, and stopped the page helper from loading twice.
- **Safer Controls & Promo Check**: Guarded speed, play, mute, and fullscreen calls, canceled old Skip Silence switch timers, and tightened the promo check so regular lectures cannot be treated as ads.
- **Native PDF Download Check**: Kept the PDF download check limited to notes pages when **Native PDF Viewer** is on, so Chrome stops blaming the extension for video-page errors.
- **Light-Mode Readability & Sizing**: Made the GitHub logo, board scrollbar track, "Copied!" text, review stars, and subtle labels clearer in light mode, replaced the star emoji on the review button with a matching icon, and kept the Dashboard and Slide Viewer from clipping on mobile browsers.

## [1.1.2.0] - 2026-12-15

### Added

- **Dashboard Settings Tabs**: Added **Playback**, **Focus**, and **Media** tabs plus the **Enhancer for PW** on/off switch inside Dashboard Settings, synced live with the popup.
- **Video Speed Switch**: Added a toggle on the **Speed Widget** card to turn custom speed and the player speed bar on or off in one click (turning it off resets to `1.0x` and keeps PW's own speed button visible, while speed shortcuts, Hold Space, and Skip Silence still work on their own).
- **Snap Point Dots**: Added dots on the popup speed line for each snap point (`1x`, `1.5x`, `2x`, `2.5x`) that light up when active.
- **Custom Hold-to-Speed-Up Key ([#81](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/81))**: The hold-to-speed-up key can now be remapped under Speed → Extra Controls (defaults to Spacebar, so tapping Spacebar still plays/pauses; a custom key boosts while held and does nothing on a tap) (contributed by [@flaviomartil](https://github.com/flaviomartil) in [#83](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/pull/83)).
- **Quick Task Label Picker**: Click any task label (or the tag icon on hover) to change or remove it right from the card.
- **Selective Backup Export & Import**: Choose what to export (**Pop-up Settings**, **Chapters & Subjects**, **All Tasks**, **Study Labels**), and auto-detect them on import with **Merge** (skip duplicates) or **Replace** options.
- **Task Three-Dot Menu**: Click the three dots on any task card to **Edit**, **Duplicate** (creates a fresh copy), or **Delete** (with a quick confirmation).

### Changed

- **Backup Labels**: Renamed "Popup Settings" to "Extension Settings" in Dashboard Settings.
- **Shortened Reset Modal**: Shortened the **Reset to Defaults?** title and description text.
- **Speed Widget Card & Slider**: Added the **Speed Widget** heading, locked the speed number next to `Video Speed` so icons stay still, made the slider line plain gray with a solid blue dot, and smoothed out dragging.
- **Dashboard Sidebar**: Narrowed the sidebar by 10%, balanced tab spacing, and made the three-dot menu buttons bigger.
- **Main Extension Switch**: Switched the main **Enhancer for PW** toggle to black and white to match light and dark mode.
- **Delete & Reset Buttons**: Made all delete and reset popup buttons use the same red text and icon style.
- **Consistent Card Spacing**: Made the spacing between cards the same across Dashboard Settings, Tasks, Board columns, and the Popup.
- **Plain Task Labels**: Removed the box around task card labels so they show as colored text with a tag icon.
- **Task Card Colors, Dates & Notes**: Matched chapter pills to each subject's bold color, hid the current year from task dates, and let you click long notes to expand or collapse them.
- **Lower Idle CPU Use**: Paused background audio, page watchers, auto-hide, poll blocker, and quality checks when turned off.

### Fixed

- **Clipped Tab Headings**: Fixed the top edge of section titles getting cut off slightly across all popup tabs.
- **Centered Label & Pill Text**: Centered text evenly inside task pills, labels, dates, and Settings label chips.
- **Board Scrolling & Long Chapter Pills**: Fixed board columns getting cut off on the left and right edges while scrolling, and kept long chapter pills on one clean line with `...`.
- **Finish Time, Native Speed & Hold Key**: Fixed Finish Time speed when Video Speed is off, stopped PW's speed menu from snapping back during Skip Silence, and stopped Hold-to-Speed from getting stuck.
- **Date/Color Picker Escape & Backup Errors**: Stopped Escape inside date or color pickers from closing the whole popup, and added clear backup error messages.
- **Popup Divider Lines**: Restored missing divider lines in the Speed and Focus tabs.
- **Volume Scroll with Mouse**: Fixed Mouse Sensy being ignored and mouse wheel scrolling working backwards.
- **Dashboard Grouping Menu**: Fixed picking Date or Label under Display closing the popup before saving your choice.

### Removed

- **Strict Study Session Notice**: Removed the retired **Focus Lock** box from the Focus tab.
- **Show Speed Widget Toggle**: Removed the separate **Show Speed Widget** option and merged it into the main **Video Speed** switch.
- **Overdue Tag & Show More Button**: Removed the red **Overdue** tag from missed task cards (keeping the red date) and removed the **Show more** button from task notes.

## [1.1.1.2] - 2026-12-08

### Added

- **Extension Master On/Off Switch**: Added a quick master toggle next to the **Enhancer for PW** title in the popup header so you can pause or resume the entire extension in one click (dimming the popup tabs when paused while still letting you adjust settings).

### Changed

- **Code & Style Cleanup**: Fixed duplicate video event listeners building up across lecture switches and removed unused internal code and dead styles across the popup, dashboard, and content scripts.

### Fixed

- **Master Switch Teardown**: Turning the extension off now properly stops Skip Silence, Auto-Pause on tab switch, playback speed locking (restoring `1.0x`), the Finish Time badge, the Volume bubble, and an open Slide Viewer.
- **Skip Silence Timing, Delay Sync & Time Saved**: Fixed the 60ms audio delay not updating when toggling Skip Silence mid-video (even after Volume Booster started), corrected Low-CPU detection timing, and fixed the "Time Saved" counter undercounting saved minutes.
- **Thin Video Progress Bar Visibility ([#57](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/57))**: Stopped the Thin Progress Bar from disappearing when **Hide Timeline** is turned on, and fixed it staying visible while Physics Wallah's footer controls are on screen.
- **Slide Viewer Shortcut & `Shift` Conflicts**: Fixed `Shift + T` failing when Focus Shortcuts are disabled, when **Hide Notes Timeline** is enabled, or when assigned to a number key (`0–9`); allowed clearing the Slide Viewer shortcut to stay blank; and prevented `Shift + <key>` presses from triggering non-Shift speed or focus shortcuts.

## [1.1.1.1] - 2026-12-04

### Added

- **Thin Video Progress Bar ([#57](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/57))**: Added a slim bottom progress bar under Focus → Smart Lecture Tools that appears when player controls hide (or stays always visible), with customizable thickness and played color.
- **Volume Booster**: Added a Volume Booster toggle with a 100–500 boost level and clean Ear Protection compatibility (contributed by [@MAYANK-MAHAUR](https://github.com/MAYANK-MAHAUR) in [#63](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/pull/63)).

### Changed

- **Dashboard Sidebar & Task Cards**: Moved the sidebar collapse arrow next to the page title, made sidebar tabs and text smaller, and gave task cards a normal pointer so you can highlight text easily.
- **Simpler Dashboard Backup & Reset**: Simplified the Import and Reset settings windows in the Dashboard by removing extra warning boxes and success screens, replacing them with a quick bottom confirmation message.
- **Popup Section Alignment & Spacing**: Unified section heading alignment and card spacing across all popup tabs for a cleaner, more consistent layout.

### Fixed

- **Centered Popup Number Boxes**: Centered numbers and units evenly between the − and + buttons across all settings.

### Removed

- **Focus Lock (Strict Study Session)**: Removed the Focus Lock fullscreen guard and popup toggle, and replaced the row control with a `Removed` notice showing an explanation on hover.
- **Quality Widget Notice**: Removed the retired `Quality Widget` (`Removed`) notice row from the Media tab under Video Quality.

## [1.1.1.0] - 2026-11-29

### Added

- **Native Browser PDF Viewer**: Added an opt-in toggle under Focus → Smart Lecture Tools to open Class Notes and DPP PDFs directly in your browser's built-in PDF viewer for faster, lag-free reading (contributed by [@MAYANK-MAHAUR](https://github.com/MAYANK-MAHAUR) in [#64](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/pull/64)).

### Changed

- **Right-to-Left Speed Bar & Dot Alignment**: Anchored the speed badge (`1.0x`) in place on the right so hovering opens the horizontal speed bar smoothly to the left, trimmed the track line cleanly to the starting and ending dots (`1x`–`2.5x`), and improved the magnetic snap feel while dragging.

### Fixed

- **Constant Video Quality on Firefox**: Fixed cross-world event security blocking and late helper loading so Constant Video Quality (along with background poll blocking and PDF viewer sync) works reliably on Firefox 128+ while keeping Chrome and Edge behavior unchanged.
- **Lecture Finish Time Cutoff**: Reclaimed unused spacer width in the player footer bar so the finish time (`Ends at ...`) no longer gets clipped when native player icons (Ask AI, Comments, Doubts, etc.) are visible, and prevented mid-word text clipping on narrow windows.
- **Speed Slider Drag & Scroll Accuracy (Firefox & Chrome) ([#66](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/66))**: Fixed speed slider dragging failing in Firefox, stopped background storage echoes and intermediate rate events from making scroll speed adjustments bounce backwards, and prevented hover collapse while dragging.
- **Popup Snap Points Backspace Editing**: Fixed the `Pt 1`–`Pt 4` speed snap-point inputs in the Playback tab so Backspace clears digits cleanly without jumping or re-sorting mid-typing, saving and sorting once you press `Enter` or click outside.
- **Timeline Slide Fullscreen Button**: Made the full button light up on hover and clickable edge-to-edge.

### Removed

- **Player Quality Widget**: Completely removed the on-screen video quality widget from the video player and replaced the popup's "Hide Quality Widget" toggle with a "Removed" notice showing the explanation on hover (video quality continues to be applied automatically in the background).

## [1.1.0.14] - 2026-11-27

### Changed

- **Smaller Extension Package**: Removed duplicate Inter font bundling (saving ~344 KB per browser build) and simplified all 272 Study Planner icons (saving ~107 KB in source without removing any icons).
- **Shared Settings & Code Cleanup**: Unified popup styles, settings defaults, and sync logic across the extension, updated `CONTRIBUTING.md`, and cleaned up retired unused internal code.

### Fixed

- **Dashboard & Popup Error Notices**: Suppressed harmless browser layout-resize warnings so they no longer trigger Chrome extension error alerts.
- **Popup Setting Dividers**: Restored missing separator lines on nested expandable controls (such as between `Show Volume Bubble` and `Disappear Delay` in Volume Scroll).

## [1.1.0.13] - 2026-11-24

### Added

- **Focus Toggles**: Re-added 'Hide Timeline Line' and 'Hide Time Display'.
- **Speed Scroll ([#54](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/54))**: Re-added 'Scroll to Adjust Speed' as a sub-option in the Video Speed card.

### Removed

- **Focus Menu**: Removed retired placeholders (Attempt DPP, Next Lecture, Next Chapter).

## [1.1.0.12] - 2026-11-23

### Changed

- **Borderless Cards & Contrast**: Removed border lines and slightly brightened dark cards to a sleek charcoal gray so shapes stand out cleanly against pure black.
- **Unified Rounded Corners**: Aligned corners across cards (12px), buttons and inputs (8px), and tags and badges (6px).
- **Smooth Button Feedback**: Replaced button shrinking on click with smooth background color highlights and even spacing rhythm.
- **Calendar Shadow**: Removed drop shadows from the date picker popup and selected dates for a clean, flat look.
- **Empty Subject View**: Replaced the large card with simple centered text when a subject has no chapters.
- **Action Buttons**: Removed movement animations when hovering over create and add buttons.
- **Study Labels**: Removed outlines from label tags on task cards and in settings, and centered label text.

### Fixed

- **Player Auto-Hide Override ([#56](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/56))**: Fixed an issue where turning off 'Auto-Hide Controls & Cursor' permanently froze the video player timeline, footer controls, and header buttons on screen.
- **Popup Card Alignment on Scrollbar**: Fixed cards shifting left when expanding collapsible settings (like Volume Scroll in Playback) by locking the card width to match the top tabs with a dedicated scrollbar lane, keeping cards centered with even 14px margins.

### Removed

- **Outdated Focus Cleaners**: Removed unused toggles for Attempt DPP, Next Lecture, Next Chapter, Timeline Line, and Time Display, and replaced them with 'Removed! Why?' explanation tags.

## [1.1.0.11] - 2026-11-19

### Fixed

- **Rounded Card Corners & Bottom Dividers in Popup**: Fixed sharp rectangular bottom corners and stray horizontal separator lines on collapsible setting cards (such as Constant Video Quality and Skip Silence in the Media tab, and Auto-Hide in the Focus tab) when turned off, restoring smooth rounded bubble shapes across the popup.
- **Timeline Slide Fullscreen Toggle**: The shortcut to view the current slide (`Shift + T`) now acts as a two-way toggle—opening the active slide in fullscreen, and pressing it again (or clicking the top-right `✕` cross icon / hitting `Escape`) cleanly closes the slide and automatically shuts the background timeline sidebar to restore full-width video.
- **Slide Loading on Large Lectures**: Replaced the fixed 120ms timeout with a smart polling retry (up to 2.5s) and a "Loading slide..." indicator, ensuring lectures with dozens or hundreds of slides open reliably without getting stuck with an orphaned timeline sidebar.

## [1.1.0.10] - 2026-11-18

### Fixed

- **Infinite Buffering on Lecture Load**: Fixed a critical issue where opening a lecture video would get stuck on a black loading screen. The background DOM watcher was firing repeatedly on native video player animations and re-triggering itself in an infinite loop; silenced attribute watching across the document and prioritized self-injected element guards so lectures load instantly.

### Added

- **Automated Player Safety Tests**: Added an automated pre-build test suite (`npm test`) that scans source code for unsafe DOM watcher patterns and simulates lecture video loading in JSDOM to automatically catch and block any future runaway loops before packaging.

## [1.1.0.9] - 2026-11-17

### Added

- **Import / Export Popup Settings**: Added configuration backup and restore controls in Dashboard settings to export or import popup settings via 1-click clipboard copy or `.json` files, complete with format validation, error safeguards, and factory reset with two-step confirmation ([#51](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/51)).
- **Scrollbar Visibility Controls**: Added options in dashboard settings to show or hide slim vertical scrollbars in task columns and the popup.
- **Timeline Slide Viewer (Fullscreen)**: Upgraded timeline slides into a fullscreen study canvas with smooth zoom & pan whiteboard controls, direct slide-to-video sync, and 1-click high-res PNG downloads ([#15](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/15)).
- **On-Screen Shortcut Alerts**: Added YouTube-style top-center frosted-glass popups when pressing keyboard shortcuts (speed adjustments, fullscreen, quick exit, and player drawer toggles) with an on/off toggle in the popup Focus tab ([#28](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/28)).

### Changed

- **Settings View Redesign**: Reorganized settings into a balanced 2-column layout with compact scrollbar toggles, full-width dynamic sizing, flat cards, and clean click-to-edit study labels with safe 2-step deletion.

### Fixed

- **Dropdown Menu Clipping in Task Dialog**: Upgraded dropdown menus to float freely outside modal window boundaries, preventing options (like Study Labels, Subjects, and Chapters) from getting clipped by the dialog bottom edge regardless of window size.

## [1.1.0.8] - 2026-11-12

### Changed

- **Unified Control Tray**: Grouped Finish Time, Skip Silence, Quality, and Speed controls into a single tidy tray inside the player's bottom-right bar with automatic compact sizing on narrow screens, while keeping the Instant Hide arrow on the far left right before Play/Pause.
- **Scoped Instant Hide**: Instant Hide now hides only the video player controls and mouse cursor inside the player box without blacking out the rest of the webpage, sidebars, notes, or YouTube embeds.
- **Auto-Hide Single Authority**: Kept controls visible whenever hovering the bottom bar, tray, or sliders or dragging a progress/speed slider, and prevented PW's built-in 5-second fade from overriding longer delays or Auto-Hide OFF settings.
- **Shortcut & Hold-for-2x Sync**: Gave extension keyboard shortcuts priority over PW's player keys and matched PW's exact 0.4-second hold-for-2x timing so Skip Silence restores playback speed smoothly.
- **Instant Distraction Hiding**: Added early style-based hiding for Chat, Doubt, and Ask AI so buttons and panels stay hidden cleanly on page load without flickering.
- **Unified Player Banner Component**: Combined Volume Scroll, Focus Lock, and Skip Silence player alerts into one shared frosted-glass top banner (`PlayerBanner`) and documented it in `DESIGN.md` so future in-player popups stay consistent and never overlap.

### Fixed

- **Store Drawer Collision**: Stopped Poll Blocker from mistakenly hiding PW's Store/Modules drawer that shares the same close-icon ID, and reduced unnecessary poll checks during playback.
- **Click-to-Pause & Wake Behavior**: Left-clicking the video player while controls are hidden (in either Auto-Hide or Instant Hide) now wakes controls up immediately whether pausing or playing and restarts the Auto-Hide countdown, while keeping right/middle-clicks, wheel volume scrolling, open drawers/Focus Lock overlays, and `Space`/`K`/Arrow/Speed keyboard shortcuts quiet.
- **Focus Lock Banner & Double-Popup Fix**: Fixed two overlapping banners appearing when enabling Focus Lock from the popup, replaced the old toast with the shared frosted-glass `"Focus Lock ON — click for fullscreen"` pill (with a close `×` button that turns Focus Lock off and no hover outline or lock icon), and restored sticky prompts cleanly after volume scroll adjustments.
- **Background Helper & Memory Leaks**: Prevented `engine-bridge.js` from running twice, fixed a Quality menu document click-listener leak, and scoped Live-class button checks inside the player bar instead of scanning the full page.

## [1.1.0.7] - 2026-11-08

### Added

- **Dashboard Theme Toggle**: Added a one-click dark/light theme switcher in the dashboard header.
- **Offline Inter Font**: Bundled the Inter font locally for fast, completely offline text and badges.
- **Unified Dialogs & Icon Picker**: Standardized popup windows and study icon selectors with smooth pop-in animations and subject color matching.
- **Safety Delete Countdown**: Added a 2-step countdown button across tasks, subjects, and chapters to prevent accidental deletions.
- **Unified Smooth Collapsible Drawer**: Created a shared drawer component so every expandable sub-option across Speed, Media, and Focus tabs glides open and closed with a silky-smooth height animation.

### Changed

- **Neutral Dark Charcoal Theme**: Removed cool navy/purple tinting from cards, sub-boxes, and tab bars in dark mode, upgrading them to sleek neutral dark charcoal with subtle dividers while reserving purple strictly for active toggle switches, speed slider bars, and shortcut letters.
- **Purple-Free Tab Bar**: Active tabs now shine in crisp, bright white on a neutral pill in dark mode (and dark charcoal on white in light mode), removing purple glow from the top tab bar.
- **Squircle Header Buttons**: Changed the Dashboard and Theme toggle buttons in the popup header from circles to rounded squares, matching the dashboard's squircle design.
- **Seamless Snap Points Sub-Option**: Redesigned the "Edit Snap Points" feature so it expands edge-to-edge as a clean sub-option drawer directly under the speed slider without creating a floating "card inside a card".
- **Focus Shortcut Redesign**: Redesigned all shortcut boxes to match the Speed tab's dark purple look with smooth click expansion and conflict warnings, and added a master 'Enable Keyboard Shortcuts' switch with shortcuts turned off by default.
- **Media Tab Layout**: Grouped video quality and skip silence settings into clean master toggle cards.
- **Min. Silence Controls**: Added a dedicated +/- stepper box for adjusting silence duration in seconds.
- **Simpler Dropdown Menus**: Removed blur, bounce animations, and hover sliding for faster menus.
- **Sensitivity Controls**: Removed the `%` icon from sensitivity settings and formatted numbers cleanly.

### Fixed

- **Divider & Slider Visibility**: Fixed missing divider lines and restored the slider track between Strict and Aggressive.

## [1.1.0.6] - 2026-11-05

### Added

- **Block Recorded Poll Popups**: Turn off automatic poll popups in recorded lectures [#10](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/10).
- **Volume Scroll Sensitivity**: Added options to adjust scroll sensitivity for mouse and trackpad [#36](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/36).
- **Individual Shortcut Toggles**: Turn individual keyboard shortcuts on or off without losing your saved keys.

### Changed

- **Focus Tab Redesign**: Reorganized settings into clean cards, moved Auto-Hide directly below Focus Lock, slimmed row heights, and made shortcut key boxes smoothly expand when clicked.

### Removed

- **Dead Code & Ghost Settings**: Cleaned up leftover code, old toolbar button logic, obsolete audio math, and unused background settings for faster performance and a leaner extension.

## [1.1.0.5] - 2026-11-01

### Changed

- **Skip Silence Controls**: Simplified "Enable Skip Silence" to directly show or hide the player icon, removed the confusing "Hide Skip Silence Icon" switch, and kept extra settings hidden until enabled.
- **Show Speed Widget**: Replaced the backwards "Hide Speed Widget" switch with "Show Speed Widget", and nested "Always Expand Speed Bar" as a clean sub-option that only appears when the widget is turned on.

### Improved

- **Speed Controls**: Fixed slider lag for smooth dragging in the popup menu and removed redundant scroll-wheel option.

## [1.1.0.4] - 2026-10-28

### Changed

- **Volume Bubble**: Redesigned to match PW's native 2x badge.
- **Quality Menu**: Compact, borderless card with centered options matching PW's native style.
- **Theme & Cards**: Switched to a clean black-and-white theme; removed card borders and drop shadows.
- **Settings & Labels**: Slimmed label row to 36px, removed purple outlines, and added crisp monochrome action buttons.
- **Controls & Modals**: Centered +/− stepper icons, slimmed action buttons, and aligned color picker heights with input fields.

## [1.1.0.3] - 2026-10-25

### Changed

- **Lecture Finish Time**: Simplified into Simple and Detailed modes with clean text and no clock icon.

- **Skip Silence Boost**: Max speed up to 16x (default 6x) with 0.5x step jumps.
- **Refresh Pop-up**: Added YouTube lecture limitation note and compact button.

### Fixed

- **Focus Menu Layout**: Removed the duplicate line below finish time and moved "Allow Shortcuts When Hidden" to the top.
- **Tasks Header Layout**: Fixed the top title and buttons jumping around when switching between List and Board views.

## [1.1.0.2] - 2026-10-22

### Added

- **Mouse Wheel & Touchpad Volume Control**: Adjust video volume by scrolling the mouse wheel or swiping vertically on the touchpad while hovering over the video player [#25](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/25).
- **Auto-Skip Promo Ads**: Automatically skip PW's in-house course ads [#30](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/30).
- **Hide Next Chapter**: Added a Focus toggle to hide the "Next Chapter" button on the final lecture of a chapter.

### Changed

- **Compact Quality Menu**: Redesigned to match PW's native layout with clean numbers and compact size.

### Fixed

- **Ad Glitch**: Controls no longer show on promo videos.
- **Next Chapter Hiding**: Fixed an issue where the Next Chapter button was mistakenly hidden or couldn't be hidden separately from Next Lecture.

## [1.1.0.1] - 2026-10-19

### Added

- **Hide Next Lecture & Attempt DPP**: New Focus toggles to hide PW's floating "Next Lecture" and "Attempt DPP" cards.
- **Storage Tracker**: View storage usage in Settings.
- **Refresh Tip**: Reminder to reload PW tabs on first open.

### Changed

- **Cleaner Pop-up**: Simplified footer and renamed speed shortcuts.

## [1.1.0.0] - 2026-10-15

### Added

- **To-Do List**: A simple daily task manager to plan, organize, and check off your study goals and lecture tasks.

## [1.0.9.0] - 2026-10-02

### Added

- **Ear Protection**: Stops sudden loud shouting during lectures to protect headphone users [#6](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/6).

### Fixed

- **Focus Lock Exit Protection**: Pressing `E` in Focus Lock now confirms before quitting to avoid losing your spot.
- **Live Class & Behind Live Badges**: Shows "Live Class" on live streams and how far behind you are when rewound (e.g. "Behind Live (-18m)").

## [1.0.8.9] - 2026-09-30

### Fixed

- **Arrow Keys & Spacebar After Dragging Speed Bar**: Dragging the speed slider or clicking extension buttons on the player no longer breaks `Left`/`Right` arrow 10s skip or `Spacebar` play/pause.
- **Safer Shortcut Settings**: Blocks reserved player keys (`Arrow` keys, `Spacebar`, `Enter`, `Escape`, `Tab`) and duplicate shortcuts across tabs, with inline warnings right under the row you edited and `Backspace` to clear any shortcut.
- **Steady Player Bar with Skip Silence**: Fixed the Skip Silence text pushing the speed slider and finish time left and right while skipping.

## [1.0.8.8] - 2026-09-28

### Added

- **Allow Shortcuts When Hidden**: Use Focus shortcuts (`C`, `T`, `N`, `D`) even when their player icons are hidden [#14](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/14).
- **Hide Skip Silence Icon**: New toggle in the Media tab to hide the Skip Silence button from the player bar [#14](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/14).

### Fixed

- **Fullscreen & AI Timeline Fixes**: Fixed controls disappearing when pressing `F` right after opening a lecture, and fixed duplicate timeline bars on AI-chapter lectures [#14](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/14).

## [1.0.8.7] - 2026-09-25

### Fixed

- **Hold-Click 2x Speed**: Fixed PW's hold-click 2x speed not working when Skip Silence is on [#19](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/19).

## [1.0.8.6] - 2026-09-24

### Added

- **Auto-Hide Controls & Cursor**: Automatically hides the player bar and mouse cursor when inactive for clean viewing [#14](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/14).
- **Custom Focus Hotkeys**: Assign your own keys for Live Chat, Notes, Timeline, Doubt Q&A, Fullscreen, and Quick Exit [#14](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/14).

## [1.0.8.5] - 2026-09-22

### Fixed

- **Cloudflare Verification Fix**: Extension now loads automatically on lectures with Cloudflare verification—no more clicking the popup or flipping toggles to wake it up.
- **Instant Next-Lecture Detection**: Automatically connects and applies your preferred speed/quality when switching lectures in your playlist without reloading the page.

### Improved & Reorganized

- **Cleaner Tab Names**: Renamed "Speed" to **Playback** and "Silence" to **Media** (with a fresh media sliders icon).
- **Smarter Feature Locations**: Moved Finish Time and Instant Hide into **Focus**, and gave Video Quality its own dedicated card in **Media**.
- **Extra Controls**: Grouped keyboard hotkeys, spacebar boost, and auto-pause neatly inside the Playback tab.
- **Stable Quality Card**: The Video Quality card no longer shrinks or jumps when turned off—all options stay visible and easy to configure.

## [1.0.8.4] - 2026-09-18

### Performance & Battery (Old Laptop Fixes)

- **Zero-Lag on Older Laptops**: Stopped repeated background scans and measurements so Physics Wallah stays smooth without freezing or crashing on budget computers.
- **Smart Control Memory**: Remembers player controls once found instead of re-searching the page multiple times every second.
- **Live Class Optimization**: Ignores incoming chat messages so fast-moving live lectures never spike your computer's processor.
- **Skip Silence Battery Saver**: Added a "Low CPU / Battery Saver" toggle in the Skip Silence tab to cut audio processing load in half.

### Changed

- **Focus Lock** now only handles fullscreen + pause-on-exit. It no longer auto-hides chat, doubts, notes, or Ask AI when activated. Use the individual Focus Toggles to hide those elements instead [#17](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/issues/17).

---

## [1.0.8.3] - 2026-09-12

### Added

- **Direct Speed Typing**: Click the speed number (like `1.0x`) to type exact speeds like `1.25x` or `1.75x` (contributed by [@MAYANK-MAHAUR](https://github.com/MAYANK-MAHAUR) in [#13](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/pull/13)).
- **Focus Lock Mode**: 1-click fullscreen study session that pauses when you get distracted (contributed by [@undefined-parth](https://github.com/undefined-parth) in [#12](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/pull/12)).

### Fixed & Improved

- **Rock-Solid Skip Silence**: Starts reliably upon playing lectures, with automatic sound recovery that prevents freezes even if other audio tools are present.
- **New Soundwave Icon**: Replaced the old "mute" speaker icon with a clean soundwave skip icon on the video toolbar and popup menu.
- **Wider Speed Slider**: Made the speed slider wider so it is much easier and smoother to drag.
- **Stable Bottom Bar**: Fixed the finish time clock so changing speeds will not push or shift the slider on your screen.
- **Rock-Solid Speed Slider**: Removed the old speedometer icon for a cleaner look and locked down the number width so the slider never shakes.
- **Smooth Settings Drawers**: Sub-options for Video Quality, Hotkeys, and Spacebar Boost now glide open with smooth animations and a clean edge-to-edge layout.

---

## [1.0.8.2] - 2026-09-02

### Added & Improved

- **Constant Video Quality**: Automatically starts lectures in your preferred resolution (like 720p HD) with no initial blurriness. Includes an option to hide or show the on-player quality button.

### Performance & UI Polish

- **Faster & Lighter Popup**: Completely rebuilt the popup interface to open instantly and use less browser memory.
- **Smoother Animations**: Butter-smooth animations when opening speed settings and adjusting playback controls.
- **Refined Controls**: Crisp, tactile buttons, switches, and icons for a cleaner look in both Dark and Light mode.

### Under the Hood & Architecture

- **Modern TypeScript & Preact Engine**: Migrated the popup codebase from plain JavaScript to modern TypeScript and Preact, establishing a clean modular foundation for the upcoming Study Planner dashboard.

---

## [1.0.8.1] - 2026-08-30

### Added & Improved

- **Auto-Pause on Tab Switch**: Automatically pauses lecture playback when switching tabs or minimizing the browser, and resumes seamlessly upon return (contributed by [@undefined-parth](https://github.com/undefined-parth) in [#8](https://github.com/vishwa-vsr/Enhancer-for-Physics-Wallah/pull/8)).

### Performance & Battery

- **Faster Video Detection**: Video player is now remembered instantly, cutting CPU load and preventing video lag.
- **Battery & Storage Saver**: Skip Silence saves data gently in batches instead of saving dozens of times per second.
- **Smart Timer Cleanup**: Background visualizer timers now stop automatically when not in use.

### Offline & Reliability

- **100% Offline Popup**: Removed internet font downloads; popup now opens instantly offline using clean system fonts.
- **Smoother Speed Slider**: Dragging the slider is smoother and only saves once you release your mouse.
- **Spacebar Safety**: Switching apps or clicking outside the browser now safely resets temporary speed boosts.

---

## [1.0.8] - 2026-08-26

### Added & Improved

- **Lecture Finish Time**: Automatically shows the exact clock time your lecture will finish based on your active speed.
- **Cleaner Speed Slider**: Evenly spaced speed points, smooth decimal adjustment, and automatic sorting.
- **1-Click Quick Reset**: Added easy reset buttons for playback speed (`1.0x`), custom presets, and saved silence time.
- **Auto Silence Improvements**: Better time tracking during pauses/buffering and reliable speed restoration.
- **Review Prompt**: Added a friendly, non-intrusive rating reminder after 1 day of use.

### Removed

- **Picture-in-Picture (PiP)**: Removed the floating window button and toggle to keep player controls clean and simple.

---

## [1.0.7.6] - 2026-08-25

### Fixed & Improved

- **Auto Silence Speed Restoration (Fixes #5)**: Fixed a bug where video playback speed reset back to `1.0x` after silent sections ended instead of restoring the user's active lecture speed.
- **Unified Speed Control**: Removed redundant "Speech Speed" option from the Silence settings tab to maintain a single, clean speed controller across the extension.
- **Silence Control Lock**: Locked manual speed controls and hotkeys while silent sections are fast-forwarding to prevent accidental speed overrides.

---

## [1.0.7.5] - 2026-08-22

### Added & Improved

- **Feedback Link in Popup**: Added a quick Feedback button with a matching message icon in the bottom footer of the popup menu.
- **Automatic Uninstall Feedback Survey**: Added a background service worker that automatically opens an exit feedback survey whenever the extension is uninstalled.

---

## [1.0.7] - 2026-08-20

### Added & Redesigned

- **Modern Dashboard Popup UI**: Redesigned the entire extension popup interface into a clean, modern dashboard aesthetic.
- **Borderless Pure White Cards**: Setting sections now sit on crisp, pure white cards with zero harsh outlines or borders.
- **Cool Ice-Gray Canvas (Light Mode)**: Soft, cool ice-gray background canvas that creates clear, distinct contrast with the white cards.
- **Smooth Pill Tab Navigation**: Redesigned the top Speed, Focus, and Silence tabs into a seamless pill container where the active tab floats as a white pill with soft elevation.
- **Grouped Settings Layout**: Neatly organized related toggles and sliders into unified section cards with subtle dividers.
- **Constant 500px Window Height**: Fixed the popup height across all three tabs to prevent window jumping or resizing when switching tabs.
- **Right-Edge Auto-Hiding Scrollbar**: Moved the scrollbar flush to the far right window edge, auto-hiding when idle and smoothly fading in on scroll or hover.
- **Modern Indigo Accent**: Updated active switches, slider bars, and highlights to a modern Indigo accent (`#5A55EA`).
- **Inter Typography & Rounded Corners**: Switched to the Inter font and smooth 14px rounded card corners for crisp readability.
- **Updated Dark Mode**: Refreshed the Dark Theme with borderless slate cards on a deep dark canvas.
- **New Modern Logo**: Redesigned the extension icon to a sleek, high-contrast monochrome design (Supersonic Dual Chevrons) with full Dark & Light mode support.
- **Skip Silence (Beta)**: Automatically fast-forwards through teacher pauses, whiteboard writing, and silent thinking time during lectures.
- **Auto Noise Calibration**: Automatically adjusts to your lecture's background noise (fan hum, AC, quiet speech) so you don't need to tweak settings.
- **Silence Threshold Slider**: Simple slider in decibels (`-60 dB` to `-20 dB`) with **Strict** and **Aggressive** settings for fine-tuning.
- **Smooth Speed Acceleration**: Glides smoothly from normal speech speed to silence speed with crystal-clear, pop-free audio.
- **Configurable Minimum Pause**: Choose how long silence must last before fast-forwarding begins (default: `0.5s`).
- **Player Toolbar Button & Visualizer**: Convenient toggle button and animated sound visualizer right inside the video controls.
- **Time Saved Counter**: Real-time tracker showing how much study time you've saved.
- **Credits**: Special thanks to [vantezzen/skip-silence](https://github.com/vantezzen/skip-silence) for inspiring the audio processing design.

---

## [1.0.6] - 2026-08-05

### Added & Improved

- **Always Expand Speed Bar**: Added a new toggle switch in the extension popup menu allowing users to keep the video speed slider permanently expanded on the player control bar.
- **Hover Buffer & Gap Fix**: Fixed widget hover collapsing by replacing margin gaps with hoverable padding and adding a 250ms safety buffer.
- **Removed Custom Speed Toast**: Removed custom video screen speed toast popups to declutter the video frame and prevent overlay conflicts.

---

## [1.0.5] - 2026-08-01

### Rebranded

- **Official Rebranding**: Renamed the extension from `PW Control` to **Enhancer for Physics Wallah** across all manifests, code assets, documentation, and promotional packages.

---

## [1.0.4] - 2026-08-01

### Added & Redesigned

- **Picture-in-Picture (PiP) Mode**: Added a dedicated Picture-in-Picture button on the player control bar next to the fullscreen button. Clicking it lets users watch lectures in a floating, always-on-top window.
- **Redesigned Pure White 28px Sharp Edge PiP Icon**: Redesigned Picture-in-Picture icon with pure `#ffffff` color, `28px` x `28px` bounds matching native PW toolbar icons (Chat, Q&A, Notes, Gear, Fullscreen), and 100% sharp 90-degree rectangular line geometry (`rx="0"`, `stroke-linejoin="miter"`).
- **shadcn/ui Switch Redesign**: Redesigned all popup toggle switches to match shadcn / Radix UI switch specifications (`44px` x `24px` pill, `18px` white thumb, Electric Cyan active state with subtle glow).
- **shadcn/ui Tab Navigation Redesign**: Redesigned top navigation tabs with `3px` padding, rounded pill triggers, and active icon accents. Removed drop shadow from active tab indicator for a flat, modern aesthetic.
- **Combined Hold-Space & Stepper Pill Control**: Merged "Hold Space to Speed Up" and "Speed Up Rate" into a single unified card featuring tactile `[ − ]  2.0x  [ + ]` stepper controls with hidden spin arrows.
- **Electric Cyan Snap Points Badges**: Redesigned custom snap point inputs into speed badges with integrated `x` unit badges.
- **Integrated Hide Speed Widget Footer Row**: Moved "Hide Speed Widget" toggle directly into the `VIDEO SPEED` card footer, eliminating all unused vertical empty space.
- **Unmounted Collapsed Settings Panel**: Unmounted collapsed **Edit Snap Points** panel with `display: none !important`, completely erasing lingering empty space under the card.
- **Silky 60 FPS Keyframe Dropdown Animation**: Implemented 2-way `@keyframes slideDownExpand` and `slideUpCollapse` transitions (`220ms`) for buttery smooth gear settings expand/collapse.
- **100% Solid Bright White Speed Slider Track Line**: Forced the on-player speed slider track line to a solid bright white (`#ffffff`) across the entire bar.
- **Dead-Center Timeline Tick Dots**: Placed 5px node dots dead-center right on top of the white speed slider line for `1x`, `2x`, `3x`, `4x`.
- **Unified Enable Keyboard Hotkeys Card**: Combined "Enable Keyboard Hotkeys" toggle switch and keycap binder controls (`H`, `J`, `L`) into a single unified card container (`.feature-card-combined`).
- **Dead & Useless Code Cleanup**: Removed obsolete `.preset-btn` DOM queries and iteration loops from `popup.js`, and eliminated 30 lines of duplicate static CSS rules from `content.css`, shrinking production bundle sizes.

### Fixed

- **PiP Button Center Click Fix**: Applied `pointer-events: none` to inner SVG child shapes and set `z-index: 999999` so center clicks hit the PiP button container directly on the first click.
- **On-Player Slider Tick Alignment**: Mathematically aligned `.pwc-slider-ticks` with thumb radius offsets (`left: 5.5px`, `width: calc(100% - 11px)`), positioning `1x`, `2x`, `3x`, and `4x` dead-center under the slider thumb.
- **Settings Gear Dark Hover Box**: Replaced dark background overlay with subtle theme-adaptive hover and smooth 90° gear icon rotation.
- **Shadow DOM Icon Styling**: Applied inline styles directly to the Picture-in-Picture button and its SVG elements, resolving an issue where the icon failed to render or appeared blank when inserted inside the video player's Shadow DOM.

## [1.0.3] - 2026-07-13

### Added

- **Instant Hide Button (Focus Mode)**: Added a sleek arrow button in the bottom-left area of the player controls (next to the play/pause button). Clicking it instantly hides all webpage icons, whiteboard drawing tools, page headers, player control bars, and the mouse cursor, leaving only the video playing on a solid black screen.
- **Popup Settings Toggle**: Added an option in the Focus tab of the settings popup to enable or disable the arrow button.
- **Instant Reveal**: Moving the mouse or touching the screen over the video player instantly restores the mouse cursor and all hidden page elements.
- **Microsoft Edge Store Link**: Added direct download links to the official Microsoft Edge Add-ons store in the README.
- **Repository Restructuring**: Reorganized folder architecture to meet professional developer standards:
  - Moved extension code to a clean `/src` folder.
  - Consolidated all auto-generated platform builds and ZIP files into a single `/dist` folder.
- **CONTRIBUTING.md File**: Created a setup and contribution guide for developers looking to build new features.

### Changed

- **Edge "Rate Us" Link**: Updated the feedback link to open the official Edge store listing page directly instead of the generic home page.
- **Git Configurations**: Cleaned up `.gitignore` to prevent tracking built binaries and store packaging ZIP archives.
- **Popup Settings Organization**: Moved "Hide Speed Widget" and "Instant Hide Button" configuration toggles from the Focus tab to the Speed tab under the "Shortcut & Mouse Wheel Settings" section.
- **Collapsible Configuration Panels**: Changed the Keyboard Hotkey configuration grid and Hold-Space speed input row to be completely hidden when their parent features are disabled, making the dashboard panel much cleaner.
- **Updated Default Keyboard Shortcuts**: Set the default keys to 'h' (Speed Up), 'j' (Slow Down), and 'l' (Reset Speed) to provide a more intuitive and comfortable keyboard layout. Displayed keys are now automatically shown in uppercase (e.g., 'L' instead of 'l') to prevent visual confusion with the number '1'.

### Fixed

- **6-7 Second Page Freeze (Lag Fix)**: Optimized DOM elements lookup by implementing a caching mechanism with connectivity checks and throttling DOM mutation observer scans. Page settings toggles are now completely instant.
- **Hold-Space Permanent Speed Boost Bug**: Fixed a race condition where holding Spacebar to boost speed and then clicking into a text field (like a search bar) would permanently lock the playback speed at the boosted rate with no way to undo it except reloading the page. Now the original speed is always restored when the Spacebar is released, regardless of where focus has moved. Also added a safety check that resets the speed if you switch tabs while holding Spacebar.
- **Extension Enable/Disable Toggle Ignored**: Fixed a bug where the popup settings always treated the extension as enabled, ignoring the stored enable/disable state. The popup now correctly respects the saved state.
- **Hotkey Keycaps Blank on First Install**: Fixed a bug where the three keyboard shortcut keycap boxes appeared empty on first install instead of showing the default keys (`>`, `<`, `r`).
- **Google Fonts Loaded Twice in Popup**: Removed a duplicate font request that was slowing down popup load. The same fonts were being fetched both by the HTML and the CSS file — now they load only once.
- **Dead Code Cleanup**: Removed unused functions, CSS rules, HTML elements, and variables across all source files. This includes an unused `isInteractiveControl()` function, 13 hidden description labels, 4 orphaned CSS class rules, and redundant CSS selectors. Reduces overall file size and keeps the codebase clean.
- **Wasted Background CPU / Battery Fix**: Optimized the extension background checks to only run the safety-net monitor interval when a video is actually playing or loaded on the page. The interval is automatically stopped on non-video pages to prevent CPU drain.
- **Slow Page Querying Optimization**: Streamlined the `findVideos()` helper to only query direct video elements instead of scanning every single element in the DOM tree, removing expensive shadow DOM traversals.
- **Duplicate DOM Render Cycles Removed**: Fixed a bug where `applyDistractorsState()` was executed twice on every monitor cycle, cutting redundant page checks and styling operations in half.
- **Multi-Frame Memory Overhead Fix**: Disabled frame-level script injection (`all_frames: false` in manifest.json) so the extension only runs in the main parent window and not inside hidden ads or tracking frames.

---

## [1.0.2] - 2026-07-09

### Added

- **Light & Dark Mode**: Added a sun/moon button in the top corner of the control panel to switch between a bright style and a dark slate style. Your selection is automatically saved.
- **Smart "Rate Us" Link**: Added a feedback button in the footer that automatically detects your web browser (Chrome, Firefox, or Edge) and opens the correct store page so you can rate the extension.
- **Direct Changelog Link**: Turned the version number in the footer into a link that opens the list of updates on GitHub.

### Changed

- **Dynamic Screen Refreshing**: Improved the extension to automatically trigger a page resize event when settings change. This forces the browser to refresh the video controls layout, preventing visual glitches or misaligned buttons.
- **Keyboard Shortcut Defaults**: Removed the default keyboard keys (`>` to speed up, `<` to slow down, `r` to reset) so shortcuts are empty by default, preventing unexpected button presses.
- **Enable Shortcuts Toggle**: Inverted the keyboard hotkey setting logic. Keyboard shortcuts are now "Enabled" rather than "Disabled" by default, so they will only work if you check the box to turn them on.
- **Hide Note Markers Option**: The distraction option that previously turned off subtitles now hides the note markers timeline on the video player instead.
- **Removed Static Speed Buttons**: Cleaned up the settings view by removing the quick-click speed preset buttons (1.0x, 1.5x, 1.8x, 2.0x), making the controls panel less cluttered.
- **Cleaner Dashboard Styles**: Refreshed the control panel styling with a clean slate gray design (with a "no glow" variation), smoother switching when toggling light/dark themes, and better spacing and text size for easier reading.
- **Chrome Build Folder Rename**: Updated the extension builder script to place Chrome files in a folder named `pw-chrome` instead of the generic name `pw-dist`.

### Fixed

- **Space Hold Focus Fix**: Fixed a bug where holding the Spacebar to speed up wouldn't work if you had just adjusted the video speed slider (because the slider kept focus and the extension thought you were typing in a text field). The key holds now work immediately even if the slider is focused.

---

## [1.0.1] - 2026-07-08

### Added

- **Hold Space to Speed Up**: Press and hold Spacebar to temporarily play at a custom speed (default `2.0x`). Releasing restores original speed. Custom rate is configurable in the popup Speed tab.
- **Hide Settings Gear Icon**: Option to hide the player settings/quality gear icon.
- **Hide Timeline Line**: Option to hide the horizontal seek/progress bar.
- **Hide Time Text**: Option to hide the duration, elapsed time, and remaining time display.
- **GitHub Repository Link**: Added a direct GitHub link in the footer.

### Changed

- **UI/UX Rebrand**: Updated design language to match the new Physics Wallah study portal (`study-v2/study`) using its signature Royal Blue (`#5A4BDA`) and obsidian slate-dark card layouts.
- **Minimalist Header**: Removed header subtitle and stripped the stroke/shadow frame around the logo, centering it at `32px`.
- **Footer Realignment**: Removed the "Focus Command Panel" text and aligned the GitHub link to the far-left and version display (`v1.0.1`) to the far-right.

### Fixed

- **Slash Separator Bug**: Resolved the layout bug where raw text slashes (`/`) remained visible when time text was disabled.
- **Space Double-Toggle Bug**: Resolved a race condition where tapping Space caused the video to play/pause for a microsecond by using capture-phase event listeners to isolate Spacebar interactions from page scripts.

---

## [1.0.0] - 2026-07-02

### Added

- **Speed Control Panel:** Adjustable speed from `0.5x` up to `4.0x` in steps of `0.1x`.
- **Keyboard Shortcuts:** Configurable shortcuts to speed up (`>`), slow down (`<`), and reset (`r`).
- **Scroll Wheel Support:** Scroll up/down over the speed badge to quickly tune playback rate.
- **Dynamic Snap Presets:** Custom presets (defaults `1.0x`, `2.0x`, `3.0x`, `4.0x`) for instant snapping.
- **Study Focus Toggles:** Independent options to disable individual distracting widgets:
  - **Disable 'Ask AI'**: Floating AI pill helper.
  - **Disable Doubt Q&A**: Doubt bubble icon (`💬` with Q).
  - **Disable Live Chat**: Live chat bubble icon (`💬`).
  - **Disable Study Notes**: Notes and PDF attachments.
  - **Disable CC Subtitles**: Captions display overlay and subtitle settings button.
  - **Disable Speed Widget**: Hide the custom speedometer panel itself.
  - **Multitarget Build System:** Build script `build.py` compiles source to minified Chrome (`pw-dist`) and Firefox (`pw-firefox`) builds.
