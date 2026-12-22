 // TrustLens API — Vercel serverless endpoint: POST /api/check
// Text and image analysis: Gemini only.
// Keep all provider secrets in Vercel Environment Variables.

const { neon } = require("@neondatabase/serverless");
const { randomUUID } = require("crypto");

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";


function scoreToVerdict(score) {
  if (score >= 70) return "Likely Trustworthy";
  if (score >= 40) return "Uncertain";
  return "Likely Scam";
}

function analysisPrompt(language) {
  const languageNames = {
    en: "English",
    hi: "Hindi",
    mr: "Marathi",
  };
  const outputLanguage = languageNames[language] || "English";
  return `You are TrustLens, a cautious crisis-misinformation and scam-risk analyst.
Assess the submitted message or image for signs of fabricated crisis alerts, impersonation, manipulated context, suspicious fundraising, fake rescue claims, or requests for money/personal information.
Do not claim that an image is authentic merely because it looks realistic. Do not infer facts that are not visible. Distinguish observable evidence from uncertainty. A score is a heuristic trust score: 0 means very suspicious/untrustworthy, 100 means stronger signs of trustworthiness, and 50 means insufficient evidence.
Return ONLY valid JSON with this exact shape:
{"score":50,"verdict":"Uncertain","reasons":["specific observation","specific limitation"]}
Use 2 to 4 concise, concrete reasons. Keep the verdict exactly one of: "Likely Trustworthy", "Uncertain", "Likely Scam". Write the reasons in ${outputLanguage}.`;
}

function parseModelJson(raw, provider) {
  const text = typeof raw === "string" ? raw : "";
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error(`${provider} returned a response that could not be read. Please retry.`);
  }
  let parsed;
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    throw new Error(`${provider} returned invalid JSON. Please retry.`);
  }
  const numeric = Number(parsed.score);
  if (!Number.isFinite(numeric)) {
    throw new Error(`${provider} did not return a valid score. Please retry.`);
  }
  const score = Math.max(0, Math.min(100, Math.round(numeric)));
  const allowed = ["Likely Trustworthy", "Uncertain", "Likely Scam"];
  const verdict = allowed.includes(parsed.verdict) ? parsed.verdict : scoreToVerdict(score);
  const reasons = Array.isArray(parsed.reasons)
    ? parsed.reasons.map((item) => String(item).trim()).filter(Boolean).slice(0, 4)
    : [];
  if (reasons.length < 2) {
    throw new Error(`${provider} returned too little explanation. Please retry.`);
  }
  return { score, verdict, reasons };
}

function extractImage(content) {
  if (typeof content !== "string") throw new Error("The image data is missing.");
  const match = content.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
  if (match) return { mimeType: match[1].toLowerCase(), base64: match[2], dataUrl: content };
  // Backward compatibility for the previous frontend, which sent raw base64 JPEG.
  if (/^[A-Za-z0-9+/=\s]+$/.test(content)) {
    const base64 = content.replace(/\s/g, "");
    return { mimeType: "image/jpeg", base64, dataUrl: `data:image/jpeg;base64,${base64}` };
  }
  throw new Error("Unsupported image format. Please upload a JPG, PNG, or WEBP image.");
}

async function fetchJson(url, options, provider) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const message = body?.error?.message || body?.errors?.[0]?.message || body?.message;
      throw new Error(`${provider} request failed (${response.status})${message ? `: ${message}` : ""}`);
    }
    return body;
  } catch (error) {
    if (error.name === "AbortError") throw new Error(`${provider} took too long to respond.`);
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function callGemini(type, content, language) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Gemini is not configured. Add GEMINI_API_KEY in Vercel.");
  const parts = type === "image"
    ? [
        { text: analysisPrompt(language) },
        { inline_data: { mime_type: content.mimeType, data: content.base64 } },
      ]
    : [{ text: `${analysisPrompt(language)}\n\nContent to assess:\n${content}` }];

  const body = await fetchJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.2 },
      }),
    },
    "Gemini"
  );
  const output = body?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("\n");
  return parseModelJson(output, "Gemini");
}

// A transparent heuristic signal. These flags never alter the AI scores.
function runLightweightSignals(text) {
  const value = String(text || "");
  const patterns = [
    {
      id: "urgency",
      label: "Urgency or pressure",
      pattern: /\b(urgent|immediately|right now|last chance|within \d+\s*(minutes?|hours?)|तुरंत|अभी|तातडीने|लगेच)\b/i,
      explanation: "The content uses urgency or pressure language.",
    },
    {
      id: "payment",
      label: "Payment request",
      pattern: /\b(send money|transfer money|pay now|payment required|upi|bank transfer|deposit|donate now|पैसे भेजें|पैसे पाठवा|upi id)\b/i,
      explanation: "The content appears to request a payment, transfer, or donation.",
    },
    {
      id: "personal-data",
      label: "Sensitive information request",
      pattern: /\b(otp|one.time.password|password|pin number|cvv|bank details|aadhaar|aadhar|pan number|पासवर्ड|ओटीपी)\b/i,
      explanation: "The content mentions credentials or sensitive personal information.",
    },
    {
      id: "forward",
      label: "Forwarding pressure",
      pattern: /\b(forward (this|it)|share (this|immediately)|send to everyone|viral|सभी को भेजें|शेयर करें|फॉरवर्ड)\b/i,
      explanation: "The content urges people to forward or widely share it.",
    },
    {
      id: "link",
      label: "Link present",
      pattern: /\bhttps?:\/\/|\bwww\./i,
      explanation: "A link is present; check its destination independently before opening it.",
    },
  ];
  return patterns.filter((item) => item.pattern.test(value)).map(({ id, label, explanation }) => ({ id, label, explanation }));
}

