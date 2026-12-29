<div align="center">
  <img src="assets/logo_300.png" width="120" height="120" alt="Enhancer for Physics Wallah Logo" />

  # Enhancer for Physics Wallah
  Fixing everything PW's player somehow fumbled: lock 720p video quality (goodbye potato mode), auto-skip silence, customizable shortcuts, an icon and cursor hider, and more.

  <p align="center">
    <a href="https://chromewebstore.google.com/detail/ibepglcdcaanmkledmpgfapaffkhbadj?utm_source=github"><img src="https://developer.chrome.com/static/docs/webstore/branding/image/206x58-chrome-web-bcb82d15b2486.png" alt="Available in the Chrome Web Store" height="46"></a>
    &nbsp;&nbsp;
    <a href="https://addons.mozilla.org/firefox/addon/enhancer-for-physics-wallah/"><img src="https://blog.mozilla.org/addons/files/2020/04/get-the-addon-fx-apr-2020.svg" alt="Get the Add-on for Firefox" height="46"></a>
    &nbsp;&nbsp;
    <a href="https://microsoftedge.microsoft.com/addons/detail/pw-control/cnoboofnelihfmnjfbpbelpfdmogfaan"><img src="https://developer.microsoft.com/store/badges/images/English_get-it-from-MS.png" alt="Get it from Microsoft Edge" height="46"></a>
  </p>

  <p align="center">
    <img src="assets/comp%201.png" alt="Enhancer for Physics Wallah On-Player Controls" width="100%" />
  </p>

  [Website](https://enhancerforpw.vercel.app/) | [Install](#installation) | [Features](#features) | [Shortcuts](#keyboard-shortcuts) | [FAQ](#frequently-asked-questions) | [Privacy](#privacy) | [Contributing](CONTRIBUTING.md)
</div>

---

## Installation

Install directly from your browser's store:

| Store Link | Active Users | Rating & Reviews |
| :--- | :--- | :--- |
| [**Chrome Web Store**](https://chromewebstore.google.com/detail/ibepglcdcaanmkledmpgfapaffkhbadj?utm_source=github) | [![Chrome Web Store Users](https://img.shields.io/chrome-web-store/users/ibepglcdcaanmkledmpgfapaffkhbadj?style=flat&logo=google-chrome&logoColor=white&color=blue&label=Users)](https://chromewebstore.google.com/detail/ibepglcdcaanmkledmpgfapaffkhbadj?utm_source=github) | [![Chrome Web Store Rating](https://img.shields.io/chrome-web-store/rating/ibepglcdcaanmkledmpgfapaffkhbadj?style=flat&logo=google-chrome&logoColor=white&color=brightgreen&label=Rating)](https://chromewebstore.google.com/detail/ibepglcdcaanmkledmpgfapaffkhbadj?utm_source=github) |
| [**Firefox Add-ons**](https://addons.mozilla.org/firefox/addon/enhancer-for-physics-wallah/) | [![Firefox Add-ons Users](https://img.shields.io/amo/users/enhancer-for-physics-wallah?style=flat&logo=firefox-browser&logoColor=white&color=orange&label=Users)](https://addons.mozilla.org/firefox/addon/enhancer-for-physics-wallah/) | [![Firefox Add-ons Rating](https://img.shields.io/amo/rating/enhancer-for-physics-wallah?style=flat&logo=firefox-browser&logoColor=white&color=brightgreen&label=Rating)](https://addons.mozilla.org/firefox/addon/enhancer-for-physics-wallah/) |
| [**Microsoft Edge Add-ons**](https://microsoftedge.microsoft.com/addons/detail/pw-control/cnoboofnelihfmnjfbpbelpfdmogfaan) | [![Edge Users](https://img.shields.io/badge/dynamic/json?style=flat&logo=microsoft-edge&logoColor=white&color=0078D7&label=Users&query=%24.activeInstallCount&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fcnoboofnelihfmnjfbpbelpfdmogfaan)](https://microsoftedge.microsoft.com/addons/detail/pw-control/cnoboofnelihfmnjfbpbelpfdmogfaan) | [![Edge Rating](https://img.shields.io/badge/dynamic/json?style=flat&logo=microsoft-edge&logoColor=white&color=brightgreen&label=Rating&suffix=%2F5&query=%24.averageRating&url=https%3A%2F%2Fmicrosoftedge.microsoft.com%2Faddons%2Fgetproductdetailsbycrxid%2Fcnoboofnelihfmnjfbpbelpfdmogfaan)](https://microsoftedge.microsoft.com/addons/detail/pw-control/cnoboofnelihfmnjfbpbelpfdmogfaan) |

Works on Chrome, Brave, Edge, Opera, Vivaldi, and Firefox 128+.

---

## Features

<p align="center">
  <img src="assets/comp%202.png" alt="Enhancer for Physics Wallah Dashboard and Popup Controls" width="100%" />
</p>

### Video playback and speed

- Adjust lecture speed from `0.5x` to `4.0x` in `0.1x` steps.
- Jump between 4 customizable snap points on the slider (default: `1.0x`, `1.5x`, `2.0x`, `2.5x`).
- Scroll over the speed badge on the player to change speed, or turn on volume scroll over the video.
- Optional hold a key to boost speed (default `2.0x`) while held; the key defaults to Spacebar (tapping it still plays or pauses) and can be remapped in the Player tab.
- Constant Video Quality lets you lock your preferred resolution (`720p`, `480p`, `360p`, `240p`, or `Auto`).

### Skip silence and audio

- Speeds through teacher pauses and quiet gaps (`1.5x` to `16.0x`, default `6.0x`), with an option to mute during silence and a low-CPU mode.
- Uses automatic noise calibration by default, or lets you set a manual dB threshold and minimum pause length.
- Tracks how much lecture time you saved.
- Ear Protection clamps sudden loud audio spikes.

### Lecture finish time

- Shows the real clock time when your lecture will finish, updating as speed changes.
- Switch between a short clock format (`10:45 AM`) and a detailed format (`Ends at 10:45 AM • 28m left`).
- Shows how far behind live you are during live streams.

### Focus mode and lecture tools

- Optional Instant Hide button on the toolbar hides sidebars, chat, and controls; move your mouse or tap to bring them back.
- Auto-hide player controls and cursor after inactivity.
- Auto-pause pauses playback when you switch tabs or minimize, and resumes when you come back.
- Hide individual items you do not want to see: Live Chat, Doubt Q&A, Ask AI, Study Notes, Note Timeline, Timeline Line, Time Display, and Settings Icon.
- Extra lecture tools: Auto-Skip Promo Ads, Block Recorded Poll Popups, Timeline Slide Viewer (`Shift + T` for fullscreen slides), and Native Browser PDF Viewer for opening notes and DPPs directly in your browser.

<p align="center">
  <img src="assets/comp%203.png" alt="Enhancer for Physics Wallah Fullscreen Slide Viewer" width="100%" />
</p>

### Study planner

<p align="center">
  <img src="assets/comp%204.png" alt="Enhancer for Physics Wallah Study Planner Dashboard" width="100%" />
</p>

- Organize lectures, revision, and DPPs by subjects and chapters in a List or Board view.
- Group tasks by due date (Overdue, Today, Tomorrow, upcoming days) or by label (`Lecture`, `DPP`, `Revision`, `Notes`, `NCERT`, `Test`, or your own tags).

---

## Keyboard Shortcuts

Playback and focus shortcuts (speed, chat, notes, doubts, timeline, fullscreen, and quick exit) are off by default so they never clash when you type, and you can enable or remap any key in the extension popup. The fullscreen slide viewer shortcut is also customizable under Smart Lecture Tools.

---

## Frequently Asked Questions

<details>
<summary><b>1. Why is the extension not showing up on PW?</b></summary>
<br/>
If Physics Wallah was already open before you installed or updated the extension, reload the tab (`F5` or `Ctrl + R`) so the scripts load on that page.
</details>

<details>
<summary><b>2. Will my PW account get banned for using this?</b></summary>
<br/>
No. Everything runs locally in your browser like a remote control for the video player. It does not change test papers, modify batch access, or send your account details anywhere.
</details>

<details>
<summary><b>3. Does it work on live lectures or only recorded videos?</b></summary>
<br/>
Speed controls, focus tools, and finish time work on recorded lectures. On live streams, speed changes work within the buffered live stream, and the live catch-up indicator shows how far behind live you are.
</details>

---

## Privacy

- Zero analytics, tracking, or remote servers.
- Settings and Study Planner data stay in your browser's local storage (`chrome.storage.local`).
- Runs only on Physics Wallah domains (`pw.live`, `penpencil.co`, `penpencil.xyz`, `pwnet.in`).

See [PRIVACY_POLICY.md](PRIVACY_POLICY.md) for the full policy.

---

## Contributing and License

Want to fix a bug or add a feature? Check [CONTRIBUTING.md](CONTRIBUTING.md) for setup, architecture, and pull request steps.

- Licensed under the [MIT License](LICENSE).
- Skip Silence audio ideas were inspired by [vantezzen/skip-silence](https://github.com/vantezzen/skip-silence).
- PW Dark Mode base approach was inspired by [FireHead90544/PWUtils](https://github.com/FireHead90544/PWUtils) by Rudransh Joshi.
