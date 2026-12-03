# PRS Pop — Color-Flow Chain-Pop Puzzle

A fast, tactile, cross-platform HTML5 puzzle game built for mobile touch, desktop mouse, and keyboard play.

## Features
- **Sequential Merging + High-Number Drops:** Match **3 or more** same numbers (`1 + 1 + 1 → 2`, `2 + 2 + 2 → 3`, `3 + 3 + 3 → 4`, and so on). As you climb, higher numbers also appear in your **PLACE / NEXT** queue so you can keep pushing your **HIGH #** and **MAX** higher!
- **Chain Combos & Power-Ups:** Trigger `2x`, `3x`, `4x+` cascades for huge points and earn **Clear Hammers** (🔨), plus a **Hold** (`H`) slot and **WILD** tiles.
- **Live Online & Total Played Counter:** Tracks active players and total games played.

## Enable Global Live Stats on GitHub Pages (Free, 2 Minutes)
GitHub Pages only hosts static files, so to share **real worldwide Online & Played counts** across all visitors:
1. Create a free project at [console.firebase.google.com](https://console.firebase.google.com/) and create a **Realtime Database**.
2. Set Realtime Database **Rules** to allow reading/writing `sessions` and `stats`:
   ```json
   {
     "rules": {
       "sessions": { ".read": true, ".write": true },
       "stats": { ".read": true, ".write": true }
     }
   }
   ```
3. Copy your database URL (e.g. `https://your-project-default-rtdb.firebaseio.com`).
4. Paste it into `FIREBASE_DB_URL` at the top of `presence.js`, then upload/push to GitHub!

*(Without `FIREBASE_DB_URL`, the counter automatically tracks real multi-tab + device plays locally.)*

---
Developed by **Technojanlogy** · © 2026 Technojanlogy. All rights reserved.
