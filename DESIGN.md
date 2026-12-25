# Elevate OS Design System

Desktop and Android product for Elevation HFC. Visible names: **Elevate OS** (desktop/Android), **Elevate Web OS** (web portal), **Elevation HFC** (firm). The git repository stays `hermes-desk`.

## 1. Visual Theme & Atmosphere

Elevate OS is a quiet desk: dark-first, high-contrast type, and one accent per colour set. Cortana (navy glass, halo blue) is the default. Elevate OS (`mybot`) is periwinkle on near-black. Laptop is grey with a blue accent. Apple Editorial (`editorial`) is the client-portal look: warm ivory in light, obsidian in dark, bronze accents, Georgia headings.

Mood: professional, compact, readable. Surfaces stay flat except Cortana glass and the optional atmospheric backgrounds. Motion is short (160ms) and respects reduced-motion.

Every colour set ships in dark and light. Light mode is a full theme, with its own text, status, and button tokens.

## 2. Color Palette & Roles

Contrast floors (WCAG 2.1), measured on the tokens below:

- Body text (`--text`): **≥ 7:1** against `--bg`, `--chat`, and `--elevated`
- Secondary / muted / status text (`--text-soft`, `--text-faint`, `--ok`, `--danger`, `--link`): **≥ 4.5:1** against `--bg` and `--elevated`
- Non-text UI indicators (status dots): **≥ 3:1** against white and light card backgrounds
- Filled button labels: **≥ 4.5:1**; Laptop primary buttons **≥ 7:1**

`--text-soft` is the muted/secondary role. `--text-faint` is timestamps, hints, and other tertiary copy.

### Cortana dark (default)

| Role | Token | Hex | Contrast vs `--bg` / `--elevated` |
| --- | --- | --- | --- |
| Background | `--bg` | `#050b1a` | — |
| Chat | `--chat` | `#0a1730` | — |
| Surface | `--elevated` | `#112a52` | — |
| Body | `--text` | `#f4f8ff` | 18.44 / 13.35 |
| Secondary | `--text-soft` | `#c9d8f2` | 13.64 / 9.88 |
| Faint | `--text-faint` | `#adc2e2` | 10.84 / 7.85 |
| Accent | `--accent` | `#3da5ff` | — |
| Button fill / ink | `--accent-fill` / `--accent-ink` | `#3da5ff` / `#031025` | 7.26 |
| Link / notice | `--link` | `#7dc4ff` | 10.49 / 7.59 |
| OK | `--ok` | `#34f5a5` | 13.80 / 9.99 |
| Danger | `--danger` | `#ff8a8a` | 8.66 / 6.27 |

### Cortana light

| Role | Token | Hex | Contrast vs `--bg` / `--elevated` |
| --- | --- | --- | --- |
| Background | `--bg` | `#eaf3ff` | — |
| Chat | `--chat` | `#f3f8ff` | — |
| Surface | `--elevated` | `#ffffff` | — |
| Body | `--text` | `#0a1730` | 15.93 / 17.82 |
| Secondary | `--text-soft` | `#24406a` | 9.30 / 10.41 |
| Faint | `--text-faint` | `#3a5680` | 6.65 / 7.44 |
| Accent | `--accent` | `#0b63c7` | — |
| Button fill / ink | `--accent-fill` / `--accent-ink` | `#0b63c7` / `#ffffff` | 5.80 |
| Link / notice | `--link` | `#0a58b5` | 6.10 / 6.83 |
| OK | `--ok` | `#0f6b3c` | 5.88 / 6.59 |
| Danger | `--danger` | `#b42318` | 5.87 / 6.57 |

### Elevate OS (`mybot`) dark

