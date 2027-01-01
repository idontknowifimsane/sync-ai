const SYNC_SVG = `<svg version="1.1" xmlns="http://w3.org" width="100%" height="100%" viewBox="0,0,56.84741,49.17079"><g transform="translate(-231.58454,-154.11595)"><g fill="none" stroke="#363636" stroke-width="6"><path d="M234.58455,176.49517c0,-7.19844 17.25964,-5.30169 17.25964,-5.30169c0,0 -4.26652,-14.07753 0.84583,-14.07753c5.93624,0 29.15452,16.83973 29.15452,16.83973c0,0 -16.14405,5.0812 -16.14405,11.45575c0,2.51755 13.2396,7.17312 13.35412,8.93391c0.44548,6.84943 -12.56812,5.89621 -22.36136,5.89621c-10.15964,0 -9.43714,0.01919 -8.87444,-6.89341c0.11915,-1.46364 -13.23425,-14.70181 -13.23425,-16.85297z"/></g></g></svg>`;
const ARROW_ICON = `<line x1="12" y1="19" x2="12" y2="5"></line><polyline points="5 12 12 5 19 12"></polyline>`;
const STOP_ICON = `<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"></rect>`;

let chats = JSON.parse(localStorage.getItem("sync_solbat_chats") || "[]");
let userName = localStorage.getItem("sync_solbat_username") || "";
let userPfp = localStorage.getItem("sync_solbat_pfp") || "";
let tempModalPfp = userPfp;
let currentChatId = null;
let pendingUserAttachment = null;
let pendingAdminAttachment = null;

function byId(id) { return document.getElementById(id); }

function getTimeGreeting() {
  const h = new Date().getHours();
  const greet = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return userName ? `${greet}, ${userName}` : greet;
}

function renderAvatarElement(el, pfpData, fallback, checkName = userName) {
  if (!el) return;
  if (pfpData) {
    el.innerHTML = `<img src="${pfpData}" alt="Profile" />`;
  } else if (checkName.toLowerCase().includes("lolbit")) {
    el.innerHTML = `<img src="lolbit.png" style="image-rendering:pixelated;" alt="Lolbit" />`;
  } else {
    el.textContent = fallback;
  }
}

async function updateProfileUI() {
  if (typeof verifyAdminAuth === "function") await verifyAdminAuth();
  const hasLolbit = userName.toLowerCase().includes("lolbit");
  document.body.classList.toggle("lolbit-theme", hasLolbit);

  const display = userName || "Guest";
  byId("sidebar-username").textContent = display;
  renderAvatarElement(byId("sidebar-avatar"), userPfp, display.charAt(0).toUpperCase(), userName);
  const heading = byId("greeting-heading");
  if (heading) heading.textContent = getTimeGreeting();
  if (typeof db !== "undefined" && db) {
    db.ref(`presence/${mySessionId}/name`).set(display);
  }
}

function openNameModal() {
  byId("name-input").value = userName;
  tempModalPfp = userPfp;
  renderAvatarElement(byId("modal-pfp-preview"), tempModalPfp, (userName || "G").charAt(0).toUpperCase(), userName);
  byId("name-modal").classList.add("active");
  byId("name-input").focus();
}

function closeNameModal() { byId("name-modal").classList.remove("active"); }

byId("pfp-file-input").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => compressImage(ev.target.result, 160, (small) => {
    tempModalPfp = small;
    renderAvatarElement(byId("modal-pfp-preview"), tempModalPfp, "L", byId("name-input").value);
  });
  reader.readAsDataURL(file);
  e.target.value = "";
});

function removeCustomPfp() {
  tempModalPfp = "";
  const typedName = byId("name-input").value.trim();
  renderAvatarElement(byId("modal-pfp-preview"), "", (typedName || "G").charAt(0).toUpperCase(), typedName);
}

async function saveUserProfile() {
  userName = byId("name-input").value.trim();
  userPfp = tempModalPfp;
  localStorage.setItem("sync_solbat_username", userName);
  try { localStorage.setItem("sync_solbat_pfp", userPfp); } catch (e) {}
  await updateProfileUI();
  closeNameModal();
}

byId("name-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") saveUserProfile();
  if (e.key === "Escape") closeNameModal();
});

function toggleSidebar() { byId("sidebar").classList.toggle("collapsed"); }

/* Chats & Rendering */
function saveChats() {
  try { localStorage.setItem("sync_solbat_chats", JSON.stringify(chats)); } catch (e) {}
  renderHistoryList();
}

