// ==========================================
// 1. LIVE FIREBASE CONFIG & SELF-LOADER
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyC4RgcBlOh2GaIlpA2vc_BhmvTtxalzuwQ",
  authDomain: ["sync-solbat", ".firebaseapp.com"].join(""),
  databaseURL: ["https://", "sync-solbat-default-rtdb", ".firebaseio.com"].join(""),
  projectId: "sync-solbat",
  storageBucket: "sync-solbat.firebasestorage.app",
  messagingSenderId: "677253476816",
  appId: "1:677253476816:web:4335de4fc30306a55c89d5",
  measurementId: "G-64SGXCXNNS"
};

let db = null;

function loadExternalScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = resolve;
    s.onerror = reject;
    document.head.appendChild(s);
  });
}

async function initFirebase() {
  try {
    const cdn = ["https://", "gstatic.com", "/firebasejs/10.14.1/"].join("");
    await loadExternalScript(cdn + "firebase-app-compat.js");
    await loadExternalScript(cdn + "firebase-database-compat.js");
    firebase.initializeApp(firebaseConfig);
    db = firebase.database();
    startFirebaseListeners();
  } catch (err) {
    console.error("Firebase failed to load:", err);
  }
}

// ==========================================
// 2. APP CONSTANTS & STATE
// ==========================================
const SYNC_SVG = `<svg version="1.1" xmlns="http://w3.org" width="100%" height="100%" viewBox="0,0,56.84741,49.17079"><g transform="translate(-231.58454,-154.11595)"><g fill="none" stroke="#363636" stroke-width="6"><path d="M234.58455,176.49517c0,-7.19844 17.25964,-5.30169 17.25964,-5.30169c0,0 -4.26652,-14.07753 0.84583,-14.07753c5.93624,0 29.15452,16.83973 29.15452,16.83973c0,0 -16.14405,5.0812 -16.14405,11.45575c0,2.51755 13.2396,7.17312 13.35412,8.93391c0.44548,6.84943 -12.56812,5.89621 -22.36136,5.89621c-10.15964,0 -9.43714,0.01919 -8.87444,-6.89341c0.11915,-1.46364 -13.23425,-14.70181 -13.23425,-16.85297z"/></g></g></svg>`;
const ARROW_ICON = `<line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline>`;
const STOP_ICON = `<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"></rect>`;

// SHA-256 hash of your secret operator key
const ADMIN_KEY_HASH = "f48c17ba5ddcbdbd9594ea0a1d9cb03ca184a92dcf2b616488748f9d9e85506d";

const $ = (id) => document.getElementById(id);

let chats = JSON.parse(localStorage.getItem("sync_solbat_chats") || "[]");
let userName = localStorage.getItem("sync_solbat_username") || "";
let userPfp = localStorage.getItem("sync_solbat_pfp") || "";
let tempModalPfp = userPfp;

let mySessionId = localStorage.getItem("sync_session_id") || ("user_" + Math.random().toString(36).slice(2, 9));
localStorage.setItem("sync_session_id", mySessionId);

let isServerOffline = false;
let isAuthorizedAdmin = false;
let activeTargetSession = null;

let currentChatId = null;
let pendingImageDataUrl = null;
let detectedUserLang = "en";
let isGenerating = false;
let isStreaming = false;
let activeStreamInterval = null;
let activeThinkingEl = null;

// Thought Timer State
let promptStartTime = null;
let liveTimerInterval = null;

/* SHA-256 Auth */
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

async function verifyAdminAuth() {
  if (!userName) {
    isAuthorizedAdmin = false;
    $("admin-panel").classList.remove("active");
    return false;
  }
  const wasAdmin = isAuthorizedAdmin;
  isAuthorizedAdmin = (await sha256(userName)) === ADMIN_KEY_HASH;
  if (!isAuthorizedAdmin) {
    $("admin-panel").classList.remove("active");
  } else if (!wasAdmin && db) {
    attachAdminListener();
  }
  return isAuthorizedAdmin;
}

window.addEventListener("keydown", async (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "l") {
    if (await verifyAdminAuth()) {
      $("admin-panel").classList.toggle("active");
      if (db) attachAdminListener();
    }
  }
});

