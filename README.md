# TrustLens — Crisis Misinformation & Fake Media Detector

## Problem statement
During crises, fabricated identities, manipulated images, and false messages spread
rapidly, eroding public trust and wasting emergency response effort. TrustLens helps
people quickly check whether a message or image is likely a scam, manipulated, or
untrustworthy — with clear, explainable reasoning.

## Solution overview
A user pastes a crisis-related message or uploads an image. TrustLens sends the
content to **two independent AI models** (Google Gemini and Anthropic Claude) in
parallel, combines their trust scores, and flags cases where the models disagree
(a signal that extra human review is needed). Every check is logged to a database
for a future "history / trending scams" view.

## Features
- Dual-model cross-verification (Gemini + Claude) for higher-confidence results
- Works on both text messages and images
- Explainable output: each model's specific reasons are shown, not just a score
- Disagreement detection between the two models
- History logging of every check (Neon Postgres)

## Tech stack
- **Frontend**: Plain HTML/CSS/JS
- **Backend**: Vercel Serverless Function (`/api/check.js`)
- **Hosting**: Vercel (frontend + backend deployed together, one URL)
- **AI**: Google Gemini API (`gemini-2.5-flash`) + Anthropic Claude API (`claude-sonnet-4-6`)
- **Database**: Neon (serverless Postgres) — logs every check for history/analytics

## Architecture
```
Browser → Vercel (static frontend)
              │
              ▼
      /api/check (Vercel serverless function)
              ├─→ Gemini API
              ├─→ Claude API
              └─→ Neon Postgres (logs every check)
```

## Deployment notes / how to run this yourself

### 1. Get your free API keys
- Gemini: go to aistudio.google.com → create an API key (no credit card needed)
- Claude: go to console.anthropic.com → create an API key

### 2. Set up Neon (free, no card required)
1. Go to neon.tech → sign up (free)
2. Create a new project
3. Open the **SQL Editor** in your Neon dashboard, paste in the contents of `setup.sql`, and run it — this creates the `checks` table
4. Copy your connection string from the Neon dashboard (looks like `postgresql://user:pass@ep-xxx.neon.tech/dbname?sslmode=require`)

### 3. Deploy to Vercel
1. Push this whole project to a GitHub repo
2. Go to vercel.com → sign up with GitHub → **Add New → Project** → import your repo
3. Before clicking Deploy, go to **Environment Variables** and add:
   - `GEMINI_API_KEY`
   - `ANTHROPIC_API_KEY`
   - `DATABASE_URL` (your Neon connection string from step 2)
4. Click **Deploy**
5. Vercel gives you a public URL (e.g. `trustlens.vercel.app`) — that's your live submission link, and it already includes both frontend and backend, nothing else to connect

## Limitations
- Scores are a signal, not a verdict — always encourage human judgment for high-stakes decisions
- Free API tiers have rate limits; heavy traffic may need a paid tier
- Currently supports English and a few major languages depending on model support
