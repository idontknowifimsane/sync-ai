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
const ADMIN_KEY_HASH = "f48c17ba5ddcbdbd9594ea0a1d9cb03ca184a92dcf2b616488748f9d9e85506d";

let mySessionId = localStorage.getItem("sync_session_id") || ("user_" + Math.random().toString(36).slice(2, 9));
localStorage.setItem("sync_session_id", mySessionId);

let isServerOffline = false;
let isAuthorizedAdmin = false;
let activeTargetSession = null;
let isGenerating = false;
let isStreaming = false;
let activeStreamInterval = null;
let activeThinkingEl = null;
let promptStartTime = null;
let liveTimerInterval = null;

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

/* Auth */
async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, "0")).join("");
}

async function verifyAdminAuth() {
  if (!userName) { isAuthorizedAdmin = false; byId("admin-panel").classList.remove("active"); return false; }
  const wasAdmin = isAuthorizedAdmin;
  isAuthorizedAdmin = (await sha256(userName)) === ADMIN_KEY_HASH;
  if (!isAuthorizedAdmin) byId("admin-panel").classList.remove("active");
  else if (!wasAdmin && db) attachAdminListener();
  return isAuthorizedAdmin;
}

window.addEventListener("keydown", async (e) => {
  if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "l") {
    if (await verifyAdminAuth()) {
      byId("admin-panel").classList.toggle("active");
      if (db) attachAdminListener();
    }
  }
});

/* Timer */
function startThoughtTimer(startTs) {
  promptStartTime = startTs || Date.now();
  if (liveTimerInterval) clearInterval(liveTimerInterval);
  liveTimerInterval = setInterval(() => {
    const secs = Math.max(1, Math.round((Date.now() - promptStartTime) / 1000));
    byId("live-thought-timer").textContent = `⏱️ ${secs}s`;
  }, 500);
}

function stopThoughtTimer() {
  if (liveTimerInterval) { clearInterval(liveTimerInterval); liveTimerInterval = null; }
  const elapsed = promptStartTime ? Math.max(1, Math.round((Date.now() - promptStartTime) / 1000)) : 1;
  promptStartTime = null;
  byId("live-thought-timer").textContent = `⏱️ 0s`;
  return elapsed;
}

/* Firebase Listeners & Online Presence */
let lastProcessedReplyId = null;
let adminListenerAttached = false;
let lastHandledPromptId = null;

function startFirebaseListeners() {
  if (!db) return;

  db.ref("system/offline").on("value", (snap) => {
    isServerOffline = snap.val() === true;
    applyOfflineStateUI();
  });

  const myPresenceRef = db.ref(`presence/${mySessionId}`);
  db.ref(".info/connected").on("value", (snap) => {
    if (snap.val() === true) {
      myPresenceRef.onDisconnect().remove();
      myPresenceRef.set({
        name: userName || "Guest",
        joinedAt: firebase.database.ServerValue.TIMESTAMP
      });
    }
  });

  db.ref("presence").on("value", (snap) => {
    const pill = byId("online-count-pill");
    if (pill) pill.textContent = `👥 Online: ${snap.numChildren()}`;
  });

  db.ref(`sessions/${mySessionId}/response`).on("value", (snap) => {
    const res = snap.val();
    if (!res || res.id === lastProcessedReplyId) return;
    lastProcessedReplyId = res.id;
    if (res.type === "AI_REPLY") streamAIResponse(res.text, res.thoughtSeconds || stopThoughtTimer(), res.attachment || null);
    else if (res.type === "AI_ERROR") { stopThoughtTimer(); showFakeError(); }
  });

  if (isAuthorizedAdmin) attachAdminListener();
}

function attachAdminListener() {
  if (adminListenerAttached || !db) return;
  adminListenerAttached = true;
  db.ref("sessions").on("value", (snap) => {
    const sessions = snap.val() || {};
    let newest = null;
    Object.entries(sessions).forEach(([sessId, data]) => {
      if (data.prompt && data.prompt.status === "waiting" && (!newest || data.prompt.timestamp > newest.timestamp)) {
        newest = { sessId, ...data.prompt };
      }
    });
    if (newest && newest.id !== lastHandledPromptId && !isStreaming) {
      lastHandledPromptId = newest.id;
      activeTargetSession = newest.sessId;
      startThoughtTimer(newest.timestamp);
      byId("admin-user-label").textContent = `User: ${newest.userName || "Guest"} (${newest.sessId})`;
      byId("admin-status").textContent = "Incoming Prompt!";
      byId("admin-status").classList.add("busy");
      updateOperatorMonitor(newest.text, newest.attachment || null);
      byId("admin-input").focus();
    }
  });
}