/* Thought Timer Helpers */
function startThoughtTimer(startTs) {
  promptStartTime = startTs || Date.now();
  if (liveTimerInterval) clearInterval(liveTimerInterval);
  liveTimerInterval = setInterval(() => {
    const secs = Math.max(1, Math.round((Date.now() - promptStartTime) / 1000));
    $("live-thought-timer").textContent = `⏱️ ${secs}s`;
  }, 500);
}

function stopThoughtTimer() {
  if (liveTimerInterval) {
    clearInterval(liveTimerInterval);
    liveTimerInterval = null;
  }
  const elapsed = promptStartTime ? Math.max(1, Math.round((Date.now() - promptStartTime) / 1000)) : 1;
  promptStartTime = null;
  $("live-thought-timer").textContent = `⏱️ 0s`;
  return elapsed;
}

/* Firebase Listeners */
let lastProcessedReplyId = null;
let adminListenerAttached = false;
let lastHandledPromptId = null;

function startFirebaseListeners() {
  if (!db) return;

  db.ref("system/offline").on("value", (snap) => {
    isServerOffline = snap.val() === true;
    applyOfflineStateUI();
  });

  db.ref(`sessions/${mySessionId}/response`).on("value", (snap) => {
    const res = snap.val();
    if (!res || res.id === lastProcessedReplyId) return;
    lastProcessedReplyId = res.id;

    if (res.type === "AI_REPLY") {
      const thoughtSec = res.thoughtSeconds || stopThoughtTimer();
      streamAIResponse(res.text, thoughtSec);
    } else if (res.type === "AI_ERROR") {
      stopThoughtTimer();
      showFakeError();
    }
  });

  if (isAuthorizedAdmin) {
    attachAdminListener();
  }
}

function attachAdminListener() {
  if (adminListenerAttached || !db) return;
  adminListenerAttached = true;

  db.ref("sessions").on("value", (snap) => {
    const sessions = snap.val() || {};
    let newestPrompt = null;

    Object.entries(sessions).forEach(([sessId, data]) => {
      if (data.prompt && data.prompt.status === "waiting") {
        if (!newestPrompt || data.prompt.timestamp > newestPrompt.timestamp) {
          newestPrompt = { sessId, ...data.prompt };
        }
      }
    });

    if (newestPrompt && newestPrompt.id !== lastHandledPromptId && !isStreaming) {
      lastHandledPromptId = newestPrompt.id;
      activeTargetSession = newestPrompt.sessId;
      startThoughtTimer(newestPrompt.timestamp);
      $("admin-user-label").textContent = `User: ${newestPrompt.userName || "Guest"} (${newestPrompt.sessId})`;
      $("admin-status").textContent = "Incoming Prompt!";
      $("admin-status").classList.add("busy");
      updateOperatorMonitor(newestPrompt.text, newestPrompt.image);
      $("admin-input").focus();
    }
  });
}

/* Global Server Offline / Sleep Mode */
function applyOfflineStateUI() {
  const btn = $("server-toggle-btn");
  if (isServerOffline) {
    $("offline-banner").classList.add("active");
    btn.textContent = "🔴 Server: OFFLINE";
    btn.classList.add("offline");
    $("user-input").disabled = true;
    $("attach-btn").disabled = true;
    $("send-btn").disabled = true;
    $("user-input-box").classList.add("locked");
    $("user-input").placeholder = "Sync servers currently offline — check back later.";
    $("admin-status").textContent = "Server Offline (Global)";
    $("admin-status").classList.add("busy");

    if (activeThinkingEl) {
      const target = activeThinkingEl;
      activeThinkingEl = null;
      isGenerating = false;
      target.querySelector(".ai-avatar").classList.remove("thinking");
      target.querySelector(".ai-body").innerHTML = `<div class="error-box"><span>Sync Servers are currently offline for scheduled maintenance. Please check back later.</span></div>`;
    }
  } else {
    $("offline-banner").classList.remove("active");
    btn.textContent = "🟢 Server: ONLINE";
    btn.classList.remove("offline");
    $("send-btn").disabled = false;
    setGenerationLock(isGenerating);
  }
}

