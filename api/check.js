 // TrustLens API — Vercel serverless endpoint: POST /api/check
// Text: Dual AI Engines. Images: Primary Visual AI Engine.
// Keep all provider secrets in Vercel Environment Variables.

const { neon } = require("@neondatabase/serverless");
const { randomUUID } = require("crypto");

const PRIMARY_AI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const SECONDARY_TEXT_MODEL = process.env.GROQ_TEXT_MODEL || "openai/gpt-oss-120b";

function scoreToVerdict(score) {
  if (score >= 70) return "Likely Trustworthy";
  if (score >= 40) return "Uncertain";
  return "Likely Scam";
}

function analysisPrompt(language, type = "text") {
  const languageNames = {
    en: "English",
    hi: "Hindi",
    mr: "Marathi",
  };
  const outputLanguage = languageNames[language] || "English";

  if (type === "image") {
    return `You are TrustLens, a visual manipulation and scam-risk analyst.
Inspect the image for visible tampering: AI-generation/compositing artifacts, spliced edges, mismatched lighting/shadows, altered text/logos, fake crisis overlays, QR/payment traps, or watermarks.
Score visual integrity from 0 to 100:
- 75–95 ("Likely Trustworthy"): natural lighting, consistent pixels, no visible edits, tampering, or scam overlays (even without EXIF metadata or real-world event proof).
- 40–74 ("Uncertain"): minor ambiguity, heavy compression, or partial cropping that prevents a clear call.
- 0–39 ("Likely Scam"): clear manipulation, fake alerts, deceptive edits, or phishing/payment overlays.
Reserve 50 only for blank, corrupted, or unreadable images.
Return ONLY valid JSON with this exact shape:
{"score":82,"verdict":"Likely Trustworthy","reasons":["specific visual observation","brief note on what cannot be verified from pixels alone"]}
Use 2 to 4 concise, concrete reasons. Keep the verdict exactly one of: "Likely Trustworthy", "Uncertain", "Likely Scam". Write the reasons in ${outputLanguage}.`;
  }

  return `You are TrustLens, a cautious crisis-misinformation and scam-risk analyst.
Assess the submitted message for signs of fabricated crisis alerts, impersonation, manipulated context, suspicious fundraising, fake rescue claims, or requests for money/personal information.
Do not infer facts that are not stated. Distinguish observable evidence from uncertainty. A score is a heuristic trust score: 0 means very suspicious/untrustworthy, 100 means stronger signs of trustworthiness, and 50 means insufficient evidence.
Return ONLY valid JSON with this exact shape:
{"score":50,"verdict":"Uncertain","reasons":["specific observation","specific limitation"]}
Use 2 to 4 concise, concrete reasons. Keep the verdict exactly one of: "Likely Trustworthy", "Uncertain", "Likely Scam". Write the reasons in ${outputLanguage}.`;
}
function parseModelJson(raw) {
  const text = typeof raw === "string" ? raw : "";
  const cleaned = text.replace(/```(?:json)?/gi, "").trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) {
    throw new Error("Our AI returned a response that could not be parsed.");
  }
  let parsed;
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    throw new Error("Our AI returned invalid JSON.");
  }
  const numeric = Number(parsed.score);
  if (!Number.isFinite(numeric)) {
    throw new Error("Our AI did not return a valid score.");
  }
  const score = Math.max(0, Math.min(100, Math.round(numeric)));
  const allowed = ["Likely Trustworthy", "Uncertain", "Likely Scam"];
  const verdict = allowed.includes(parsed.verdict) ? parsed.verdict : scoreToVerdict(score);
  const reasons = Array.isArray(parsed.reasons)
    ? parsed.reasons.map((item) => String(item).trim()).filter(Boolean).slice(0, 4)
    : [];
  if (reasons.length < 2) {
    throw new Error("Our AI returned too little explanation.");
  }
  return { score, verdict, reasons };
}

function extractImage(content) {
  if (typeof content !== "string") throw new Error("The image data is missing.");
  const match = content.match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/i);
  if (match) return { mimeType: match[1].toLowerCase(), base64: match[2], dataUrl: content };
  if (/^[A-Za-z0-9+/=\s]+$/.test(content)) {
    const base64 = content.replace(/\s/g, "");
    return { mimeType: "image/jpeg", base64, dataUrl: `data:image/jpeg;base64,${base64}` };
  }
  throw new Error("Unsupported image format. Please upload a JPG, PNG, or WEBP image.");
}

async function fetchJson(url, options) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 55000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body?.success === false) {
      throw new Error(`AI request failed (HTTP ${response.status || 500})`);
    }
    return body;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("Our AI took too long to respond.");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

async function callPrimaryEngine(type, content, language) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Primary AI key is not configured.");
  const prompt = analysisPrompt(language, type);
  const parts = type === "image"
    ? [
        { text: prompt },
        { inline_data: { mime_type: content.mimeType, data: content.base64 } },
      ]
    : [{ text: `${prompt}\n\nContent to assess:\n${content}` }];

  const body = await fetchJson(
    `https://generativelanguage.googleapis.com/v1beta/models/${PRIMARY_AI_MODEL}:generateContent?key=${encodeURIComponent(key)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.45 },
      }),
    }
  );
  const output = body?.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join("\n");
  return parseModelJson(output);
}

