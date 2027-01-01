const DEFAULT_STYLE = {
  colorMode: "dark",
  highContrast: "off",
  preset: "default",
  accent: "default",
  customBg: "",
  customFg: ""
};

let visualStyle = Object.assign({}, DEFAULT_STYLE, JSON.parse(localStorage.getItem("sync_visual_style") || "{}"));

function saveVisualStyle() {
  localStorage.setItem("sync_visual_style", JSON.stringify(visualStyle));
  renderVisualStyle();
}

function openStyleModal() {
  syncLolbitOptions();
  document.getElementById("style-modal").classList.add("active");
}

function closeStyleModal() {
  document.getElementById("style-modal").classList.remove("active");
}

function syncLolbitOptions() {
  const name = (localStorage.getItem("sync_solbat_username") || "").toLowerCase();
  const unlocked = name.includes("lolbit");

  const themeOpt = document.getElementById("lolbit-theme-option");
  const accentOpt = document.getElementById("lolbit-accent-option");
  if (themeOpt) themeOpt.style.display = unlocked ? "block" : "none";
  if (accentOpt) accentOpt.style.display = unlocked ? "block" : "none";

  // Auto-enable Lolbit preset the first time "lolbit" is detected in username
  if (unlocked && !localStorage.getItem("sync_lolbit_auto_applied")) {
    localStorage.setItem("sync_lolbit_auto_applied", "true");
    visualStyle.preset = "lolbit";
    visualStyle.accent = "lolbit";
    visualStyle.customBg = "";
    visualStyle.customFg = "";
    saveVisualStyle();
  } else if (!unlocked && visualStyle.preset === "lolbit") {
    visualStyle.preset = "default";
    visualStyle.accent = "default";
    saveVisualStyle();
  }
}

function setColorMode(mode) {
  visualStyle.colorMode = mode;
  visualStyle.customBg = "";
  visualStyle.customFg = "";
  saveVisualStyle();
}

function setHighContrast(val) {
  visualStyle.highContrast = val;
  saveVisualStyle();
}

function applyThemePreset(preset) {
  visualStyle.preset = preset;
  visualStyle.customBg = "";
  visualStyle.customFg = "";
  if (preset === "lolbit") {
    visualStyle.accent = "lolbit";
  } else if (preset === "midnight") {
    visualStyle.colorMode = "dark";
    visualStyle.customBg = "#000000";
    visualStyle.customFg = "#EDEDED";
  }
  saveVisualStyle();
}

function setAccentColor(accent) {
  visualStyle.accent = accent;
  saveVisualStyle();
}

function setCustomBg(hex) {
  visualStyle.customBg = hex.toUpperCase();
  saveVisualStyle();
}

function setCustomFg(hex) {
  visualStyle.customFg = hex.toUpperCase();
  saveVisualStyle();
}

function resetVisualStyle() {
  visualStyle = Object.assign({}, DEFAULT_STYLE);
  saveVisualStyle();
}

function renderVisualStyle() {
  const body = document.body;
  const sysLight = window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches;
  const effectiveLight = visualStyle.colorMode === "light" || (visualStyle.colorMode === "system" && sysLight);

  body.classList.toggle("light-mode", effectiveLight);
  body.classList.toggle("high-contrast", visualStyle.highContrast === "on");
  body.classList.toggle("lolbit-theme", visualStyle.preset === "lolbit");

  // Accent mapping
  body.setAttribute("data-accent", visualStyle.accent);

  // Custom Background & Foreground overrides
  if (visualStyle.customBg) {
    body.style.setProperty("--bg-main", visualStyle.customBg);
  } else {
    body.style.removeProperty("--bg-main");
  }

  if (visualStyle.customFg) {
    body.style.setProperty("--text-main", visualStyle.customFg);
  } else {
    body.style.removeProperty("--text-main");
  }

  // Update Modal Controls UI
  ["system", "light", "dark"].forEach(m => {
    const btn = document.getElementById(`mode-${m}`);
    if (btn) btn.classList.toggle("active", visualStyle.colorMode === m);
  });

  const contrastSel = document.getElementById("contrast-select");
  if (contrastSel) contrastSel.value = visualStyle.highContrast;

  const presetSel = document.getElementById("theme-preset-select");
  if (presetSel) presetSel.value = visualStyle.preset;

  const accentSel = document.getElementById("accent-select");
  if (accentSel) accentSel.value = visualStyle.accent;

  const computed = getComputedStyle(body);
  const currentBg = (visualStyle.customBg || computed.getPropertyValue("--bg-main").trim() || "#212121").toUpperCase();
  const currentFg = (visualStyle.customFg || computed.getPropertyValue("--text-main").trim() || "#ECECEC").toUpperCase();

  const bgPicker = document.getElementById("bg-color-picker");
  const fgPicker = document.getElementById("fg-color-picker");
  if (bgPicker && /^#[0-9A-F]{6}$/i.test(currentBg)) bgPicker.value = currentBg;
  if (fgPicker && /^#[0-9A-F]{6}$/i.test(currentFg)) fgPicker.value = currentFg;

  const bgLbl = document.getElementById("bg-hex-label");
  const fgLbl = document.getElementById("fg-hex-label");
  if (bgLbl) bgLbl.textContent = currentBg;
  if (fgLbl) fgLbl.textContent = currentFg;
}

if (window.matchMedia) {
  window.matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
    if (visualStyle.colorMode === "system") renderVisualStyle();
  });
}
