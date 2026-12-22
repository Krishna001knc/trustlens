// api/check.js
// Vercel turns this file into a live endpoint at /api/check automatically.
//
// Cost-saving design: for TEXT we use openai/gpt-oss-120b (cheap/fast, no
// vision needed). For IMAGES we switch Groq to a vision-capable model
// (meta-llama/llama-4-maverick-17b-128e-instruct) ONLY when an image is
// actually submitted — so you're never paying for vision capability on
// text-only requests.

const { neon } = require("@neondatabase/serverless");
const { randomUUID } = require("crypto");

const PROMPT =
  'You are a crisis-misinformation detector. Analyze this content for signs of being fake, manipulated, or a scam (especially disaster/crisis-related scams, fake rescue requests, or fabricated alerts). Respond ONLY with valid JSON (no markdown, no code fences): {"score": 0, "verdict": "one of: Likely Trustworthy | Uncertain | Likely Scam", "reasons": ["short reason 1", "short reason 2", "short reason 3"]} where score is an integer from 0 (definitely fake/scam) to 100 (fully trustworthy). Give at least 2 and at most 4 specific, concrete reasons — not generic statements.';

// ---- Shared helper: models sometimes wrap JSON in markdown fences or add stray text ----
function parseModelJson(text, fallbackLabel) {
  if (!text || typeof text !== "string") {
    return { score: 50, verdict: "Uncertain", reasons: [`${fallbackLabel}: empty response from model`] };
  }
  const cleaned = text.replace(/```json|```/gi, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const candidate = match ? match[0] : cleaned;

  try {
    const parsed = JSON.parse(candidate);
    const rawScore = Number(parsed.score);
    const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 50;
    const verdict = typeof parsed.verdict === "string" ? parsed.verdict : scoreToVerdict(score);
    const reasons =
      Array.isArray(parsed.reasons) && parsed.reasons.length > 0
        ? parsed.reasons.map(String).slice(0, 4)
        : ["No specific reasons returned"];
    return { score, verdict, reasons };
  } catch (_) {
    return {
      score: 50,
      verdict: "Uncertain",
      reasons: [`${fallbackLabel} returned unparseable output: ${cleaned.slice(0, 140) || "(empty)"}`],
    };
  }
}

function scoreToVerdict(score) {
  if (score >= 70) return "Likely Trustworthy";
  if (score >= 40) return "Uncertain";
  return "Likely Scam";
}

// ---- Model 1: Gemini (handles both text and images natively) ----
async function callGemini(type, content) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { score: 50, verdict: "Uncertain", reasons: ["GEMINI_API_KEY not configured"] };

  const parts =
    type === "image"
      ? [{ text: PROMPT }, { inline_data: { mime_type: "image/jpeg", data: content } }]
      : [{ text: `${PROMPT}\n\nMessage: ${content}` }];

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    }
  );
  const data = await res.json();
  if (!res.ok) {
    return { score: 50, verdict: "Uncertain", reasons: [`Gemini API error (${res.status}): ${data?.error?.message || "request failed"}`] };
  }
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return parseModelJson(text, "Gemini");
}

// ---- Model 2: Groq — swaps model depending on text vs image to save credits ----
async function callGroq(type, content) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return { score: 50, verdict: "Uncertain", reasons: ["GROQ_API_KEY not configured"] };

  const isImage = type === "image";
  // Cheap text-only model for text; vision model ONLY when an image is actually sent
  const model = isImage ? "meta-llama/llama-4-maverick-17b-128e-instruct" : "openai/gpt-oss-120b";

  const messages = isImage
    ? [{
        role: "user",
        content: [
          { type: "text", text: PROMPT },
          { type: "image_url", image_url: { url: `data:image/jpeg;base64,${content}` } },
        ],
      }]
    : [{ role: "user", content: `${PROMPT}\n\nMessage: ${content}` }];

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages,
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    return { score: 50, verdict: "Uncertain", reasons: [`Groq API error (${res.status}): ${data?.error?.message || "request failed"}`] };
  }
  const text = data?.choices?.[0]?.message?.content || "";
  return parseModelJson(text, "Groq");
}

// ---- Main entry point Vercel calls for every request to /api/check ----
module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });

  try {
    const { type, content } = req.body || {};
    if (!content) return res.status(400).json({ error: "Missing content" });
    const safeType = type === "image" ? "image" : "text";

    const [gemini, groq] = await Promise.all([
      callGemini(safeType, content),
      callGroq(safeType, content),
    ]);

    const finalScore = Math.round((gemini.score + groq.score) / 2);
    const disagreement = Math.abs(gemini.score - groq.score) > 30;
    const finalVerdict = scoreToVerdict(finalScore);
    const id = randomUUID();

    // Logging is best-effort: if it fails, we still return results to the user
    if (process.env.DATABASE_URL) {
      try {
        const sql = neon(process.env.DATABASE_URL);
        await sql`
          INSERT INTO checks (id, type, final_score, disagreement, gemini_score, groq_score, created_at)
          VALUES (${id}, ${safeType}, ${finalScore}, ${disagreement}, ${gemini.score}, ${groq.score}, now())
        `;
      } catch (dbErr) {
        console.error("DB logging failed (non-fatal):", dbErr.message);
      }
    }

    return res.status(200).json({
      id,
      type: safeType,
      finalScore,
      finalVerdict,
      disagreement,
      gemini,
      groq,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || "Something went wrong." });
  }
};
