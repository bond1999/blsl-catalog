# BLSL Catalog

An offline-first catalog management and daily billing workspace built for **Banwari Lal Sham Lal (BLSL)** using **Expo**, **React Native**, and **TypeScript**. Designed for managing industrial spare parts, couplings, and power transmission catalogs across Android tablets/phones and desktop web browsers.

---

## ✨ Features

### Catalog & Hierarchy Management
- **Structured Hierarchy:** Organize inventory cleanly by **Manufacturer → Product Category → Series → Items**.
- **Dynamic Custom Columns:** Define custom specification or pricing fields per manufacturer.
- **Inline Renaming:** Rename Manufacturers, Categories, and Series directly inside the Catalog Editor with automatic updates across all associated items and active filters.
- **Manufacturer Cloning:** Duplicate an entire manufacturer's categories, series, custom column schemas, and item catalog in one action when onboarding similar suppliers.

### Daily Billing & Calendar Workspace
- **Calendar Overview & Previews:** Browse, create, and preview bills organized by date with clear `Open` (draft) and `Closed` (finalized) statuses.
- **Bill Duplication:** Clone any existing bill—including line items, custom fields, and applied charges—onto the same date or any selected target date.
- **Flexible Tax & Charge Templates:** Configure reusable percentage-based and flat-rate charges (such as GST, Freight, Delivery, and Discounts).
- **GST on Additional Charges:** Configurable setting to calculate percentage charges (such as GST) on `Subtotal + Flat Additional Charges` or on `Subtotal` alone.

### Input, Navigation & Customization
- **Keyboard Spreadsheet Navigation:** Navigate billing tables smoothly on desktop and hardware keyboards—press `Tab` to move horizontally across cells (`Qty` → `Rate` → custom columns) and `Enter` to move vertically to the same column in the next row.
- **Floating Numeric Keypad:** Built-in touch keypad for rapid tablet data entry (enabled by default on mobile and disabled by default on desktop web).
- **7 Color Themes:** Switch live between **Sage**, **Purple**, **Yellow**, **Pink**, **Blue**, **Red**, and **Orange** themes in Settings.
- **Independent UI Scaling:** Fine-tune workspace UI scale (`50%`–`350%`) and floating keypad scale (`50%`–`250%`) to fit different screen sizes.
- **Custom Branding & Launch Intro:** Custom 3D gunmetal-and-orange app branding paired with an animated splash intro screen (`LaunchHubScreen`).

### Cross-Platform Storage & CSV Export
- **Android Native Storage:** Local SQLite persistence (`expo-sqlite`) for reliable offline operation on Android devices.
- **Web & Desktop Storage:** Drop-in browser `localStorage` persistence (`database.web.ts`) so the app runs cleanly as a standalone web build or installed PWA on Windows/desktop without requiring an Android emulator.
- **CSV Reporting:** Export individual bills or bulk date-range summaries to CSV via the native Android share sheet or direct browser download on web.

---

## 🛠️ Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Expo · React Native · React Native Web |
| **Language** | TypeScript |
| **Storage** | `expo-sqlite` (Android) · `localStorage` (Web) |
| **Media & Files** | `expo-video`, `expo-file-system`, `expo-sharing`, Web Blob API |
| **Deployment** | Android APK (EAS / Gradle) · Static Web Export (Netlify / PWA) |

---

## 📂 Project Structure

```text
├── assets/                       # App icons (gunmetal & orange branding) and splash intro video
├── src/
│   ├── components/               # Reusable UI controls (NumericKeypad, ScaleSlider)
│   ├── db/
│   │   ├── database.ts           # Android SQLite persistence & schema normalization
│   │   └── database.web.ts       # Web localStorage persistence layer
│   ├── screens/
│   │   ├── LaunchHubScreen.tsx   # Animated intro & workspace launcher
│   │   └── WorkspaceScreen.tsx   # Billing grid, catalog editor, calendar & settings
│   └── types/
│       ├── catalog.ts            # Core data models & default UI settings
│       └── theme.ts              # Multi-theme color palette definitions
├── App.tsx                       # Application root entry point
├── CHANGELOG.md                  # Full project version history
└── README.md                     # Project documentation
```

## Screenshots

| Manufacturer Catalog & Series | Bill of Supply & GST Calculation |
| :---: | :---: |
| <img src="docs/screenshots/catalog-overview.png" alt="Manufacturer Catalog and Series View" width="420" /> | <img src="docs/screenshots/bill-editor.png" alt="Bill of Supply Editor with GST" width="420" /> |

| Calendar Bill History | Custom Themes & Scaling |
| :---: | :---: |
| <img src="docs/screenshots/calendar-bills.png" alt="Calendar Bill Preview" width="420" /> | <img src="docs/screenshots/themes-ui.png" alt="Theme and UI Scaling Options" width="420" /> |

---

## 🚀 Getting Started

### Prerequisites
- **Node.js** (v18+ recommended)
- **npm**

### Install Dependencies
```bash
git clone https://github.com/<your-username>/<your-repo-name>.git
cd <your-repo-name>
npm install
```

### Run Locally
- **Mobile / Expo Go:**
  ```bash
  npx expo start
  ```
- **Web / Desktop Browser:**
  ```bash
  npx expo start --web
  ```

### Production Builds
- **Static Web Bundle (PWA / Netlify):**
  ```bash
  npx expo export --platform web
  ```
  Outputs a static production bundle to `dist/`.

- **Android APK via EAS:**
  ```bash
  eas build -p android --profile preview
  ```

- **Local Android Release APK (Gradle):**
  ```bash
  npx expo prebuild --platform android
  cd android
  ./gradlew assembleRelease
  ```
  *(Ensure `android/local.properties` points `sdk.dir` to your local Android SDK path before running Gradle.)*

---

## 📄 License

Private / Proprietary — Built for internal use at Banwari Lal Sham Lal (BLSL).