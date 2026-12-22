[Uploading README.md…]()
# TrustLens — Crisis Misinformation & Fake Media Detector

## Problem statement
During crises, fabricated identities, manipulated images, and false messages spread
rapidly, eroding public trust and wasting emergency response effort. TrustLens helps
people quickly check whether a message or image is likely a scam, manipulated, or
untrustworthy — with clear, explainable reasoning.

## Solution overview
A user pastes a crisis-related message or drops an image. TrustLens sends the
content to **two independent AI models** in parallel, combines their trust scores,
and flags cases where the models disagree (a signal that extra human review is
needed). Results are shown side by side with each model's specific reasoning.
Every check is logged to a database for a future "history / trending scams" view.

## Features
- Dual-model cross-verification for higher-confidence results
- Works on both text messages and images, with drag-and-drop image upload
- Side-by-side model comparison UI showing each model's score, verdict, and reasons
- Disagreement detection between the two models, surfaced clearly in the UI
- History logging of every check (Neon Postgres)
- Cost-aware model routing (see Tech stack below)

## Tech stack
- **Frontend**: Plain HTML/CSS/JS, responsive, light/dark theme aware
- **Backend**: Vercel Serverless Function (`/api/check.js`)
- **Hosting**: Vercel (frontend + backend deployed together, one URL)
- **AI**:
  - Google Gemini API (`gemini-3.5-flash-lite`) — handles both text and images
  - Groq API — **model is chosen per request to save cost**: `openai/gpt-oss-120b`
    for text (fast, cheap, no vision needed), and `meta-llama/llama-4-maverick-17b-128e-instruct`
    (vision-capable) only when an image is submitted
- **Database**: Neon (serverless Postgres) — logs every check for history/analytics

## Architecture
```
Browser → Vercel (static frontend)
              │
              ▼
      /api/check (Vercel serverless function)
              ├─→ Gemini API
              ├─→ Groq API
              └─→ Neon Postgres (logs every check)
```

## Deployment notes / how to run this yourself

### 1. Get your free API keys (neither needs a credit card)
- Gemini: go to aistudio.google.com → create an API key
- Groq: go to console.groq.com → sign up → API Keys → Create API Key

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
   - `GROQ_API_KEY`
   - `DATABASE_URL` (your Neon connection string from step 2)
4. Click **Deploy**
5. Vercel gives you a public URL (e.g. `trustlens.vercel.app`) — that's your live submission link, and it already includes both frontend and backend, nothing else to connect

## Limitations
- Scores are a signal, not a verdict — always encourage human judgment for high-stakes decisions
- Free API tiers have rate limits; heavy traffic may need a paid tier
- Currently supports English and a few major languages depending on model support
