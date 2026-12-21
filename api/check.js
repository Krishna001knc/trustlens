const { neon } = require("@neondatabase/serverless");
const { randomUUID } = require("crypto");

async function callGemini(type, content) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { score: 50, reasons: ["GEMINI_API_KEY not set"] };

  const prompt = `You are a crisis-misinformation detector. Analyze this ${type} for signs of being fake, manipulated, or a scam. Respond ONLY in JSON: {"score": 0-100, "reasons": ["short reason 1", "short reason 2"]}`;
  const parts =
    type === "image"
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
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return parseModelJson(text);
}

async function callGroq(type, content) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) return { score: 50, reasons: ["GROQ_API_KEY not set"] };

  const prompt = `You are a crisis-misinformation detector. Analyze this ${type} for signs of being fake, manipulated, or a scam. Respond ONLY in JSON: {"score": 0-100, "reasons": ["short reason 1", "short reason 2"]}`;
  const userContent =
    type === "image"
      ? `${prompt}\n\nNote: Image base64 was submitted; verify text/context clues if vision is unavailable.`
      : `${prompt}\n\nMessage: ${content}`;

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      temperature: 0.2,
      messages: [{ role: "user", content: userContent }],
    }),
  });
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || "";
  return parseModelJson(text);
}

function parseModelJson(text) {
  try {
    const clean = text.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(clean);
    return {
      score: typeof parsed.score === "number" ? parsed.score : 50,
      reasons: Array.isArray(parsed.reasons) ? parsed.reasons : ["No details returned"],
    };
  } catch (e) {
    return { score: 50, reasons: ["Could not parse model response"] };
  }
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST" });

  try {
    const { type, content } = req.body || {};
    const [gemini, groq] = await Promise.all([
      callGemini(type, content),
      callGroq(type, content),
    ]);

    const finalScore = Math.round((gemini.score + groq.score) / 2);
    const disagreement = Math.abs(gemini.score - groq.score) > 30;
    const id = randomUUID();

    if (process.env.DATABASE_URL) {
      const sql = neon(process.env.DATABASE_URL);
      await sql`
        INSERT INTO checks (id, type, final_score, disagreement, gemini_score, claude_score, created_at)
        VALUES (${id}, ${type}, ${finalScore}, ${disagreement}, ${gemini.score}, ${groq.score}, now())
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
