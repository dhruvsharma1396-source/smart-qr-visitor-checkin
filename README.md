# VeroPass — Smart QR-Based Visitor Check-In System

A standalone, zero-build frontend prototype (`HTML` / `CSS` / `JS`) for a **Walk-In Self Check-In Kiosk** and **Smart QR Visitor Management** workflow. All QR generation (`lib/qrcode.js`) and QR scanning (`lib/jsQR.js`) run locally in the browser with no external CDN requirements.

## How to Run

### Option 1: Open directly in your browser
Double-click `index.html` (or open it in Chrome, Edge, Firefox, or Safari). All features—including QR generation, PNG pass downloads, image upload scanning, and cross-tab sync—work directly via `file://`.

### Option 2: Serve over localhost (recommended for webcam QR scanning & phone testing)
```powershell
python -m http.server 8765
```
Then open `http://localhost:8765` in your browser.

## Included Workflows

1. **Lobby Kiosk (`Lobby Kiosk` tab)**
   - Displays a dynamic, 60-second rotating reception QR code encoding a signed kiosk check-in link (`?view=checkin&kiosk=...&token=...`).
   - Includes **Simulate Phone Scan** to immediately launch the mobile self check-in portal, plus live on-site telemetry and recent check-ins.
2. **Mobile Self Check-In (`Mobile Check-In` tab)**
   - Touchless walk-in registration form with accessible `:user-invalid` validation, format hints, visit purpose selection, host directory, and safety/NDA acknowledgement.
   - Issues a signed **Digital QR Pass** (`VP-2026-XXXX`) with **Download PNG**, **Print Badge**, **Verify at Gate Scanner**, and **Self Check Out** actions.
3. **Gate & Reception QR Verifier (`Gate Scanner` tab)**
   - Verifies passes via **Live Camera** (`getUserMedia` + `jsQR`), **Upload QR Pass PNG**, **Manual Pass ID / Payload Lookup**, or **Quick Test Chips** (including a tampered QR signature test).
4. **Front Desk & Host Console (`Front Desk` tab)**
   - Live occupancy KPIs synced across tabs via `BroadcastChannel` and `localStorage`, keyword search + status filters, pre-registration modal, CSV export, and Kiosk policy settings (`Instant Digital Pass` vs `Host Approval Required`).
