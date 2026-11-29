# Contributing to Enhancer for Physics Wallah

Thanks for contributing to Enhancer for Physics Wallah. Every fix or feature here helps students watch lectures with fewer distractions.

## Setup and Local Build

### 1. Clone and install

```bash
git clone https://github.com/YOUR-USERNAME/Enhancer-for-Physics-Wallah.git
cd Enhancer-for-Physics-Wallah
npm install
```

### 2. Build the extension

```bash
npm run build
```

This runs the player safety tests, checks TypeScript types, and builds the extension into `dist/` (`dist/chrome`, `dist/edge`, and `dist/firefox`, with `dist/` mirroring `dist/chrome`).

> [!TIP]
> On Windows, if PowerShell blocks npm scripts (`UnauthorizedAccess`), run `npm.cmd run build` or use Command Prompt (`cmd.exe`).

### 3. Load the extension in your browser

- **Chrome / Brave / Edge:** Open `chrome://extensions` (or `edge://extensions`), turn on Developer mode, click **Load unpacked**, and select `dist/chrome` (or `dist/edge`).
- **Firefox (128+):** Open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on**, and select `dist/firefox/manifest.json`.

---

## Development Commands

```bash
npm run dev         # Start Vite dev server to preview the popup and study planner UI
npm test            # Run player safety and regression tests (scripts/test-player-safety.mjs)
npm run build       # Run npm test, tsc --noEmit, and full Vite production build
npm run build:fast  # Run Vite build without tests or typechecking (quick local iteration)
npm run lint        # Run ESLint across src/
npm run format      # Format TS, TSX, CSS, and HTML files in src/ with Prettier
npm run package     # Build all targets and create release zips in dist/
```

---

## Project Architecture

All extension source code lives under `src/`:

- `src/manifest.json` and `src/background.js`: Extension manifest (MV3) and background worker. During build, `vite.config.ts` adapts the manifest for Firefox (`background.scripts` and Gecko settings).
- `src/popup/`: Extension popup UI built with Preact and `@preact/signals`, split into `store.ts`, `components/`, and feature tabs under `features/` (`speed/`, `focus/`, `silence/`, `refresh/`, `review/`).
- `src/content/`: Scripts injected on `pw.live`, `penpencil.co`, `penpencil.xyz`, and `pwnet.in`:
  - `index.ts`: Boots listeners and coordinates feature modules.
  - `state.ts`: Reads and syncs settings from `chrome.storage.local`.
  - `engine-bridge.ts`: Runs in the page's `MAIN` world to control video quality, PDF redirects, and quick exit.
  - `modules/`: Feature modules organized under `audio/`, `distractions/`, `dom/`, `pdf/`, `shortcuts/`, `ui/`, `video/`, and `visibility/`, plus `bridge-messenger.ts`.
- `src/content.css`: Styles injected into the player, including `html.pwc-hide-*` rules.
- `src/dashboard/`: Full-page Study Planner and To-Do board (`App.tsx`, `store.ts`, and `components/`).
- `src/shared/`: Shared `tokens.css`, `types.ts`, `storage.ts`, `shortcuts.ts`, `pdf.ts`, `theme.ts`, `scrollbars.ts`, `utils.ts`, and UI components under `src/shared/components/`.

---

## Recipe: Adding a New Distraction Toggle

Most UI cleanup contributions add a toggle to hide an element on the lecture player:

### 1. Define the setting key

In `src/shared/types.ts`:

- Add the boolean key to `HideSettings` (for example, `hideMyFeature: boolean;`).
- Add `hideMyFeature: false` to `DEFAULT_HIDE_SETTINGS`.

`PopupSettings`, `DEFAULT_SETTINGS`, `CONTENT_STORAGE_KEYS`, and `src/content/state.ts` pick up keys from `DEFAULT_HIDE_SETTINGS` automatically.

### 2. Wire it into the popup store

In `src/popup/store.ts`:

- Export the signal:
  ```typescript
  export const hideMyFeature = signal(DEFAULT_SETTINGS.hideMyFeature);
  ```
- Add the entry to `BOOLEAN_SIGNALS`:
  ```typescript
  ['hideMyFeature', hideMyFeature, false],
  ```

### 3. Add the hiding class and CSS rule

- In `src/content/modules/distractions/focus-css.ts`, add your key to `classMap`:
  ```typescript
  hideMyFeature: 'pwc-hide-myfeature',
  ```
- In `src/content.css`, add the CSS rule under the hiding section:
  ```css
  html.pwc-hide-myfeature .target-element-class {
    display: none !important;
  }
  ```
- If the element cannot be matched reliably with CSS alone, add DOM lookup logic in `src/content/modules/distractions/elements.ts` and call `setHidden(...)` inside `applyDistractorsState()` in `focus-css.ts`.

### 4. Add the toggle in the popup UI

In `src/popup/features/focus/FocusTab.tsx`, add an entry to `DISTRACTION_TOGGLES`:

```tsx
{ label: 'Hide My Feature', sig: hideMyFeature, settingKey: 'hideMyFeature' },
```

`BoolFeatureRow` renders the row, toggle, and `saveSetting` handler automatically.

---

## Testing and Debugging

1. **Automated checks:** Run `npm test` (or `npm run build`) and `npm run lint`. The test suite in `scripts/test-player-safety.mjs` checks DOM observer safety rules, storage key sync, timeline/speed scroll behavior, PDF URL filtering, and popup snap-point input handling.
2. **Manual testing on Physics Wallah:** Open any lecture on `pw.live`. Free demo lectures and trial videos work without a paid batch.
3. **Reloading after edits:** Run `npm run build`, click **Reload** on the extension card in `chrome://extensions` (or `about:debugging`), and refresh the `pw.live` tab.
4. **Inspecting logs and UI:**
   - Content script logs: Press `F12` on `pw.live` and check the Console tab.
   - Popup UI: Right-click the extension toolbar icon and click **Inspect popup**.

---

## Pull Request Process

1. Run `npm run build` and `npm run lint` and verify there are no errors.
2. Format changed files with `npm run format` if needed.
3. Do not edit `CHANGELOG.md` in your PR; the maintainer updates it when merging.
4. Commit your changes using [Conventional Commits](https://www.conventionalcommits.org/):
   ```bash
   git add .
   git commit -m "feat(focus): add toggle to hide my feature"
   ```
5. Push your branch to your fork and open a pull request against `main`, filling out the PR checklist.