| Role | Token | Hex | Contrast vs `--bg` / `--elevated` |
| --- | --- | --- | --- |
| Background | `--bg` | `#0b0b0c` | — |
| Surface | `--elevated` | `#17171a` | — |
| Body | `--text` | `#f4f4f5` | 17.90 / 16.28 |
| Secondary | `--text-soft` | `#a1a1aa` | 7.68 / 6.98 |
| Faint | `--text-faint` | `#9c9ca6` | 7.23 / 6.58 |
| Accent | `--accent` | `#7c9cff` | — |
| Button fill / ink | `--accent-fill` / `--accent-ink` | `#7c9cff` / `#0b0b0c` | 7.55 |
| Link / notice | `--link` | `#7c9cff` | 7.55 / 6.86 |
| OK | `--ok` | `#34d399` | 10.23 / 9.31 |
| Danger | `--danger` | `#ff6b6b` | 7.09 / 6.45 |

### Elevate OS (`mybot`) light

| Role | Token | Hex | Contrast vs `--bg` / `--elevated` |
| --- | --- | --- | --- |
| Background | `--bg` | `#ffffff` | — |
| Surface | `--elevated` | `#ffffff` | — |
| Body | `--text` | `#0b0b0c` | 19.67 / 19.67 |
| Secondary | `--text-soft` | `#52525b` | 7.73 / 7.73 |
| Faint | `--text-faint` | `#5e5e68` | 6.41 / 6.41 |
| Accent | `--accent` | `#3d63f5` | — |
| Button fill / ink | `--accent-fill` / `--accent-ink` | `#3d63f5` / `#ffffff` | 4.88 |
| Link / notice | `--link` | `#3d63f5` | 4.88 / 4.88 |
| OK | `--ok` | `#0f6b3c` | 6.59 / 6.59 |
| Danger | `--danger` | `#dc2626` | 4.83 / 4.83 |

### Laptop dark

| Role | Token | Hex | Contrast vs `--bg` / `--elevated` |
| --- | --- | --- | --- |
| Background | `--bg` | `#121212` | — |
| Surface | `--elevated` | `#1f1f1f` | — |
| Body | `--text` | `#f5f5f5` | 17.18 / 15.12 |
| Secondary | `--text-soft` | `#acacac` | 8.25 / 7.26 |
| Faint | `--text-faint` | `#a6a6a6` | 7.70 / 6.77 |
| Accent | `--accent` | `#116dd2` | — |
| Button fill / ink | `--accent-fill` / `--accent-ink` | `#0d55a4` / `#ffffff` | 7.36 |
| Link / notice | `--link` | `#8eb6ff` | 9.18 / 8.07 |
| OK | `--ok` | `#00ba69` | 7.34 / 6.46 |
| Danger | `--danger` | `#ff6463` | 6.47 / 5.69 |

Laptop keeps `#116dd2` as the accent for rings, focus, and chrome. Filled primary buttons use the deeper `--accent-fill` so white labels reach 7:1.

### Laptop light

| Role | Token | Hex | Contrast vs `--bg` / `--elevated` |
| --- | --- | --- | --- |
| Background | `--bg` | `#f4f4f4` | — |
| Chat | `--chat` | `#f7f7f7` | — |
| Surface | `--elevated` | `#ffffff` | — |
| Body | `--text` | `#161616` | 16.45 / 18.10 |
| Secondary | `--text-soft` | `#3a3a3a` | 10.34 / 11.37 |
| Faint | `--text-faint` | `#5c5c5c` | 6.08 / 6.69 |
| Accent | `--accent` | `#116dd2` | — |
| Button fill / ink | `--accent-fill` / `--accent-ink` | `#0d55a4` / `#ffffff` | 7.36 |
| Link / notice | `--link` | `#0b4f9e` | 7.27 / 8.00 |
| OK | `--ok` | `#166534` | 6.48 / 7.13 |
| Danger | `--danger` | `#9f1239` | 7.29 / 8.02 |

### Apple Editorial (`editorial`) dark — Obsidian Editorial

