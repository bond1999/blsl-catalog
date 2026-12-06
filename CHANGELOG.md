# Changelog

All notable changes, features, and fixes implemented in **BLSL Catalog** since the beginning of the project are documented below.

---

## [1.3.0] — Web Production Build & Desktop Compatibility (Dec 2026)

### Added
- **Web Persistence Layer (`src/db/database.web.ts`):** Implemented a browser `localStorage` drop-in replacement for `database.ts`, removing `expo-sqlite` WASM blockers on web and defaulting the floating touch keypad to disabled on desktop for direct hardware keyboard use.
- **Browser CSV Downloads (`WorkspaceScreen.tsx`):** Added `Platform.OS === 'web'` Blob export handling so single-bill and bulk date-range CSV reports download directly to the browser's Downloads folder.
- **Web Confirmation Dialogs (`WorkspaceScreen.tsx`):** Added `window.confirm` fallbacks inside `confirmAction` and `handleReturnToCalendar` so destructive actions and bill-closing prompts work reliably in desktop browsers.
- **Static Web Export Workflow:** Configured production web bundling via `npx expo export --platform web` (`dist/`) for hosting and standalone browser/PWA installation on Windows without requiring BlueStacks.

---

## [1.2.0] — Billing Productivity, Catalog Operations & GST Logic (Dec 2026)

### Added
- **Bill Duplication:** Added a `Duplicate` bill action integrated with the calendar modal (`DUPLICATE_BILL` mode) to clone an existing bill—including all line items, custom column values, and applied charges—onto the current date or any selected date.
- **Inline Hierarchy Renaming:** Added inline rename controls (`✎`) and a unified rename/clone modal for Manufacturers, Categories, and Series in the Catalog Editor, automatically updating all child items and active filter selections.
- **Manufacturer Cloning:** Added a `Clone Data` option to replicate an entire manufacturer's categories, series, custom columns, and item entries under a new manufacturer name.
- **GST on Additional Charges (`src/types/catalog.ts`, `WorkspaceScreen.tsx`):** Added the `gstOnAdditionalCharges` setting and toggle so percentage-based charges (e.g., GST) can be computed on `Subtotal + Flat Charges` (freight/delivery) in addition to the default subtotal-only calculation.
- **Keyboard Spreadsheet Navigation (`WorkspaceScreen.tsx`):** Added 2D cell reference tracking (`cellRefs`) in the Bill Builder so `Tab` advances horizontally across row fields (`Qty` → `Rate` → custom columns) and `Enter` advances vertically to the same column in the next row.

### Fixed
- **JSX Comment Crash (`WorkspaceScreen.tsx`):** Removed a bare `//` comment placed directly inside a `<View>` near the theme picker that caused React Native's *"Text strings must be rendered within a `<Text>` component"* runtime error.

---

## [1.1.0] — Multi-Theme Support & Responsive Scaling (Nov 2026)

### Added
- **Expanded Theme Palettes (`src/types/theme.ts`):** Added **Purple**, **Yellow**, **Pink**, **Blue**, **Red**, and **Orange** color palettes alongside the default **Sage** theme, selectable dynamically from Settings.
- **Independent UI & Keypad Scaling (`src/components/ScaleSlider.tsx`):** Added persistent scaling controls for overall workspace UI (`50%`–`350%`) and the floating numeric keypad (`50%`–`250%`) to accommodate varied tablet and desktop displays.

---

## [1.0.0] — Core Offline Release & Branding (Sep–Nov 2026)

### Added
- **BLSL Identity & Branding:** Finalized **Banwari Lal Sham Lal (BLSL)** branding with custom 3D gunmetal-and-orange visual assets and an animated splash intro screen (`LaunchHubScreen.tsx` powered by `expo-video` and `assets/splash-intro.mp4`).
- **Calendar-Driven Billing Workspace (`WorkspaceScreen.tsx`):** Built date-based bill creation, calendar previews, `Open` / `Closed` bill status management, and line-item billing tables.
- **Charge & Tax Templates:** Implemented configurable percentage and flat-rate charge templates (GST, Freight, Delivery, Discounts) applied per bill.
- **Floating Numeric Keypad (`src/components/NumericKeypad.tsx`):** Added an on-screen numeric keypad tailored for fast touch entry on Android tablets.
- **Native CSV Export:** Added single-bill and date-range CSV generation and sharing on Android via `expo-file-system` and `expo-sharing`.

---

## [0.1.0] — Initial Project Foundation (Jul–Aug 2026)

### Added
- **Project Bootstrap:** Initialized the Expo, React Native, and TypeScript workspace for offline industrial spare parts and power transmission catalog management.
- **SQLite Storage Engine (`src/db/database.ts`):** Built the local SQLite database layer (`expo-sqlite`) with schema initialization and data normalization for offline-first persistence.
- **Hierarchical Catalog Data Model (`src/types/catalog.ts`):** Defined core TypeScript schemas for Manufacturers, Product Categories, Series, dynamic custom columns, Catalog Items, Bills, and UI Settings.