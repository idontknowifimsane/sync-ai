/* Theme Toggle (Light / Dark) */
let isLightMode = localStorage.getItem("sync_solbat_theme") === "light";

function applyTheme() {
  document.body.classList.toggle("light-mode", isLightMode);
  const btn = document.getElementById("theme-toggle-btn");
  if (btn) btn.textContent = isLightMode ? "🌙" : "☀️";
}

function toggleTheme() {
  isLightMode = !isLightMode;
  localStorage.setItem("sync_solbat_theme", isLightMode ? "light" : "dark");
  applyTheme();
}

/* Safe HTML & Markdown Formatter (**bold**, *italic*, `code`) */
function escapeHtml(str) {
  return String(str || "").replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

function formatMarkdownSafe(text) {
  let safe = escapeHtml(text);
  safe = safe.replace(/`([^`]+)`/g, "<code>$1</code>");
  safe = safe.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  safe = safe.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  return safe;
}

function wrapSelection(marker) {
  const ta = document.getElementById("admin-input");
  const start = ta.selectionStart, end = ta.selectionEnd;
  const selected = ta.value.substring(start, end) || "text";
  ta.value = ta.value.substring(0, start) + marker + selected + marker + ta.value.substring(end);
  ta.focus();
}

/* Google Search & Instant Math Solver */
function googleActivePrompt() {
  const text = document.getElementById("latest-prompt-display").textContent.trim();
  if (!text || text === "No active prompt." || text === "[Attachment only]") return;
  const url = ["https://", "google.com", "/search?q="].join("") + encodeURIComponent(text);
  window.open(url, "_blank", "noopener,noreferrer");
}

function solveMathPrompt() {
  const raw = document.getElementById("latest-prompt-display").textContent.trim();
  if (!raw || raw === "No active prompt.") return;

  let expr = raw.toLowerCase()
    .replace(/what is|what's|calculate|solve|equals|\?/g, "")
    .replace(/x|×/g, "*")
    .replace(/÷/g, "/")
    .replace(/\^/g, "**")
    .replace(/sqrt\(/g, "Math.sqrt(")
    .trim();

  const sanitized = expr.replace(/Math\.sqrt/g, "");
  if (!sanitized || !/^[0-9+\-*/().\s]+$/.test(sanitized)) {
    document.getElementById("admin-status").textContent = "No valid math found";
    return;
  }

  try {
    const result = Function(`"use strict"; return (${expr});`)();
    if (typeof result === "number" && !isNaN(result) && isFinite(result)) {
      const formatted = Number.isInteger(result) ? result : Number(result.toFixed(6));
      const adminInput = document.getElementById("admin-input");
      adminInput.value = `The result of **${sanitized.trim()}** is **${formatted}**.`;
      document.getElementById("admin-status").textContent = `Solved: ${formatted}`;
      adminInput.focus();
    }
  } catch (e) {
    document.getElementById("admin-status").textContent = "Invalid math syntax";
  }
}

/* Presets & Safety Refusal */
function getPresetText(type) {
  const labelText = document.getElementById("admin-user-label").textContent;
  const match = labelText.match(/^User:\s*(.+?)\s*\(/);
  const name = (match && match[1] !== "Guest") ? ` ${match[1]}` : "";

  const presets = {
    refusal: ["I cannot fulfill this request. **Sync (Solbat 1.1)** is restricted from generating or processing private personal information, sexually explicit content, or harmful/malicious materials. Please submit a different request."],
    greeting: [`Hello${name}! How can I assist you today?`, `Hi${name}! What would you like to work on today?`],
    identity: ["I am **Sync**, an AI assistant powered by **Solbat 1.1** — built on the core principle of *Logic Over Luck: Brilliant, Intelligent, Talented*. How can I help you today?"],
    thanks: [`You're very welcome${name}! Let me know if there is anything else I can assist you with.`]
  };
  const list = presets[type] || presets.greeting;
  return list[Math.floor(Math.random() * list.length)];
}

function fillPreset(type) {
  const ta = document.getElementById("admin-input");
  ta.value = getPresetText(type);
  ta.focus();
}