| Role | Token | Hex | Contrast vs `--bg` / `--elevated` |
| --- | --- | --- | --- |
| Background | `--bg` | `#10141b` | — |
| Sidebar | `--sidebar` | `#151b24` | — |
| Surface | `--elevated` | `#1b222e` | — |
| Hairline | `--line` | `#2b3545` | — |
| Body | `--text` | `#ece8e1` | 15.11 / 13.08 |
| Secondary | `--text-soft` | `#d0c8ba` | 11.12 / 9.62 |
| Faint | `--text-faint` | `#b7b1a6` | 8.66 / 7.49 |
| Accent | `--accent` | `#c8a878` | — |
| Button fill / ink | `--accent-fill` / `--accent-ink` | `#c8a878` / `#10141b` | 8.20 |
| Link / notice | `--link` | `#c8a878` | 8.20 / 7.09 |
| OK | `--ok` | `#8fdbb0` | 11.36 / 9.83 |
| Danger | `--danger` | `#f0a0a0` | 9.00 / 7.79 |

### Apple Editorial (`editorial`) light — Warm Ivory

| Role | Token | Hex | Contrast vs `--bg` / `--elevated` |
| --- | --- | --- | --- |
| Background | `--bg` | `#f7f5f0` | — |
| Sidebar | `--sidebar` | `#f2efe9` | — |
| Surface | `--elevated` | `#ffffff` | — |
| Hairline | `--line` | `#e5e0d6` | — |
| Body | `--text` | `#181715` | 16.44 / 17.91 |
| Secondary | `--text-soft` | `#4a453e` | 8.71 / 9.49 |
| Faint | `--text-faint` | `#666057` | 5.71 / 6.22 |
| Accent | `--accent` | `#9a7b4f` | — |
| Button fill / ink | `--accent-fill` / `--accent-ink` | `#9a7b4f` / `#181715` | 4.54 |
| Link / notice | `--link` | `#7b623f` | 5.26 / 5.74 |
| OK | `--ok` | `#0f6b3c` | 6.04 / 6.59 |
| Danger | `--danger` | `#b42318` | 6.03 / 6.57 |

Warm bronze `#9a7b4f` is the accent for rings, focus, and filled buttons, with `#181715` labels. Links use the deeper `#7b623f` so they stay at the floors above.

Settings, Appearance also picks a Background (`data-backdrop` on `:root`): Clean Solid (default), Dusk Horizon, Coastal Mist, Midnight Aurora, or Custom Photo. Atmospheric scenes sit behind frosted panels so body text stays at least 7:1.

Status dots use `--ok`. Light-mode `--ok` is dark enough to reach ≥ 3:1 on white cards (Laptop 7.13, Elevate OS 6.59, Cortana 6.59, Apple Editorial 6.59).

Elevation sign-in banners mix accent or error red into `--elevated`, so banner text stays ≥ 7:1 in every combination. Notices use `--link`.

Filled delete / clear buttons use `#c62828` with `#ffffff` labels (5.62:1). Hover is `#b71c1c` with `#ffffff` (6.57:1).

Canonical sources: `src/renderer/theme.css` and `src/shared/theme-colors.ts`. `test/theme-contrast.test.ts` parses the CSS and asserts these floors.

## 3. Typography

Stack: `"Google Sans", "Google Sans Text", "Product Sans", Inter, "Segoe UI", system-ui, sans-serif`. Mono: `"Cascadia Code", "Cascadia Mono", Consolas, ui-monospace, monospace`. Apple Editorial display headings use `Georgia, "Times New Roman", serif`.

| Role | Token | Size |
| --- | --- | --- |
| Section / meta | `--fs-section`, `--fs-meta` | 13px |
| Name | `--fs-name` | 14px |
| Body / chat | `--fs-body`, `--fs-chat` | 15px / 23px line |
| Title | `--fs-title` | 16px |
| Pane title | `--fs-pane-title` | 18px |

Financial figures (deal tables, workbook inputs, CIM figures) and Halo / live-status timers use `font-variant-numeric: tabular-nums` so columns and elapsed clocks do not jitter.

## 4. Layout & Spacing