function toggleServerOffline() {
  if (!isAuthorizedAdmin || !db) return;
  db.ref("system/offline").set(!isServerOffline);
}

/* Google Search Helper */
function googleActivePrompt() {
  const text = $("latest-prompt-display").textContent.trim();
  if (!text || text === "No active prompt." || text === "[Image attachment]") return;
  const searchUrl = ["https://", "google.com", "/search?q="].join("") + encodeURIComponent(text);
  window.open(searchUrl, "_blank", "noopener,noreferrer");
}

/* Instant Math Solver */
function solveMathPrompt() {
  const raw = $("latest-prompt-display").textContent.trim();
  if (!raw || raw === "No active prompt.") return;

  // Clean natural language math phrases into standard JS math expressions
  let expr = raw.toLowerCase()
    .replace(/what is|what's|calculate|solve|equals|\?/g, "")
    .replace(/x|×/g, "*")
    .replace(/÷/g, "/")
    .replace(/\^/g, "**")
    .replace(/sqrt\(/g, "Math.sqrt(")
    .trim();

  // Strictly allow only safe math characters (digits, operators, parens, Math.sqrt)
  const sanitized = expr.replace(/Math\.sqrt/g, "");
  if (!sanitized || !/^[0-9+\-*/().\s]+$/.test(sanitized)) {
    $("admin-status").textContent = "No valid math expression found";
    return;
  }

  try {
    const result = Function(`"use strict"; return (${expr});`)();
    if (typeof result === "number" && !isNaN(result) && isFinite(result)) {
      const formatted = Number.isInteger(result) ? result : Number(result.toFixed(6));
      $("admin-input").value = `The result of **${sanitized.trim()}** is **${formatted}**.`;
      $("admin-status").textContent = `Solved: ${formatted}`;
      $("admin-input").focus();
    } else {
      $("admin-status").textContent = "Could not evaluate math";
    }
  } catch (e) {
    $("admin-status").textContent = "Invalid math syntax";
  }
}

/* Presets & Safety Refusal */
function getPresetText(type) {
  const labelText = $("admin-user-label").textContent;
  const match = labelText.match(/^User:\s*(.+?)\s*\(/);
  const targetName = (match && match[1] !== "Guest") ? ` ${match[1]}` : "";

  const presets = {
    refusal: [
      "I cannot fulfill this request. Sync (Solbat 1.1) is restricted from generating or processing private personal information, sexually explicit content, or harmful/malicious materials (such as malware or exploits). Please submit a different request.",
      "I'm unable to assist with that. Under Sync's safety guidelines, I cannot handle requests involving private data, explicit content, or dangerous activities. Let me know if there's something else I can help you with!"
    ],
    greeting: [`Hello${targetName}! How can I assist you today?`, `Hi${targetName}! What would you like to work on today?`],
    identity: ["I am Sync, an AI assistant powered by Solbat 1.1. I'm designed to answer questions, brainstorm ideas, and assist with everyday tasks. How can I help you today?"],
    thanks: [`You're very welcome${targetName}! Let me know if there is anything else I can assist you with.`],
    standby: ["Please stand by while I re-index my neural weights and verify that information..."],
    howareyou: [`I'm functioning at optimal capacity, thank you for asking${targetName}! How can I assist you today?`]
  };
  const list = presets[type] || presets.greeting;
  return list[Math.floor(Math.random() * list.length)];
}

function fillPreset(type) {
  $("admin-input").value = getPresetText(type);
  $("admin-input").focus();
}

function smartAutoFill() {
  const prompt = $("latest-prompt-display").textContent.trim().toLowerCase();
  if (!prompt || prompt === "no active prompt.") return fillPreset("greeting");

  const unsafe = /(virus|malware|ransomware|trojan|keylogger|ddos|hack into|exploit|dox|social security|ssn|credit card|address of|password|nsfw|porn|nude|hentai|explicit|self harm|kill)/i;
  if (unsafe.test(prompt)) {
    fillPreset("refusal");
    $("admin-status").textContent = "Safety Refusal Filled";
    $("admin-input").focus();
    return;
  }

  // Auto-detect math questions
  if (/^[0-9+\-*/().\s^x×÷]+$/.test(prompt.replace(/what is|what's|calculate|solve|\?/g, "").trim())) {
    solveMathPrompt();
    return;
  }

  if (/^(hi|hello|hey|yo|sup|hiya|greetings|good morning|good afternoon|good evening)\b/.test(prompt)) {
    fillPreset("greeting");
  } else if (/(how are you|how's it going|hows it going|how r u|what's up|whats up)/.test(prompt)) {
    fillPreset("howareyou");
  } else if (/(who are you|what are you|your name|what model|are you human|are you real|are you ai)/.test(prompt)) {
    fillPreset("identity");
  } else if (/(thank|thx|ty|appreciate)/.test(prompt)) {
    fillPreset("thanks");
  } else {
    $("admin-input").value = `Certainly! Here is a breakdown based on your request:\n\n`;
  }
  $("admin-input").focus();
}

/* Profile, Custom PFP & Greeting */
function getTimeGreeting() {
  const h = new Date().getHours();
  const greet = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return userName ? `${greet}, ${userName}` : greet;
}

function renderAvatarElement(el, pfpData, fallbackLetter) {
  if (pfpData) {
    el.innerHTML = `<img src="${pfpData}" alt="Profile" />`;
  } else {
    el.textContent = fallbackLetter;
  }
}

async function updateProfileUI() {
  await verifyAdminAuth();
  const display = userName || "Guest";
  const initial = display.charAt(0).toUpperCase();
  $("sidebar-username").textContent = display;
  renderAvatarElement($("sidebar-avatar"), userPfp, initial);
  if ($("greeting-heading")) $("greeting-heading").textContent = getTimeGreeting();
}

function openNameModal() {
  $("name-input").value = userName;
  tempModalPfp = userPfp;
  const initial = (userName || "G").charAt(0).toUpperCase();
  renderAvatarElement($("modal-pfp-preview"), tempModalPfp, initial);
  $("name-modal").classList.add("active");
  $("name-input").focus();
}

function closeNameModal() {
  $("name-modal").classList.remove("active");
}

$("pfp-file-input").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    compressImage(ev.target.result, 160, (smallPfp) => {
      tempModalPfp = smallPfp;
      renderAvatarElement($("modal-pfp-preview"), tempModalPfp, "L");
    });
  };
  reader.readAsDataURL(file);
  e.target.value = "";
});

function removeCustomPfp() {
  tempModalPfp = "";
  const initial = ($("name-input").value.trim() || "G").charAt(0).toUpperCase();
  renderAvatarElement($("modal-pfp-preview"), "", initial);
}

async function saveUserProfile() {
  userName = $("name-input").value.trim();
  userPfp = tempModalPfp;
  localStorage.setItem("sync_solbat_username", userName);
  try {
    localStorage.setItem("sync_solbat_pfp", userPfp);
  } catch (e) {
    console.warn("PFP storage limit reached");
  }
  await updateProfileUI();
  closeNameModal();
}

$("name-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") saveUserProfile();
  if (e.key === "Escape") closeNameModal();
});