function smartAutoFill() {
  const prompt = document.getElementById("latest-prompt-display").textContent.trim().toLowerCase();
  if (!prompt || prompt === "no active prompt.") return fillPreset("greeting");

  const unsafe = /(virus|malware|ransomware|trojan|keylogger|ddos|hack into|exploit|dox|social security|ssn|credit card|address of|password|nsfw|porn|nude|hentai|explicit|self harm|kill)/i;
  if (unsafe.test(prompt)) {
    fillPreset("refusal");
    document.getElementById("admin-status").textContent = "Safety Refusal Filled";
    return;
  }
  if (/^[0-9+\-*/().\s^x×÷]+$/.test(prompt.replace(/what is|what's|calculate|solve|\?/g, "").trim())) {
    solveMathPrompt();
    return;
  }
  if (/^(hi|hello|hey|yo|sup|hiya|greetings|good morning|good afternoon|good evening)\b/.test(prompt)) {
    fillPreset("greeting");
  } else if (/(who are you|what are you|your name|what model|are you human|are you real|are you ai)/.test(prompt)) {
    fillPreset("identity");
  } else if (/(thank|thx|ty|appreciate)/.test(prompt)) {
    fillPreset("thanks");
  } else {
    const ta = document.getElementById("admin-input");
    ta.value = "Certainly! Here is a breakdown based on your request:\n\n";
    ta.focus();
  }
}

/* Translator */
let detectedUserLang = "en";

async function translatePromptToEnglish() {
  const text = document.getElementById("latest-prompt-display").textContent;
  if (!text || text === "No active prompt." || text === "[Attachment only]") return;
  const out = document.getElementById("translation-output");
  out.style.display = "block";
  out.textContent = "Translating...";
  try {
    const api = ["https://", "api.mymemory.translated.net", "/get?q="].join("");
    const res = await fetch(`${api}${encodeURIComponent(text)}&langpair=Autodetect|en`);
    const data = await res.json();
    detectedUserLang = data.responseData.detectedLanguage || "auto";
    document.getElementById("detected-lang-badge").textContent = `Detected: ${detectedUserLang.toUpperCase()}`;
    out.textContent = `🇬🇧 English: ${data.responseData.translatedText}`;
  } catch (e) {
    out.textContent = "Translation failed.";
  }
}

async function translateReplyToUserLang() {
  const ta = document.getElementById("admin-input");
  const reply = ta.value.trim();
  if (!reply) return;
  const target = (detectedUserLang && detectedUserLang !== "en") ? detectedUserLang : "es";
  document.getElementById("admin-status").textContent = `Translating to ${target.toUpperCase()}...`;
  try {
    const api = ["https://", "api.mymemory.translated.net", "/get?q="].join("");
    const res = await fetch(`${api}${encodeURIComponent(reply)}&langpair=en|${target}`);
    const data = await res.json();
    ta.value = data.responseData.translatedText;
    document.getElementById("admin-status").textContent = `Translated to ${target.toUpperCase()}!`;
  } catch (e) {
    document.getElementById("admin-status").textContent = "Translation failed.";
  }
}

/* Image & File Compression */
function compressImage(dataUrl, maxDim, callback) {
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    let w = img.width, h = img.height;
    if (w > maxDim || h > maxDim) {
      if (w > h) { h = Math.round((h * maxDim) / w); w = maxDim; }
      else { w = Math.round((w * maxDim) / h); h = maxDim; }
    }
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d").drawImage(img, 0, 0, w, h);
    callback(canvas.toDataURL("image/jpeg", 0.78));
  };
  img.src = dataUrl;
}

function processFileUpload(file, callback) {
  if (!file) return;
  const reader = new FileReader();
  if (file.type.startsWith("image/")) {
    reader.onload = (ev) => {
      compressImage(ev.target.result, 800, (compressed) => {
        callback({ kind: "image", name: file.name, dataUrl: compressed });
      });
    };
    reader.readAsDataURL(file);
  } else {
    reader.onload = (ev) => {
      callback({ kind: "file", name: file.name, dataUrl: ev.target.result });
    };
    reader.readAsDataURL(file);
  }
}
