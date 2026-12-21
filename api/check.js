const { neon } = require("@neondatabase/serverless");
const { randomUUID } = require("crypto");

const PROMPT =
  'You are a crisis-misinformation detector. Analyze this content for signs of being fake, manipulated, or a scam. Respond ONLY with valid JSON (no markdown): {"score": 0, "reasons": ["short reason 1", "short reason 2"]} where score is an integer from 0 (definitely fake/scam) to 100 (fully trustworthy).';

function parseModelJson(text, fallbackLabel) {
  if (!text || typeof text !== "string") {
    return { score: 50, reasons: [`${fallbackLabel}: empty response`] };
  }
  const cleaned = text.replace(/```json|```/gi, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  const candidate = match ? match[0] : cleaned;

  try {
    const parsed = JSON.parse(candidate);
    const rawScore = Number(parsed.score);
    const score = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 50;
    const reasons =
      Array.isArray(parsed.reasons) && parsed.reasons.length > 0
        ? parsed.reasons.map(String).slice(0, 4)
        : ["No specific reasons returned"];
    return { score, reasons };
  } catch (_) {
    return {
      score: 50,
      reasons: [`${fallbackLabel}: ${cleaned.slice(0, 140) || "unparseable output"}`],
    };
  }
}

async function callGemini(type, content) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { score: 50, reasons: ["GEMINI_API_KEY not configured"] };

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
    return {
      score: 50,
      reasons: [`Gemini API error (${res.status}): ${data?.error?.message || "request failed"}`],
    };
  }
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return parseModelJson(text, "Gemini");
}

async function callGroq(type, content) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return { score: 50, reasons: ["GROQ_API_KEY not configured"] };

  const userContent =
    type === "image"
      ? `${PROMPT}\n\nImage submitted (base64 omitted); evaluate crisis-scam risk from context.`
      : `${PROMPT}\n\nMessage: ${content}`;

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "openai/gpt-oss-120b",
      temperature: 0.2,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: userContent }],
    }),
  });
  const data = await res.json();
  if (!res.ok) {
    return {
      score: 50,
      reasons: [`Groq API error (${res.status}): ${data?.error?.message || "request failed"}`],
    };
  }
  const text = data?.choices?.[0]?.message?.content || "";
  return parseModelJson(text, "Groq");
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });

  try {
    const { type, content } = req.body || {};
    if (!content) return res.status(400).json({ error: "Missing content" });

    const [gemini, groq] = await Promise.all([
      callGemini(type || "text", content),
      callGroq(type || "text", content),
    ]);

    const finalScore = Math.round((gemini.score + groq.score) / 2);
    const disagreement = Math.abs(gemini.score - groq.score) > 30;
    const id = randomUUID();

    if (process.env.DATABASE_URL) {
      const sql = neon(process.env.DATABASE_URL);
      await sql`
        INSERT INTO checks (id, type, final_score, disagreement, gemini_score, claude_score, created_at)
        VALUES (${id}, ${type || "text"}, ${finalScore}, ${disagreement}, ${gemini.score}, ${groq.score}, now())
      `;
    }

    return res.status(200).json({
      id,
      finalScore,
      disagreement,
      gemini,
      claude: groq,
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: err.message || "Something went wrong." });
  }
};