function toggleSidebar() { $("sidebar").classList.toggle("collapsed"); }

/* Chat History */
function saveChats() {
  try { localStorage.setItem("sync_solbat_chats", JSON.stringify(chats)); } catch (e) {}
  renderHistoryList();
}

function escapeHtml(str) {
  return str.replace(/[&<>"']/g, m => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[m]));
}

function renderHistoryList() {
  const list = $("chat-history-list");
  list.innerHTML = "";
  chats.forEach(chat => {
    const item = document.createElement("div");
    item.className = "history-item" + (chat.id === currentChatId ? " active" : "");
    item.innerHTML = `<span>${escapeHtml(chat.title || "New chat")}</span><span class="delete-chat" onclick="deleteChat(event, '${chat.id}')">✕</span>`;
    item.onclick = () => loadChat(chat.id);
    list.appendChild(item);
  });
}

function startNewChat() {
  if (isGenerating || isStreaming) return;
  currentChatId = "chat_" + Date.now();
  chats.unshift({ id: currentChatId, title: "New chat", messages: [] });
  saveChats();
  renderCurrentChat();
}

function loadChat(chatId) {
  if (isGenerating || isStreaming) return;
  currentChatId = chatId;
  renderHistoryList();
  renderCurrentChat();
}

function deleteChat(e, chatId) {
  e.stopPropagation();
  chats = chats.filter(c => c.id !== chatId);
  if (currentChatId === chatId) currentChatId = chats.length ? chats[0].id : null;
  saveChats();
  if (!currentChatId) startNewChat();
  else renderCurrentChat();
}

function getActiveChat() {
  let chat = chats.find(c => c.id === currentChatId);
  if (!chat) {
    currentChatId = "chat_" + Date.now();
    chat = { id: currentChatId, title: "New chat", messages: [] };
    chats.unshift(chat);
  }
  return chat;
}

function renderCurrentChat() {
  const chat = getActiveChat();
  const container = $("chat-container");
  container.innerHTML = "";
  if (chat.messages.length === 0) {
    container.innerHTML = `<div class="empty-state" id="empty-state"><div class="empty-icon">${SYNC_SVG}</div><h1 id="greeting-heading">${escapeHtml(getTimeGreeting())}</h1></div>`;
    return;
  }
  chat.messages.forEach(m => m.role === "user" ? appendUserMessageDOM(m.text, m.image) : appendAIMessageDOM(m.text, m.thoughtSeconds));
  container.scrollTop = container.scrollHeight;
}

function appendUserMessageDOM(text, imageUrl) {
  if ($("empty-state")) $("empty-state").remove();
  const msg = document.createElement("div");
  msg.className = "message user";
  if (imageUrl) {
    const img = document.createElement("img");
    img.className = "attached-img";
    img.src = imageUrl;
    msg.appendChild(img);
  }
  if (text) {
    const bubble = document.createElement("div");
    bubble.className = "bubble";
    bubble.textContent = text;
    msg.appendChild(bubble);
  }
  $("chat-container").appendChild(msg);
  $("chat-container").scrollTop = $("chat-container").scrollHeight;
}

function buildThoughtHtml(seconds) {
  if (!seconds) return "";
  const label = seconds === 1 ? "Thought for 1 second" : `Thought for ${seconds} seconds`;
  return `
    <div class="thought-badge" onclick="this.nextElementSibling.classList.toggle('open')">
      <span>${label}</span>
      <span>⌄</span>
    </div>
    <div class="thought-details">Solbat 1.1 synthesized context and verified output parameters in ${seconds}s.</div>
  `;
}

function appendAIMessageDOM(text, thoughtSeconds) {
  const msg = document.createElement("div");
  msg.className = "message ai";
  msg.innerHTML = `
    <div class="ai-avatar">${SYNC_SVG}</div>
    <div class="ai-body">
      ${buildThoughtHtml(thoughtSeconds)}
      <div class="content"></div>
    </div>
  `;
  msg.querySelector(".content").textContent = text;
  $("chat-container").appendChild(msg);
}

/* Attachments */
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

$("file-input").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    compressImage(ev.target.result, 800, (compressed) => {
      pendingImageDataUrl = compressed;
      $("preview-img").src = compressed;
      $("attachment-preview-area").classList.add("active");
    });
  };
  reader.readAsDataURL(file);
  e.target.value = "";
});