function applyOfflineStateUI() {
  const btn = byId("server-toggle-btn");
  if (isServerOffline) {
    byId("offline-banner").classList.add("active");
    btn.textContent = "🔴 Server: OFFLINE";
    btn.classList.add("offline");
    byId("user-input").disabled = true;
    byId("attach-btn").disabled = true;
    byId("send-btn").disabled = true;
    byId("user-input-box").classList.add("locked");
    byId("user-input").placeholder = "Sync servers currently offline — check back later.";
    byId("admin-status").textContent = "Server Offline";
    byId("admin-status").classList.add("busy");
    if (activeThinkingEl) {
      const target = activeThinkingEl; activeThinkingEl = null; isGenerating = false;
      target.querySelector(".ai-avatar").classList.remove("thinking");
      target.querySelector(".ai-body").innerHTML = `<div class="error-box"><span>Sync Servers are currently offline for scheduled maintenance. Please check back later.</span></div>`;
    }
  } else {
    byId("offline-banner").classList.remove("active");
    btn.textContent = "🟢 Server: ONLINE";
    btn.classList.remove("offline");
    byId("send-btn").disabled = false;
    setGenerationLock(isGenerating);
  }
}

function toggleServerOffline() { if (isAuthorizedAdmin && db) db.ref("system/offline").set(!isServerOffline); }

/* Generation & Streaming */
function setGenerationLock(locked) {
  isGenerating = locked;
  if (isServerOffline) return;
  byId("user-input").disabled = locked;
  byId("attach-btn").disabled = locked;
  if (locked) {
    byId("user-input-box").classList.add("locked");
    byId("user-input").placeholder = "Solbat 1.1 is generating...";
    byId("send-icon").innerHTML = STOP_ICON;
  } else {
    byId("user-input-box").classList.remove("locked");
    byId("user-input").placeholder = "Ask Sync";
    byId("send-icon").innerHTML = ARROW_ICON;
  }
}

function showThinkingIndicator() {
  if (activeThinkingEl) return;
  const msg = document.createElement("div");
  msg.className = "message ai";
  msg.innerHTML = `<div class="ai-avatar thinking">${SYNC_SVG}</div><div class="ai-body"><div class="content"><span class="thinking-dot"></span></div></div>`;
  const container = byId("chat-container");
  container.appendChild(msg);
  container.scrollTop = container.scrollHeight;
  activeThinkingEl = msg;
}

function streamAIResponse(fullText, thoughtSeconds, attachment) {
  if (!activeThinkingEl) showThinkingIndicator();
  const target = activeThinkingEl; activeThinkingEl = null;
  target.querySelector(".ai-avatar").classList.remove("thinking");
  const body = target.querySelector(".ai-body");
  body.innerHTML = `${buildThoughtHtml(thoughtSeconds)}<div class="content"></div>`;
  const content = body.querySelector(".content");

  isStreaming = true;
  byId("admin-send-btn").disabled = true;
  const words = (fullText || "").split(" ");
  let i = 0;
  activeStreamInterval = setInterval(() => {
    if (i < words.length) {
      content.textContent += (i === 0 ? "" : " ") + words[i];
      byId("chat-container").scrollTop = byId("chat-container").scrollHeight;
      i++;
    } else {
      content.innerHTML = formatMarkdownSafe(fullText);
      if (attachment) body.insertAdjacentHTML("beforeend", buildAttachmentHtml(attachment));
      getActiveChat().messages.push({ role: "ai", text: fullText, thoughtSeconds, attachment });
      saveChats();
      finishStreaming();
    }
  }, 45);
}

function finishStreaming(wasStopped = false) {
  if (activeStreamInterval) { clearInterval(activeStreamInterval); activeStreamInterval = null; }
  isStreaming = false;
  byId("admin-send-btn").disabled = false;
  if (wasStopped && activeThinkingEl) {
    stopThoughtTimer();
    activeThinkingEl.querySelector(".ai-avatar").classList.remove("thinking");
    activeThinkingEl.querySelector(".ai-body").innerHTML = `<span class="stopped-tag">Generation stopped by user.</span>`;
    activeThinkingEl = null;
  }
  setGenerationLock(false);
}

