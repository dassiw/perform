# Perform: Focus Timelapse

A cross-platform **Expo / React Native** study and productivity accountability timer that films your work sessions as low-power timelapses, prevents phone distractions via foreground `AppState` monitoring, slashes OLED battery drain, tracks deep analytics, and powers a social accountability feed ("Strava for Studying").

---

## Quick Start (Expo Go — iOS & Android)

1. **Start the Expo dev server:**
   ```bash
   npx expo start
   ```
2. Scan the QR code using **Expo Go** on your iPhone (Camera app) or Android phone (Expo Go app), or press `w` to preview in your browser.
3. **Language Toggle:** Tap the `EN` / `한국어` pill in the top header of the Feed or Profile screen to switch instantaneously between English and Korean.

> **Works Out of the Box:** Perform ships with an offline-first local storage engine (`AsyncStorage` + `expo-file-system` app sandbox). Every timer mode, timelapse recording, analytics chart, streak, heatmap, sticker export, and social interaction works immediately even before connecting Supabase.

---

## Optional Cloud Setup (Supabase Auth, Postgres, Storage & Live Presence)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **Supabase SQL Editor** and run [`supabase/schema.sql`](./supabase/schema.sql) to provision all tables (`profiles`, `subject_tags`, `study_sessions`, `friendships`, `session_kudos`, `session_comments`, `nudges`, `subject_groups`, `group_members`, `group_messages`), Row-Level Security (RLS) policies, storage buckets (`timelapses`, `avatars`), and Realtime Presence publications.
3. Copy `.env.example` to `.env` and paste your project credentials:
   ```env
   EXPO_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-public-key
   ```
4. Restart Expo (`npx expo start -c`) and sign in from **Profile → Menu (`≡`) → Cloud Sync Status**.

---

## Core Feature Overview

1. **Focus Camera & Anti-Distraction (`src/screens/FocusCameraScreen.tsx`)**
   - **Adaptive Low-Frequency Timelapse Sampling:** Automatically widens capture intervals on longer sessions (`3s → 8s → 18s → 32s`, downsampling cleanly past 260 frames) to curb phone heat, memory, and storage bloat.
   - **Crash-Safe Session Checkpointing (`src/services/sessionCheckpoint.ts`):** Persists active session state every 15 seconds to `AsyncStorage` so an OS kill or crash offers one-tap **Resume / Save & Edit / Discard** recovery on relaunch.
   - **Smart Leave-to-Pause, Micro-Grace & Intentional Breaks:** Ignores iOS `'inactive'` states (Control Center, low-battery modals, 2FA autofill), applies a configurable `0–10s` (default `6s`) quick-switch buffer on `'background'`, allows leaving freely during Pomodoro breaks, and offers an intentional **Take a Break (5 / 10 / 15m)** timer distinct from distraction pauses.
   - **Camera-Off Background Lock Reconciliation & Local Alerts (`src/services/focusNotifications.ts`):** Reconciles elapsed Stopwatch, Goal, and multi-round Pomodoro time on return from lock and schedules Expo Go–safe local notifications for Goal, Pomodoro phase, and break completion.
   - **Spotify-Safe Audio Mixing & Ambient Soundscapes:** Uses `expo-audio` `interruptionMode: 'mixWithOthers'` so camera capture never interrupts background Spotify/Apple Music, plus optional looping *Rain / Brown Noise / Soft Café* soundscapes.
   - **Focus Shield & Native Build Bridge (`src/services/nativeCapabilitiesBridge.ts`):** Multi-select distracting app blocker + in-app banner suppression, with clean stubs ready for iOS Live Activities (`ActivityKit`) and Screen Time (`FamilyControls`) in custom EAS dev builds.
   - **OLED Blackout & Hardware Power Saving:** Overrides the iOS/Android sleep timer (`expo-keep-awake`), drops display brightness (`expo-brightness`) with a pure `#000000` OLED overlay (tap once to wake), monitors `expo-battery` for a 25% pre-popup warning, and includes an interactive **iOS Battery & 20% Popup Guide** (`✨` button).

2. **Flexible Timers & Subject Tagging**
   - **Stopwatch**, **Goal Timer** (with gold SVG progress ring), and **Pomodoro Timer** (customizable focus/break minutes and rounds).
   - Color-coded subject tags (`Math / 수학`, `Coding / 코딩`, `Workout / 운동`, `Study / 공부`, `Chem / 화학`, `Reading / 독서`, plus custom tags).

3. **Post-Session Timelapse Editor & Export (`src/components/TimelapseEditorModal.tsx`, `src/components/ShareStickerModal.tsx`)**
   - Adjust playback **speed** (`0.5×–4×`), **trim** frames, and **rotate** orientation.
   - Add **Privacy Blur** boxes (`expo-blur`), **draw** markup strokes, place unlimited **stickers**, attach **Trending / Recommended / Favorite** study music snippets (`expo-audio`), and toggle **6 telemetry stat overlay presets** (*Classic*, *Tag + Duration*, *Duration + Date*, *Duration Only*, *Tag Only*, *None*).
   - Save unfinished sessions as **Drafts**, download locally, or export summary cards with your **personal invite link**.

4. **Analytics, 25m×3d Streaks & Vault (`src/screens/ProfileAnalyticsScreen.tsx`)**
   - Daily, Weekly (`이번 주`), Monthly, and All-Time totals, daily average, session average, and longest record.
   - Stacked sage-green weekly bar chart with dashed average line, 13-week calendar heatmap, subject breakdown bars, **25+ min/day × 3 days/week** consistency streak (`🔥`), and filterable vault (by Subject Tag, Study Group, or Drafts).

5. **Social Accountability, Group Leaderboards & Messaging (`src/screens/FeedScreen.tsx`, `src/components/MessagesInboxModal.tsx`)**
   - **Granular Audience Picker:** Sessions default to Private and remember your last-used audience (**Private**, **Everyone (Friends)**, **Public**, or **Specific Group**).
   - **Intention → Outcome Check-in:** Pair every session's intention note with a 1-tap post-session outcome (**Completed**, **Made Progress**, or **Blocked**), summarized on Analytics and export stickers.
   - **Zen / Solo Focus Mode:** One-tap `Zen` toggle hides friend hours, leaderboards, and live-studying badges for calm, comparison-free focus.
   - **Live Studying Bar, Nudges & Public/Private Groups:** Per-friend live notification toggles, daily no-session nudges, `@mentions` & GIFs in comments, combined group hours, weekly member leaderboards, and mute/block moderation + `Share usage data` privacy setting.
   - **Direct & Group Messaging Inbox:** Instagram-style chat with **All / Unread / Groups** filters, read receipts (`Seen`), emoji reactions, inline replies, GIFs, clickable links, copy-on-hold, unsend for everyone, post forwarding, and **Upgrade 1-on-1 DM to Study Group**.