async function callSecondaryTextEngine(content, language) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error("Secondary AI key is not configured.");
  const body = await fetchJson(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: SECONDARY_TEXT_MODEL,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [{ role: "user", content: `${analysisPrompt(language)}\n\nContent to assess:\n${content}` }],
      }),
    }
  );
  return parseModelJson(body?.choices?.[0]?.message?.content);
}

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
    trustworthy: "Our AI found comparatively stronger trust signals, but the source still needs independent verification.",
    uncertain: "The available evidence is mixed or incomplete. Verify the original source before acting or sharing.",
    scam: "Our AI found several warning signs. Do not send money or sensitive information based only on this message.",
    disagreement: "Our two AI engines reached noticeably different assessments, so treat the score as especially uncertain.",
    signals: "The quick pattern check also found wording that deserves a closer look.",
  };
  const hi = {
    trustworthy: "हमारे AI को भरोसे के अपेक्षाकृत अधिक संकेत मिले, फिर भी कार्रवाई से पहले मूल स्रोत की पुष्टि करें।",
    uncertain: "उपलब्ध जानकारी अधूरी या मिली-जुली है। आगे बढ़ने या साझा करने से पहले मूल स्रोत जाँचें।",
    scam: "हमारे AI को कई चेतावनी संकेत मिले। केवल इस संदेश के आधार पर पैसे या निजी जानकारी न भेजें।",
    disagreement: "हमारे दोनों AI इंजनों की राय में स्पष्ट अंतर है, इसलिए स्कोर को विशेष सावधानी से देखें।",
    signals: "त्वरित पैटर्न जाँच में भी कुछ ऐसे शब्द मिले जिनकी जाँच ज़रूरी है।",
  };
  const mr = {
    trustworthy: "आमच्या AI ला विश्वासार्हतेचे तुलनेने अधिक संकेत आढळले; तरीही कृती करण्यापूर्वी मूळ स्रोत तपासा.",
    uncertain: "उपलब्ध माहिती अपुरी किंवा संमिश्र आहे. कृती किंवा शेअर करण्यापूर्वी मूळ स्रोत तपासा.",
    scam: "आमच्या AI ला अनेक धोक्याचे संकेत आढळले. केवळ या संदेशावरून पैसे किंवा वैयक्तिक माहिती पाठवू नका.",
    disagreement: "आमच्या दोन्ही AI इंजिनांच्या निष्कर्षांत लक्षणीय फरक आहे; त्यामुळे स्कोअरबाबत अधिक सावध राहा.",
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

    if (safeType === "image") {
      // Single primary AI engine for images
      let primary;
      try {
        primary = await callPrimaryEngine("image", image, safeLanguage);
      } catch (err) {
        console.error("Image AI check failed:", err.message);
        return res.status(503).json({
          error: "Oops! Our AI fell asleep on the job 😴 Please retry.",
          retry: true,
        });
      }

      const finalScore = primary.score;
      const disagreement = false;
      const finalVerdict = scoreToVerdict(finalScore);
      const signals = [];
      const conclusion = conclusionFor(finalScore, disagreement, signals, safeLanguage);
      const id = randomUUID();

      if (process.env.DATABASE_URL) {
        try {
          const sql = neon(process.env.DATABASE_URL);
          await sql`
            INSERT INTO checks (id, type, final_score, disagreement, gemini_score, cloudflare_score, groq_score, created_at)
            VALUES (${id}, ${safeType}, ${finalScore}, ${disagreement}, ${primary.score}, ${null}, ${null}, now())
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
        primaryModel: {
          ...primary,
          provider: "Our Visual AI",
        },
        secondModel: null,
      });
    }

    // Dual AI engines for text
    const tasks = [
      () => callPrimaryEngine("text", String(content), safeLanguage),
      () => callSecondaryTextEngine(String(content), safeLanguage),
    ];
    const checks = await Promise.allSettled(tasks.map((run) => run()));
    const failed = checks.some((c) => c.status === "rejected");
    if (failed) {
      checks.forEach((c, idx) => {
        if (c.status === "rejected") {
          console.error(`Text AI engine ${idx + 1} failed:`, c.reason?.message);
        }
      });
      return res.status(503).json({
        error: "Oops! One of our AI models fell asleep on the job 😴 Please retry.",
        retry: true,
      });
    }

    const primary = checks[0].value;
    const secondModel = checks[1].value;

    const finalScore = Math.round((primary.score + secondModel.score) / 2);
    const disagreement = Math.abs(primary.score - secondModel.score) > 30;
    const finalVerdict = scoreToVerdict(finalScore);
    const signals = runLightweightSignals(content);
    const conclusion = conclusionFor(finalScore, disagreement, signals, safeLanguage);
    const id = randomUUID();

    if (process.env.DATABASE_URL) {
      try {
        const sql = neon(process.env.DATABASE_URL);
        await sql`
          INSERT INTO checks (id, type, final_score, disagreement, gemini_score, cloudflare_score, groq_score, created_at)
          VALUES (${id}, ${safeType}, ${finalScore}, ${disagreement}, ${primary.score}, ${null}, ${secondModel.score}, now())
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
      primaryModel: {
        ...primary,
        provider: "Our AI Engine 1",
      },
      secondModel: {
        ...secondModel,
        provider: "Our AI Engine 2",
      },
    });
  } catch (error) {
    console.error("TrustLens check failed:", error);
    return res.status(503).json({
      error: "Oops! One of our AI models fell asleep on the job 😴 Please retry.",
      retry: true,
    });
  }
};