function renderHistoryList() {
  const list = byId("chat-history-list");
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
  if (!isGenerating && !isStreaming) {
    currentChatId = chatId;
    renderHistoryList();
    renderCurrentChat();
  }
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
  const container = byId("chat-container");
  container.innerHTML = "";
  if (chat.messages.length === 0) {
    container.innerHTML = `<div class="empty-state" id="empty-state"><div class="empty-icon">${SYNC_SVG}</div><h1 id="greeting-heading">${escapeHtml(getTimeGreeting())}</h1></div>`;
    return;
  }
  chat.messages.forEach(m => m.role === "user"
    ? appendUserMessageDOM(m.text, m.attachment)
    : appendAIMessageDOM(m.text, m.thoughtSeconds, m.attachment)
  );
  container.scrollTop = container.scrollHeight;
}

function buildAttachmentHtml(att) {
  if (!att) return "";
  if (att.kind === "image") return `<img class="attached-img" src="${att.dataUrl}" alt="${escapeHtml(att.name || 'Image')}" />`;
  return `<a class="file-card" href="${att.dataUrl}" download="${escapeHtml(att.name || 'file.txt')}">📄 <span>${escapeHtml(att.name || 'attachment.txt')}</span></a>`;
}

function appendUserMessageDOM(text, attachment) {
  const empty = byId("empty-state");
  if (empty) empty.remove();
  const msg = document.createElement("div");
  msg.className = "message user";
  if (attachment) {
    const w = document.createElement("div");
    w.innerHTML = buildAttachmentHtml(attachment);
    msg.appendChild(w.firstElementChild);
  }
  if (text) {
    const b = document.createElement("div");
    b.className = "bubble";
    b.textContent = text;
    msg.appendChild(b);
  }
  const container = byId("chat-container");
  container.appendChild(msg);
  container.scrollTop = container.scrollHeight;
}

function buildThoughtHtml(seconds) {
  if (!seconds) return "";
  const label = seconds === 1 ? "Thought for 1 second" : `Thought for ${seconds} seconds`;
  return `<div class="thought-badge" onclick="this.nextElementSibling.classList.toggle('open')"><span>${label}</span><span>⌄</span></div><div class="thought-details">Solbat 1.1 synthesized context and verified output parameters in ${seconds}s.</div>`;
}

function appendAIMessageDOM(text, thoughtSeconds, attachment) {
  const msg = document.createElement("div");
  msg.className = "message ai";
  msg.innerHTML = `<div class="ai-avatar">${SYNC_SVG}</div><div class="ai-body">${buildThoughtHtml(thoughtSeconds)}<div class="content">${formatMarkdownSafe(text)}</div>${buildAttachmentHtml(attachment)}</div>`;
  byId("chat-container").appendChild(msg);
}

/* Attachments */
byId("file-input").addEventListener("change", (e) => {
  processFileUpload(e.target.files[0], (att) => {
    pendingUserAttachment = att;
    byId("user-preview-content").innerHTML = att.kind === "image"
      ? `<img src="${att.dataUrl}" /><button class="remove-img-btn" onclick="clearAttachment()">×</button>`
      : `<span>📄 ${escapeHtml(att.name)}</span><button class="remove-img-btn" onclick="clearAttachment()">×</button>`;
    byId("attachment-preview-area").classList.add("active");
  });
  e.target.value = "";
});

byId("user-input").addEventListener("paste", (e) => {
  if (isServerOffline || isGenerating) return;
  for (const item of (e.clipboardData || e.originalEvent.clipboardData).items) {
    if (item.type.indexOf("image") === 0) {
      processFileUpload(item.getAsFile(), (att) => {
        pendingUserAttachment = att;
        byId("user-preview-content").innerHTML = `<img src="${att.dataUrl}" /><button class="remove-img-btn" onclick="clearAttachment()">×</button>`;
        byId("attachment-preview-area").classList.add("active");
      });
    }
  }
});

function clearAttachment() {
  pendingUserAttachment = null;
  byId("user-preview-content").innerHTML = "";
  byId("attachment-preview-area").classList.remove("active");
}

byId("admin-file-input").addEventListener("change", (e) => {
  processFileUpload(e.target.files[0], (att) => {
    pendingAdminAttachment = att;
    byId("admin-attachment-name").textContent = `Attached: ${att.name}`;
    byId("admin-attachment-bar").style.display = "block";
  });
  e.target.value = "";
});

function clearAdminAttachment() {
  pendingAdminAttachment = null;
  byId("admin-attachment-bar").style.display = "none";
}
