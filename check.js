// api/check.js
// Vercel automatically turns any file inside /api into a live serverless
// endpoint. This one is reachable at: https://yourapp.vercel.app/api/check
// No separate AWS Lambda or API Gateway needed — Vercel runs this for you.

const { neon } = require("@neondatabase/serverless");
const { randomUUID } = require("crypto");

const sql = neon(process.env.DATABASE_URL);

// ---- Ask Gemini to analyze the content ----
async function callGemini(type, content) {
  const apiKey = process.env.GEMINI_API_KEY;
  const prompt = `You are a crisis-misinformation detector. Analyze this ${type} for signs of being fake, manipulated, or a scam (especially disaster/crisis-related scams). Respond ONLY in JSON: {"score": 0-100 (100=fully trustworthy), "reasons": ["short reason 1", "short reason 2"]}`;

  const parts = type === "image"
    ? [{ text: prompt }, { inline_data: { mime_type: "image/jpeg", data: content } }]
    : [{ text: prompt + "\n\nMessage: " + content }];

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contents: [{ parts }] }),
    }
  );
  const data = await res.json();
  const text = data.candidates[0].content.parts[0].text;
  return parseModelJson(text);
}

// ---- Ask Claude to independently analyze the same content ----
async function callClaude(type, content) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const prompt = `You are a crisis-misinformation detector. Analyze this ${type} for signs of being fake, manipulated, or a scam (especially disaster/crisis-related scams). Respond ONLY in JSON: {"score": 0-100 (100=fully trustworthy), "reasons": ["short reason 1", "short reason 2"]}`;

  const content_blocks = type === "image"
    ? [{ type: "image", source: { type: "base64", media_type: "image/jpeg", data: content } }, { type: "text", text: prompt }]
    : [{ type: "text", text: prompt + "\n\nMessage: " + content }];

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-6",
      max_tokens: 300,
      messages: [{ role: "user", content: content_blocks }],
    }),
  });
  const data = await res.json();
  const text = data.content[0].text;
  return parseModelJson(text);
}

function parseModelJson(text) {
  try {
    const clean = text.replace(/```json|```/g, "").trim();
    return JSON.parse(clean);
  } catch (e) {
    return { score: 50, reasons: ["Could not parse model response"] };
  }
}

function combineScores(gemini, claude) {
  const finalScore = Math.round((gemini.score + claude.score) / 2);
  const disagreement = Math.abs(gemini.score - claude.score) > 30;
  return { finalScore, disagreement, gemini, claude };
}

// ---- Log every check to Neon (your "history / trending scams" data source) ----
async function logResult(id, type, combined) {
  await sql`
    INSERT INTO checks (id, type, final_score, disagreement, gemini_score, claude_score, created_at)
    VALUES (${id}, ${type}, ${combined.finalScore}, ${combined.disagreement}, ${combined.gemini.score}, ${combined.claude.score}, now())
  `;
}

// ---- Main entry point Vercel calls for every request to /api/check ----
module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Use POST" });
  }

  try {
    const { type, content } = req.body; // type: "text" or "image"
    const id = randomUUID();

    const [gemini, claude] = await Promise.all([
      callGemini(type, content),
      callClaude(type, content),
    ]);

    const combined = combineScores(gemini, claude);
    await logResult(id, type, combined);

    return res.status(200).json({ id, ...combined });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Something went wrong analyzing this content." });
  }
};
