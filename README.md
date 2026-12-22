
# TrustLens — AI Trust & Verification for Crisis Misinformation

> **AWS Student Builder Group (AWS-SBG) · ABV-IIITM Gwalior — DOOMSDAY (5-Day AI-Powered Innovation Challenge)**  
> **Track 05:** *Mischief Managed — Detecting Deception · AI Trust & Verification*  


TrustLens is a multilingual, explainable crisis-verification web app designed to help communities spot suspicious messages and manipulated images before sharing them. It treats AI scores as **decision-support signals, not absolute verdicts**, pairing dual-model text analysis and lightweight pattern checks with visual inspection and a shareable verification card.

---

## Live Deployment & Submission Info

- **Live Application URL:** `https://trustlens-neon.vercel.app/`
- **Repository:** `https://github.com/<your-org-or-user>/trustlens`
- **Track:** Track 05 — *Mischief Managed*
- **Team :**  OMEN
- **Organiser:** AWS Student Builder Group (AWS-SBG), ABV-IIITM Gwalior (`awssbg@iiitm.ac.in`)

---

## Problem Statement

During large-scale emergencies, fabricated alerts, impersonation, payment/UPI traps, and manipulated photos spread faster than official advisories. Users need fast, transparent checks that work across languages and clearly separate observable evidence from uncertainty—without pretending an AI model can prove real-world origin from pixels alone.

---

## Solution Overview

- **Text Verification (Dual AI Engines + Pattern Scan):** Evaluates claims and forwards using a primary Gemini model and a secondary Groq model, calculates a combined trust signal, flags notable disagreement, and runs a deterministic pattern scan for urgency, payment/donation requests, credential/OTP asks, forwarding pressure, and links.
- **Image / Screenshot Verification (Visual AI):** Inspects uploaded `JPG`, `PNG`, or `WEBP` images (up to 8 MB) for visual tampering, overlays, and credibility cues using a dedicated visual prompt.
- **Multilingual UI:** Supports **English (`en`)**, **Hindi (`hi`)**, and **Marathi (`mr`)**, plus dark/light themes and a mobile-friendly Input/Results switcher.
- **Session Privacy & Shareable Output:** Keeps session history strictly in browser memory (cleared on refresh), optionally logs aggregate non-content metrics to Postgres, and generates a `1200x980` PNG summary card (*"Tell a friend what you found"*).

---

## Architecture

```text
Browser (index.html)
  ├── Text mode  ──┐
  └── Image mode ──┴──▶ POST /api/check (api/check.js)
                           ├── Text:  Primary AI (Gemini) + Secondary AI (Groq) + Pattern Scan
                           ├── Image: Primary Visual AI (Gemini)
                           └── Optional: Aggregate log -> Neon Postgres (checks table)
```

| Input Type | Analysis Pipeline | Notes |
|---|---|---|
| **Text message** | Dual AI engines + heuristic pattern scan | Pattern flags are clue-only and never override AI scores. |
| **Image / screenshot** | Visual AI engine | Cannot verify EXIF provenance or real-world event dates from pixels alone. |

---

## Tech Stack & Cloud / AWS Notes

- **Frontend:** Single-file HTML, CSS, and Vanilla JS (`index.html`), Canvas API for share cards, Google Fonts (`DM Sans`, `Manrope`).
- **Backend / API:** Node.js serverless handler (`api/check.js`) compatible with Vercel Functions (`POST /api/check`).
- **AI Providers:** Gemini API (`GEMINI_API_KEY`, `GEMINI_MODEL`) and Groq API (`GROQ_API_KEY`, `GROQ_TEXT_MODEL`).
- **Database (Optional):** Neon Serverless Postgres (`@neondatabase/serverless`, `setup.sql`) for aggregate diagnostics without storing raw submitted text/images.
- **AWS / Cloud Deployment Notes:** While this submission targets serverless Node/Vercel with Neon Postgres, the same API contract can be hosted on **AWS Lambda + API Gateway** (or **Amazon ECS / App Runner**), with static assets on **Amazon S3 + CloudFront**, secrets in **AWS Secrets Manager / SSM Parameter Store**, and aggregate telemetry in **Amazon RDS (PostgreSQL)** or **DynamoDB**.

---

## Project Structure

```text
.
├── api/
│   └── check.js          # POST /api/check serverless handler (text & image pipelines)
├── index.html            # Workspace UI, i18n, theme toggle, loader, share card generator
├── package.json          # Dependencies (@neondatabase/serverless)
├── setup.sql             # Postgres schema & safe migration for `checks` table
├── trustlens-logo.svg    # Brand mark asset
├── .env.example          # Environment variable template
└── README.md             # Project documentation
```

---

## Setup & Local / Cloud Deployment

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables** (see `.env.example`)
   - `GEMINI_API_KEY` — Required for text and image checks.
   - `GEMINI_MODEL` — Optional (defaults to `gemini-3.5-flash-lite`).
   - `GROQ_API_KEY` — Required for dual-engine text checks.
   - `GROQ_TEXT_MODEL` — Optional (defaults to `openai/gpt-oss-120b`).
   - `DATABASE_URL` — Optional Neon/Postgres connection string for aggregate logging.

3. **Initialize database (optional)**
   Run `setup.sql` against your Postgres database to create or migrate the `checks` table.

4. **Deploy publicly**
   Deploy the repository with `/api/check` wired as a serverless route and verify that CORS/JSON `POST` requests succeed from the live URL.

---

## Testing & Verification Checklist

- **Scam / urgency text:** Paste a high-pressure payment, OTP, or forward-chain message and verify pattern flags + dual-engine scores appear.
- **Model disagreement:** Test ambiguous or borderline claims to confirm disagreement notes and cautious conclusions render.
- **Clean vs. edited image:** Upload an unedited photo and a heavily overlaid/edited screenshot to confirm distinct visual observations and verdicts.
- **Resilience & i18n:** Switch between English, Hindi, and Marathi; toggle dark/light theme; test error/retry handling when a provider times out.

---

## Limitations & Responsible Use

- **Not an authority:** Scores are heuristic signals, not legal, journalistic, or forensic proof.
- **No raw retention in DB:** Session history is ephemeral in memory; aggregate DB rows store only scores, type, disagreement flag, and timestamp.
- **Human judgment first:** Always cross-check crisis alerts against official disaster-management and public-health channels.
