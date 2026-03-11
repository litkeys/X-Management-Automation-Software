# 🧾 MVP Product Requirements Document (PRD)

## 📌 Project Name

**X Automation App**

## 🎯 Goal

Build a cross-platform Electron desktop app that automates the process of logging into a user’s X (formerly Twitter) account and commenting on relevant posts based on keywords they provide.

Typescript will be used.

This MVP focuses on:

-   User login flow (manual)
-   Keyword-based search automation
-   Comment generation and posting via Claude AI
-   Controlled post engagement (up to 100 posts)
-   CAPTCHA handling via manual intervention

## 🖥️ Platform

-   **Electron App** (for macOS, Windows, Linux)
-   Built with **Playwright**, **Playwright-Stealth**, and **Claude API**
-   Backend via **Supabase Edge Functions** to proxy Claude API requests securely

## 🧭 User Workflow

1. **Launch App**

    - App opens an instance of Playwright in visible mode
    - User is notified to log in to their X account manually if not already logged in

2. **Keyword Entry UI**

    - User inputs keywords (e.g., "AI productivity", "crypto news") into a simple form
    - Optionally: number of posts to engage (default = 100)

3. **Search and Filter Automation**

    - App searches for each keyword on X
    - Applies time filter: "Posts from the past 24 hours"

4. **Post Discovery & Engagement Loop**
   For up to 100 posts:

    - Scroll through results to discover posts
    - Open each post in a new tab
    - Read first 50 words
    - Send the text to backend (Supabase Edge Function) → Proxy to Claude API
    - Receive back a short comment (≤ 15 words)
    - Post comment to the thread
    - Close the tab and return to the search results

5. **CAPTCHA Detection (if encountered)**

    - Pause automation if CAPTCHA appears
    - Notify user via modal/dialog to solve it manually
    - Resume process after CAPTCHA solved

6. **Completion**

    - After 100 posts processed, automation stops
    - Notify user with status (e.g., "✅ 100 posts commented")

## 📦 Tech Stack Reference

-   **Electron**: Host app shell and UI
-   **Playwright + Stealth Plugin**: Automation & human-like interaction
-   **Claude 3.5 Sonnet API**: Content generation (proxied securely via Supabase)
-   **Supabase Edge Functions**: Secure API proxy, user auth, analytics
-   **Session Persistence**: Maintain user login state between runs

## 📂 Folder Structure (Excerpt)

x-automation-app/
├── src/
│ ├── main.ts # Main process file
│ └── preload.ts # Preload script
├── supabase/
│ └── functions/ # Claude proxy and auth
├── index.html # Main window HTML
├── package.json # Project configuration
└── tsconfig.json # TypeScript configuration

```

## 🔐 Security & Safety

-   User credentials are **not** stored or handled by the app
-   API keys (Claude, Supabase) are kept on server via Supabase Edge Functions
-   Rate limits are enforced at app level (e.g., 100 comments max per session)

## 📈 Future Expansion

Once MVP is validated:

-   Add advanced search filter options from X
-   Implement GUI for post filtering (likes, verified, language, etc.)
-   Release standalone desktop installer with licensing key access model

## 🧠 Claude Agent Development Notes

When writing logic or UI:

-   Claude API calls must be sent to `supabase/functions/claude-proxy.ts`
-   Never put Claude API keys in frontend
-   Use Playwright in **non-headless** mode by default
-   Add delays/mouse movement/random scroll to simulate human behavior
-   Watch for CAPTCHA DOM nodes and pause when found
```