function updateOperatorMonitor(text, attachment) {
  byId("translation-output").style.display = "none";
  byId("detected-lang-badge").textContent = "";
  byId("latest-prompt-display").textContent = text || "[Attachment only]";
  const img = byId("admin-incoming-img"), fileBadge = byId("admin-incoming-file-badge");
  img.style.display = "none"; fileBadge.style.display = "none";
  if (attachment) {
    if (attachment.kind === "image") { img.src = attachment.dataUrl; img.style.display = "block"; }
    else { fileBadge.innerHTML = `<a class="file-card" style="padding:5px 10px; font-size:0.78rem;" href="${attachment.dataUrl}" download="${escapeHtml(attachment.name)}">📄 Download ${escapeHtml(attachment.name)}</a>`; fileBadge.style.display = "block"; }
  }
}

/* Errors & Send Handlers */
function showFakeError() {
  if (!activeThinkingEl) showThinkingIndicator();
  const target = activeThinkingEl; activeThinkingEl = null;
  target.querySelector(".ai-avatar").classList.remove("thinking");
  const errors = ["Something went wrong while generating the response. (Error 503: Solbat inference node overloaded)", "Network connection lost during token stream. Please try regenerating."];
  target.querySelector(".ai-body").innerHTML = `<div class="error-box"><span>${errors[Math.floor(Math.random() * errors.length)]}</span><button class="retry-btn" onclick="retryGeneration(this)">↻ Regenerate</button></div>`;
  byId("chat-container").scrollTop = byId("chat-container").scrollHeight;
  setGenerationLock(false);
}

function retryGeneration(btn) {
  if (isGenerating || isStreaming || isServerOffline) return;
  btn.closest(".message")?.remove();
  showThinkingIndicator();
  setGenerationLock(true);
  startThoughtTimer(Date.now());
  if (db) db.ref(`sessions/${mySessionId}/prompt`).update({ id: "retry_" + Date.now(), status: "waiting", timestamp: Date.now() });
}

function triggerFakeError() {
  if (isStreaming || !activeTargetSession || !db) return;
  stopThoughtTimer();
  db.ref(`sessions/${activeTargetSession}/prompt/status`).set("answered");
  db.ref(`sessions/${activeTargetSession}/response`).set({ id: "err_" + Date.now(), type: "AI_ERROR" });
  byId("admin-status").textContent = "Sent Error!";
  byId("admin-status").classList.remove("busy");
}

function handleUserSendOrStop() {
  if (isServerOffline) return;
  if (isGenerating || isStreaming) { finishStreaming(true); if (db) db.ref(`sessions/${mySessionId}/prompt/status`).set("stopped"); return; }
  const text = byId("user-input").value.trim(), att = pendingUserAttachment;
  if (!text && !att) return;
  const chat = getActiveChat();
  if (chat.messages.length === 0) chat.title = text ? text.slice(0, 32) : (att ? att.name : "File prompt");
  chat.messages.push({ role: "user", text, attachment: att });
  saveChats();
  byId("user-input").value = "";
  clearAttachment();
  appendUserMessageDOM(text, att);
  showThinkingIndicator();
  setGenerationLock(true);
  startThoughtTimer(Date.now());
  if (db) db.ref(`sessions/${mySessionId}/prompt`).set({ id: "msg_" + Date.now(), text: text || "", attachment: att || null, userName: isAuthorizedAdmin ? "Operator" : (userName || "Guest"), status: "waiting", timestamp: Date.now() });
}

function handleAdminSend() {
  if (isStreaming) return;
  const text = byId("admin-input").value.trim(), att = pendingAdminAttachment;
  if (!text && !att) return;
  const targetSession = activeTargetSession || mySessionId, thoughtSeconds = stopThoughtTimer();
  byId("admin-input").value = "";
  clearAdminAttachment();
  byId("admin-status").textContent = `Sent (${thoughtSeconds}s thought)!`;
  byId("admin-status").classList.remove("busy");
  if (db) {
    db.ref(`sessions/${targetSession}/prompt/status`).set("answered");
    db.ref(`sessions/${targetSession}/response`).set({ id: "rep_" + Date.now(), type: "AI_REPLY", text, thoughtSeconds, attachment: att || null });
  }
}

byId("send-btn").addEventListener("click", handleUserSendOrStop);
byId("user-input").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!isGenerating && !isStreaming && !isServerOffline) handleUserSendOrStop(); } });
byId("admin-send-btn").addEventListener("click", handleAdminSend);
byId("admin-input").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); handleAdminSend(); } });

/* Boot */
syncLolbitOptions();
renderVisualStyle();
updateProfileUI();
if (chats.length > 0) { currentChatId = chats[0].id; renderHistoryList(); renderCurrentChat(); } else startNewChat();
initFirebase();