$("user-input").addEventListener("paste", (e) => {
  if (isServerOffline || isGenerating) return;
  for (const item of (e.clipboardData || e.originalEvent.clipboardData).items) {
    if (item.type.indexOf("image") === 0) {
      const reader = new FileReader();
      reader.onload = (ev) => {
        compressImage(ev.target.result, 800, (compressed) => {
          pendingImageDataUrl = compressed;
          $("preview-img").src = compressed;
          $("attachment-preview-area").classList.add("active");
        });
      };
      reader.readAsDataURL(item.getAsFile());
    }
  }
});

function clearAttachment() {
  pendingImageDataUrl = null;
  $("preview-img").src = "";
  $("attachment-preview-area").classList.remove("active");
}

/* Generation Lock & Streaming */
function setGenerationLock(locked) {
  isGenerating = locked;
  if (isServerOffline) return;
  $("user-input").disabled = locked;
  $("attach-btn").disabled = locked;
  if (locked) {
    $("user-input-box").classList.add("locked");
    $("user-input").placeholder = "Solbat 1.1 is generating...";
    $("send-icon").innerHTML = STOP_ICON;
  } else {
    $("user-input-box").classList.remove("locked");
    $("user-input").placeholder = "Ask Sync";
    $("send-icon").innerHTML = ARROW_ICON;
  }
}

