 [Uploading README.md…]()
# TrustLens — Crisis Misinformation & Fake Media Detector

TrustLens provides cautious, explainable signals for suspicious crisis-related messages and images. It is not a fact-checking authority and cannot prove whether media is authentic.

## Model routing

| Input | Model 1 | Model 2 |
|---|---|---|
| Text | Google Gemini | Groq — `openai/gpt-oss-120b` |
| Image | Google Gemini | Cloudflare Workers AI — `@cf/moondream/moondream3.1-9B-A2B` |

The lightweight pattern scan checks for urgency, payment requests, sensitive-information requests, forwarding pressure, and links. It is a clue-only signal and does not modify the AI scores.

## Features

- Graphite-and-teal interface with manual light/dark switch
- English, Hindi, and Marathi interface language selector
- Text and image checks with image drag-and-drop
- Side-by-side model scores and explanations
- Plain-language conclusion, including model disagreement where applicable
- Animated scanning lens while analysis runs
- Shareable PNG result card
- Session-only history in browser memory; refresh clears it
- Best-effort aggregate database logging; submitted content is not written to Neon
- Friendly retry state if either AI provider fails

## Files

- `index.html` — frontend
- `trustlens-logo.svg` — transparent wordmark/logo
- `api/check.js` — Vercel serverless API
- `setup.sql` — Neon table and migration
- `.env.example` — required environment variable names

## Setup

### 1. Create API credentials

- Gemini: create an API key in Google AI Studio.
- Groq: create an API key in the Groq console.
- Cloudflare: in **AI → Workers AI → Using Workers AI REST API**, create a Workers AI API token and copy your Account ID.
- Neon: create a project and copy its connection string.

Do not expose API tokens in browser code, screenshots, public repositories, or chat.

### 2. Configure Neon

Open Neon SQL Editor and run the complete contents of `setup.sql`. It creates the aggregate `checks` table and safely adds the Cloudflare score column to an existing table.

### 3. Upload to GitHub

Upload the project files preserving this structure:

```text
trustlens/
  index.html
  trustlens-logo.svg
  package.json
  setup.sql
  README.md
  .env.example
  api/
    check.js
```

### 4. Configure Vercel

Import the GitHub repository into Vercel. In **Project → Settings → Environment Variables**, add:

- `GEMINI_API_KEY`
- `GROQ_API_KEY`
- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_API_TOKEN`
- `DATABASE_URL`

Optional model variables (defaults are already set in code):

- `GEMINI_MODEL` = `gemini-3.5-flash-lite`
- `GROQ_TEXT_MODEL` = `openai/gpt-oss-120b`
- `CLOUDFLARE_MODEL` = `@cf/moondream/moondream3.1-9B-A2B`

Redeploy after adding or changing environment variables.

### 5. Test

1. Submit a short text message. It should call Gemini and Groq.
2. Upload a JPG, PNG, or WEBP image. It should call Gemini and Cloudflare Moondream.
3. Confirm both model cards show scores and explanations.
4. Test Hindi/Marathi interface language, light/dark mode, history, and share card.

## Important limitations

- Scores are heuristic signals, not probabilities or proof.
- Moondream is a vision-language model. It can describe and reason about visible content, but it cannot independently authenticate the origin or date of an image.
- Pattern matching can miss scams and can flag harmless content. It never changes the model scores.
- Provider quotas and prices depend on current account/model terms and may change.
- If either model fails, TrustLens asks the user to retry instead of presenting a misleading average from one model.
- The database stores aggregate scores and metadata only; session history is not persisted.


### Provider diagnostics
If an AI provider fails, the UI identifies the provider and displays the returned error detail. A combined score is withheld unless both models succeed. For image checks, the second model is Cloudflare Workers AI Moondream 3.1.