- Side rail: **280px** expanded, **60px** icon-only (`--sidebar-width`, `--sidebar-compact`). Dragging below 156px snaps to icons; dragging above 170px restores labels. A collapse button sits on the main rail and the Elevation HFC sidebar.
- Info pane: 336px. Settings nav: 200px
- Spacing scale: 4 / 8 / 12 / 16 / 20 / 24px
- Deal workspace: Elevation HFC opens with a left sidebar (Home, Engagements, Clients, Pipeline, Inbox, Workbook, Data Room, Library, Governance) and 16px icons beside each item. Collapsed mode keeps those icons centered with hover titles. Clicking Elevation HFC resets to Workspace Home. The deal room uses one header and five hubs on one row: Overview, Documents, Portals & NDAs, Contacts & Q&A, and Workbook & Halo.
- Ask Halo: floating drawer, default bottom-right, stays inside an **8px** viewport clamp
- Window minimum: 960×640. Narrow layout below 1120px

Service connectors live in **Settings**, never the side rail.

## 5. Components

- **Buttons:** pill or 8px radius. Primary uses `--accent-fill` + `--accent-ink`. Danger text uses `--danger`. Filled delete/clear uses `#c62828` and `#ffffff`.
- **Inputs:** `--elevated` fill, `--text` ink, `--line` border, 8–10px radius.
- **Cards:** `--elevated` surface, `--line` border, 12–16px radius.
- **Tables:** right-align figures, tabular nums, `--text` on `--elevated`.
- **Badges / pills:** Connected status uses `--ok` dots. Connector cards show only **Connected** or **Not connected**.
- **Modals / drawers:** `--bg` or `--elevated`, focus ring `2px solid var(--accent)` with 2px offset.
- **Ask Halo floating drawer:** header drag handle, Minimize, attach/drop, thinking steps, elapsed timer with tabular nums.

## 6. Motion & Interaction

- Default duration `--dur: 160ms`, ease `cubic-bezier(0.2, 0.8, 0.2, 1)`
- Ask Halo header drag works while the drawer is open or minimized
- Position clamps to 8px inside the host; a resize keeps the drawer on screen
- Double-click the Ask Halo header to reset to the bottom-right corner
- `:focus-visible` rings use the accent
- Halo breathe / sweep / ripple stop under `prefers-reduced-motion`
- Cortana glass becomes solid under `prefers-reduced-transparency`

## 7. Iconography & Imagery

The product mark is the Elevate OS Halo: a twin ring with a light sweep. Each bot has its own colour ring. Window, tray, and Android launcher use the Halo on a navy tile.

Do not use real client photos, deal screenshots, or live portal captures. Demo data uses invented names such as Acme HVAC.

## 8. Voice & Tone

Plain, specific, and calm. Say what happened and what to do next.

- Product: Elevate OS. Portal: Elevate Web OS. Firm: Elevation HFC.
- Connector state: Connected or Not connected.
- Errors name the missing step (“Enter your Supabase public anon key first.”).
- Never joke about money, legal work, or a client.

## 9. Edge Cases, Guardrails & Agent Checklist

- High-contrast, easy-to-read text in both dark and light mode. Re-measure after any token change.
- Service connectors live in Settings (never the side rail) and show only `Connected` or `Not connected` (never `Coming soon`).
- Visible names: **Elevate OS** (desktop/Android), **Elevate Web OS** (web portal), **Elevation HFC** (firm).
- Review dark and light screenshots before shipping any UI change.
- `hermes-desk` is a PUBLIC repo: never include real client names, deal data, or secrets in code, docs, or screenshots.
- Keep `theme.css` and `theme-colors.ts` in sync. Run `test/theme-contrast.test.ts` after palette edits.
- Atmospheric backgrounds keep frosted, high-contrast panels. Custom photos stay in app data, never in the public repo.
- Do not mix light-theme text into a hard-coded dark surface (`#020617` or similar).
- Do not put `--accent-ink` on `#c62828`; filled danger buttons always use `#ffffff`.