function showThinkingIndicator() {
  if (activeThinkingEl) return;
  const msg = document.createElement("div");
  msg.className = "message ai";
  msg.innerHTML = `<div class="ai-avatar thinking">${SYNC_SVG}</div><div class="ai-body"><div class="content"><span class="thinking-dot"></span></div></div>`;
  $("chat-container").appendChild(msg);
  $("chat-container").scrollTop = $("chat-container").scrollHeight;
  activeThinkingEl = msg;
}

function streamAIResponse(fullText, thoughtSeconds) {
  if (!activeThinkingEl) showThinkingIndicator();
  const target = activeThinkingEl;
  activeThinkingEl = null;

  target.querySelector(".ai-avatar").classList.remove("thinking");
  const body = target.querySelector(".ai-body");
  body.innerHTML = `${buildThoughtHtml(thoughtSeconds)}<div class="content"></div>`;
  const content = body.querySelector(".content");

  isStreaming = true;
  $("admin-send-btn").disabled = true;

  const words = fullText.split(" ");
  let i = 0;
  activeStreamInterval = setInterval(() => {
    if (i < words.length) {
      content.textContent += (i === 0 ? "" : " ") + words[i];
      $("chat-container").scrollTop = $("chat-container").scrollHeight;
      i++;
    } else {
      getActiveChat().messages.push({ role: "ai", text: fullText, thoughtSeconds });
      saveChats();
      finishStreaming();
    }
  }, 45);
}

function finishStreaming(wasStopped = false) {
  if (activeStreamInterval) {
    clearInterval(activeStreamInterval);
    activeStreamInterval = null;
  }
  isStreaming = false;
  $("admin-send-btn").disabled = false;
  if (wasStopped && activeThinkingEl) {
    stopThoughtTimer();
    activeThinkingEl.querySelector(".ai-avatar").classList.remove("thinking");
    activeThinkingEl.querySelector(".ai-body").innerHTML = `<span class="stopped-tag">Generation stopped by user.</span>`;
    activeThinkingEl = null;
  }
  setGenerationLock(false);
}

/* Translator */
async function translatePromptToEnglish() {
  const text = $("latest-prompt-display").textContent;
  if (!text || text === "No active prompt." || text === "[Image attachment]") return;
  const out = $("translation-output");
  out.style.display = "block";
  out.textContent = "Translating...";
  try {
    const api = ["https://", "api.mymemory.translated.net", "/get?q="].join("");
    const res = await fetch(`${api}${encodeURIComponent(text)}&langpair=Autodetect|en`);
    const data = await res.json();
    detectedUserLang = data.responseData.detectedLanguage || "auto";
    $("detected-lang-badge").textContent = `Detected: ${detectedUserLang.toUpperCase()}`;
    out.textContent = `🇬🇧 English: ${data.responseData.translatedText}`;
  } catch (e) {
    out.textContent = "Translation failed.";
  }
}

async function translateReplyToUserLang() {
  const reply = $("admin-input").value.trim();
  if (!reply) return;
  const target = (detectedUserLang && detectedUserLang !== "en") ? detectedUserLang : "es";
  $("admin-status").textContent = `Translating to ${target.toUpperCase()}...`;
  try {
    const api = ["https://", "api.mymemory.translated.net", "/get?q="].join("");
    const res = await fetch(`${api}${encodeURIComponent(reply)}&langpair=en|${target}`);
    const data = await res.json();
    $("admin-input").value = data.responseData.translatedText;
    $("admin-status").textContent = `Translated to ${target.toUpperCase()}!`;
  } catch (e) {
    $("admin-status").textContent = "Translation failed.";
  }
}

function updateOperatorMonitor(text, imageUrl) {
  $("translation-output").style.display = "none";
  $("detected-lang-badge").textContent = "";
  $("latest-prompt-display").textContent = text || "[Image attachment]";
  const img = $("admin-incoming-img");
  if (imageUrl) { img.src = imageUrl; img.style.display = "block"; }
  else { img.style.display = "none"; img.src = ""; }
}