function conclusionFor(score, disagreement, signals, language) {
  const en = {
    trustworthy: "Gemini found comparatively stronger trust signals, but the source still needs independent verification.",
    uncertain: "The available evidence is incomplete. Verify the original source before acting or sharing.",
    scam: "Gemini found several warning signs. Do not send money or sensitive information based only on this message.",
    disagreement: "",
    signals: "The quick pattern check also found wording that deserves a closer look.",
  };
  const hi = {
    trustworthy: "Gemini को भरोसे के अपेक्षाकृत अधिक संकेत मिले, फिर भी कार्रवाई से पहले मूल स्रोत की पुष्टि करें।",
    uncertain: "उपलब्ध जानकारी अधूरी या मिली-जुली है। आगे बढ़ने या साझा करने से पहले मूल स्रोत जाँचें।",
    scam: "Gemini को कई चेतावनी संकेत मिले। केवल इस संदेश के आधार पर पैसे या निजी जानकारी न भेजें।",
    disagreement: "दोनों मॉडलों की राय में स्पष्ट अंतर है, इसलिए स्कोर को विशेष सावधानी से देखें।",
    signals: "त्वरित पैटर्न जाँच में भी कुछ ऐसे शब्द मिले जिनकी जाँच ज़रूरी है।",
  };
  const mr = {
    trustworthy: "Gemini ला विश्वासार्हतेचे तुलनेने अधिक संकेत आढळले; तरीही कृती करण्यापूर्वी मूळ स्रोत तपासा.",
    uncertain: "उपलब्ध माहिती अपुरी किंवा संमिश्र आहे. कृती किंवा शेअर करण्यापूर्वी मूळ स्रोत तपासा.",
    scam: "Gemini ला अनेक धोक्याचे संकेत आढळले. केवळ या संदेशावरून पैसे किंवा वैयक्तिक माहिती पाठवू नका.",
    disagreement: "दोन्ही मॉडेलच्या निष्कर्षांत लक्षणीय फरक आहे; त्यामुळे स्कोअरबाबत अधिक सावध राहा.",
    signals: "जलद पॅटर्न तपासणीतही अधिक तपासण्यासारखे शब्द आढळले.",
  };
  const dict = language === "hi" ? hi : language === "mr" ? mr : en;
  const base = score >= 70 ? dict.trustworthy : score >= 40 ? dict.uncertain : dict.scam;
  return [
    base,
    ...(disagreement ? [dict.disagreement] : []),
    ...(signals.length ? [dict.signals] : []),
  ];
}

module.exports = async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "Use POST." });

  try {
    const { type, content, language = "en" } = req.body || {};
    if (!content) return res.status(400).json({ error: "Please provide text or an image." });
    const safeType = type === "image" ? "image" : "text";
    const safeLanguage = ["en", "hi", "mr"].includes(language) ? language : "en";
    const image = safeType === "image" ? extractImage(content) : null;
    const startedAt = Date.now();
    let gemini;
    try {
      gemini = await callGemini(safeType, safeType === "image" ? image : String(content), safeLanguage);
    } catch (modelError) {
      const failedAt = new Date().toISOString();
      const durationMs = Date.now() - startedAt;
      console.error(`Gemini (${GEMINI_MODEL}) failed:`, modelError.message);
      return res.status(503).json({
        error: `One of our models dozed off: Gemini (${GEMINI_MODEL}). Please retry.`,
        retry: true,
        failedModels: [{ provider: `Gemini (${GEMINI_MODEL})`, message: modelError.message, failedAt, durationMs }],
        successfulModels: [],
      });
    }

    const finalScore = gemini.score;
    const disagreement = false;
    const finalVerdict = gemini.verdict;
    const signals = runLightweightSignals(safeType === "text" ? content : "");
    const conclusion = conclusionFor(finalScore, disagreement, signals, safeLanguage);
    const id = randomUUID();

    // Aggregate-only logging. Session history is intentionally kept in browser memory.
    if (process.env.DATABASE_URL) {
      try {
        const sql = neon(process.env.DATABASE_URL);
        await sql`
          INSERT INTO checks (id, type, final_score, disagreement, gemini_score, cloudflare_score, groq_score, created_at)
          VALUES (${id}, ${safeType}, ${finalScore}, false, ${gemini.score}, NULL, NULL, now())
        `;
      } catch (dbError) {
        console.error("Non-fatal database logging error:", dbError.message);
      }
    }

    return res.status(200).json({
      id,
      type: safeType,
      finalScore,
      finalVerdict,
      disagreement,
      conclusion,
      signals,
      gemini,
      modelName: `Gemini (${GEMINI_MODEL})`,
      modelTimings: [{ provider: `Gemini (${GEMINI_MODEL})`, status: "success", durationMs: Date.now() - startedAt }],
    });
  } catch (error) {
    console.error("TrustLens check failed:", error);
    const message = /configured|upload|missing|unsupported/i.test(error.message)
      ? error.message
      : `One of our models dozed off: Gemini (${GEMINI_MODEL}). ${error.message || "Please retry."}`;
    return res.status(503).json({ error: message, retry: true });
  }
};
