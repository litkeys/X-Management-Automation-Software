## Download

You can download the latest compiled release of XMAS here:

- **Windows build (ZIP)**: [Download XMAS for Windows](https://drive.google.com/file/d/155kbPqZQRumIi7Hrhx0tF4-4Uj0fZ2yp/view?usp=sharing)

---

## XMAS (X Management Automation Software)

XMAS is a desktop automation tool for **X (Twitter) content creators** who want to **save ~4 hours/day** on follower engagement and account growth. It uses an **agentic browser** (Playwright-driven Chromium) to navigate X like a real user would, then executes repeatable engagement workflows such as **discovering posts**, **writing comments in a chosen style**, and **sending outreach DMs**—all from a simple desktop UI.

---

## Why it exists (recruiter-friendly)

Creators and growth teams spend hours every day doing repetitive “high-touch” engagement:

- finding relevant posts in their niche
- writing thoughtful replies at scale without sounding generic
- following up with DMs
- running giveaway workflows

XMAS turns those workflows into **automations with guardrails**, while still keeping the creator in control (runs locally, non-headless browser, supports manual steps like CAPTCHA).

---

## What it does

- **Comment automation**: discover posts (Home/Following/Search), open each post, generate a reply (AI) and submit it.
- **DM automation**: keyword-based discovery → profile discovery → send templated DMs (supports `{name}`).
- **Giveaway automation**: engage with a target post’s commenters and optionally send follow-up DMs.
- **Persona tooling**: derive a writing style from an account’s recent posts and use it to personalize future replies.
- **Persistence & deduping**: save login sessions and track processed posts/users to avoid repeated actions.

---

## How it works (high level)

- **Desktop app**: Electron UI for selecting workflows, configuring keywords/templates, and monitoring progress.
- **Agentic browser**: Playwright launches Chromium in **non-headless** mode so the automation can handle real-world UX (logins, redirects, occasional manual verification).
- **AI generation**: Supabase Edge Functions call OpenAI for comment/persona generation and enforce a **credit-based secret key model** (server-side validation + usage accounting).
- **Local security**: credentials are stored locally and encrypted; browsing sessions persist via Playwright storage state.

---

## Tech stack

- **Desktop**: Electron (TypeScript)
- **Automation**: Playwright (Chromium)
- **Backend**: Supabase Edge Functions (Deno runtime)
- **AI**: OpenAI (via server functions)
- **Security**: AES-256-GCM local encryption for stored credentials
- **Packaging**: `electron-packager` (Windows + macOS) with bundled Playwright Chromium resources

---

## Key features (resume-ready)

- **Multi-source post discovery**: Home (“For you”), Following, and advanced X Search query workflows.
- **Style-aware replies**: configurable style prompt + persona extraction to keep replies on-brand.
- **Credit + secret key enforcement**: server-validated key, credit deductions per action, and expiry handling.
- **Session persistence**: save/restore authenticated sessions across app restarts.
- **Duplicate prevention**: avoids re-processing posts/users by persisting local history.
- **Human-in-the-loop compatibility**: non-headless browsing and tolerates manual verification steps.

---

## Getting started (dev)

### Prerequisites

- Node.js + npm
- (Installed automatically) Playwright Chromium

### Install

```bash
npm install
```

### Run in development

```bash
npm run dev
```

### Build and run

```bash
npm run build
npm start
```

---

## Packaging (shareable desktop build)

This repo includes scripts for packaging into a standalone app so users **don’t need Node.js** installed.

- **Windows**:

```bash
npm run package-win
```

- **macOS**:

```bash
npm run package-mac
```

See `README-packaging.md` for details.

---

## Notes & responsible use

XMAS is designed for creator productivity and workflow automation. Social platforms may change UI/flows and may enforce automation restrictions; this tool runs with a visible browser and expects occasional human intervention for verification steps.