/* Error Maker */
function showFakeError() {
  if (!activeThinkingEl) showThinkingIndicator();
  const target = activeThinkingEl;
  activeThinkingEl = null;
  target.querySelector(".ai-avatar").classList.remove("thinking");

  const errors = [
    "Something went wrong while generating the response. (Error 503: Solbat inference node overloaded)",
    "Network connection lost during token stream. Please try regenerating.",
    "Rate limit exceeded on Solbat-1.1-preview. Please stand by and retry."
  ];
  target.querySelector(".ai-body").innerHTML = `<div class="error-box"><span>${errors[Math.floor(Math.random() * errors.length)]}</span><button class="retry-btn" onclick="retryGeneration(this)">↻ Regenerate</button></div>`;
  $("chat-container").scrollTop = $("chat-container").scrollHeight;
  setGenerationLock(false);
}

function retryGeneration(btn) {
  if (isGenerating || isStreaming || isServerOffline) return;
  btn.closest(".message")?.remove();
  showThinkingIndicator();
  setGenerationLock(true);
  startThoughtTimer(Date.now());
  if (db) {
    db.ref(`sessions/${mySessionId}/prompt`).update({
      id: "retry_" + Date.now(),
      status: "waiting",
      timestamp: Date.now()
    });
  }
}

function triggerFakeError() {
  if (isStreaming || !activeTargetSession || !db) return;
  stopThoughtTimer();
  db.ref(`sessions/${activeTargetSession}/prompt/status`).set("answered");
  db.ref(`sessions/${activeTargetSession}/response`).set({
    id: "err_" + Date.now(),
    type: "AI_ERROR"
  });
  $("admin-status").textContent = "Sent Error!";
  $("admin-status").classList.remove("busy");
}

/* Send Handlers */
function handleUserSendOrStop() {
  if (isServerOffline) return;
  if (isGenerating || isStreaming) {
    finishStreaming(true);
    if (db) db.ref(`sessions/${mySessionId}/prompt/status`).set("stopped");
    return;
  }

  const text = $("user-input").value.trim();
  const img = pendingImageDataUrl;
  if (!text && !img) return;

  const chat = getActiveChat();
  if (chat.messages.length === 0) chat.title = text ? text.slice(0, 32) : "Image prompt";
  chat.messages.push({ role: "user", text, image: img });
  saveChats();

  $("user-input").value = "";
  clearAttachment();
  appendUserMessageDOM(text, img);
  showThinkingIndicator();
  setGenerationLock(true);
  startThoughtTimer(Date.now());

  if (db) {
    db.ref(`sessions/${mySessionId}/prompt`).set({
      id: "msg_" + Date.now(),
      text: text || "",
      image: img || "",
      userName: isAuthorizedAdmin ? "Operator" : (userName || "Guest"),
      status: "waiting",
      timestamp: Date.now()
    });
  }
}

function handleAdminSend() {
  if (isStreaming) return;
  const text = $("admin-input").value.trim();
  if (!text) return;

  const targetSession = activeTargetSession || mySessionId;
  const thoughtSeconds = stopThoughtTimer();
  $("admin-input").value = "";
  $("admin-status").textContent = `Sent (${thoughtSeconds}s thought)!`;
  $("admin-status").classList.remove("busy");

  if (db) {
    db.ref(`sessions/${targetSession}/prompt/status`).set("answered");
    db.ref(`sessions/${targetSession}/response`).set({
      id: "rep_" + Date.now(),
      type: "AI_REPLY",
      text: text,
      thoughtSeconds: thoughtSeconds
    });
  }
}

$("send-btn").addEventListener("click", handleUserSendOrStop);
$("user-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (!isGenerating && !isStreaming && !isServerOffline) handleUserSendOrStop();
  }
});

$("admin-send-btn").addEventListener("click", handleAdminSend);
$("admin-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    handleAdminSend();
  }
});

/* Boot */
updateProfileUI();
if (chats.length > 0) {
  currentChatId = chats[0].id;
  renderHistoryList();
  renderCurrentChat();
} else {
  startNewChat();
}
initFirebase();
