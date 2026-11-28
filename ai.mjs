import fsp from "node:fs/promises";
import path from "node:path";

const SYSTEM = `You write Remotion animations as a single TSX file.
Rules:
- Output ONLY code. No markdown fences, no explanation.
- "export default" one React component. Import only from "react" and "remotion".
- Animate with useCurrentFrame, interpolate, spring, Sequence, AbsoluteFill. Never use CSS transitions, CSS animations, setTimeout or random values.
- Read size and timing from useVideoConfig() (width, height, fps, durationInFrames) so it fits any format.
- No external images, fonts, audio or network. Use system fonts and CSS/SVG shapes.
- Make it polished: strong typography, clear motion, smooth easing, a fade-out at the end.`;

const strip = (t) => t.replace(/^```[a-z]*\n?/i, "").replace(/```\s*$/i, "").trim();

export function createAI(dataDir, check) {
  const file = path.join(dataDir, "settings.json");
  let s = { keys: [], model: "gemini-2.5-flash" };
  let idx = 0;
  const cooldown = new Map();

  const load = async () => { try { s = { ...s, ...JSON.parse(await fsp.readFile(file, "utf8")) }; } catch { /* first run */ } };
  const save = async () => { await fsp.mkdir(dataDir, { recursive: true }); await fsp.writeFile(file, JSON.stringify(s), { mode: 0o600 }); };

  const info = () => ({ keys: s.keys.map((k) => "…" + k.slice(-4)), model: s.model });
  const update = async ({ keys, model }) => {
    if (typeof keys === "string") s.keys = [...new Set(keys.split(/[\s,]+/).filter((k) => k.length > 15))];
    if (typeof model === "string" && /^[\w.\-]+$/.test(model)) s.model = model;
    idx = 0; cooldown.clear();
    await save();
  };

  async function call(contents) {
    const n = s.keys.length;
    if (!n) throw new Error("Add a Gemini API key in Settings first.");
    const notes = [];
    for (let i = 0; i < n; i++) {
      const at = (idx + i) % n, key = s.keys[at];
      if ((cooldown.get(key) ?? 0) > Date.now()) { notes.push(`key ${at + 1} cooling down`); continue; }
      try {
        const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${s.model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({ systemInstruction: { parts: [{ text: SYSTEM }] }, contents, generationConfig: { temperature: 0.7 } }),
          signal: AbortSignal.timeout(120_000),
        });
        if (res.ok) {
          const j = await res.json();
          const text = (j.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? "").join("");
          if (!text.trim()) { notes.push(`key ${at + 1}: empty answer`); continue; }
          idx = at;
          return text;
        }
        const ms = res.status === 429 ? 5 * 60_000 : res.status >= 500 ? 30_000 : 24 * 3600_000;
        cooldown.set(key, Date.now() + ms);
        notes.push(`key ${at + 1}: HTTP ${res.status}`);
      } catch (e) {
        cooldown.set(key, Date.now() + 30_000);
        notes.push(`key ${at + 1}: ${e?.message ?? e}`);
      }
    }
    throw new Error("All Gemini keys failed or are out of quota (" + notes.join("; ") + ").");
  }

  async function generate({ prompt, current, size }) {
    const ask = (current ? `Current code:\n${current}\n\nChange request: ` : "Video idea: ") + prompt +
      `\nTarget: ${size.width}x${size.height}, ${size.fps} fps, ${size.seconds} seconds.`;
    const contents = [{ role: "user", parts: [{ text: ask }] }];
    let last = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      const code = strip(await call(contents));
      const r = await check(code);
      if (!r.error) return code;
      last = r.error;
      contents.push({ role: "model", parts: [{ text: code }] },
        { role: "user", parts: [{ text: `That code fails to compile: ${r.error}\nReturn the full corrected code only.` }] });
    }
    throw new Error("The AI code had errors it could not fix: " + last);
  }

  return { load, info, update, generate };
}
