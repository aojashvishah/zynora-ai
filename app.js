import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, onAuthStateChanged, createUserWithEmailAndPassword, signInWithEmailAndPassword, GoogleAuthProvider, signInWithPopup, sendPasswordResetEmail, updateProfile, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, doc, setDoc, getDocs, getDoc, deleteDoc, query, orderBy, limit, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// Existing Firebase project configuration supplied by the owner.
const firebaseConfig = {
  apiKey: "AIzaSyCLs1VuCoH7Iv_YzRIiqtlVldKSGjzA0kE",
  authDomain: "zynora-ai.firebaseapp.com",
  projectId: "zynora-ai",
  storageBucket: "zynora-ai.firebasestorage.app",
  messagingSenderId: "1028285706728",
  appId: "1:1028285706728:web:a6dbe78b156e146ae2745d",
  measurementId: "G-80F3Q6528K"
};

const API_BASE = "https://zynora-ai-eios.onrender.com";
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
const $ = id => document.getElementById(id);
let currentUser = null, messages = [], currentChatId = null, busy = false, authMode = "signin", saveTimer = null;
let recognition = null, voiceOutputEnabled = false;
let pendingFiles = [], allModels = [], manualModelLock = false, wakeRecognition = null, wakeEnabled = false;
const PREF_KEY = "zynora.preferences.v1";
function getPrefs(){try{return JSON.parse(localStorage.getItem(PREF_KEY)||"{}")}catch{return {}}}
function savePrefs(patch){localStorage.setItem(PREF_KEY,JSON.stringify({...getPrefs(),...patch}));}
function detectReplyLanguage(text){if(!$("autoLanguage")?.checked)return "";const latinHindi=/\b(haan|hai|hain|kya|kaise|ka|ki|ke|mera|meri|mujhe|aap|tum|kar|karo|chahiye|nahi|nahin|bhejo|dikhao|batao|wala|wali)\b/i.test(text);const devanagari=/[\u0900-\u097F]/.test(text);if(devanagari)return "Reply in natural Hindi using Devanagari script.";if(latinHindi)return "Reply in natural Hinglish (Hindi mixed with English, written in Latin script).";return "Reply in Indian English.";}
function modelIsVision(id){return /(vision|llama-4|pixtral|gemini|qwen.*vl|molmo|internvl)/i.test(id||"");}
function chooseTaskModel(text,hasImage){
  const t=(text||"").toLowerCase();
  let pattern=null;
  if(hasImage) pattern=/(vision|llama-4|pixtral|gemini|qwen.*vl|molmo|internvl)/i;
  else if(/\\b(code|coding|program|debug|javascript|python|html|css|typescript)\\b/i.test(t)) pattern=/(coder|code|codestral|deepseek-coder|qwen.*coder)/i;
  else if(/\\b(reason|reasoning|think|math|prove|logic|complex)\\b/i.test(t)) pattern=/(reason|thinking|r1|o1|o3|qwq)/i;
  if(!pattern)return null;
  return allModels.find(x=>pattern.test(x.id))?.id||null;
}
function featuredModel(id){return /(llama|gemma|qwen|deepseek|nemotron|mistral|gemini|gpt-oss)/i.test(id||"");}
function applyTheme(mode){const chosen=mode==="system"?(matchMedia("(prefers-color-scheme: light)").matches?"light":"dark"):mode;document.documentElement.dataset.theme=chosen;const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=chosen==="light"?"#f3f6fc":"#070b18";}
function initPreferences(){const p=getPrefs();if(p.provider&&[...$("provider").options].some(o=>o.value===p.provider))$("provider").value=p.provider;$("themeMode").value=p.theme||"dark";applyTheme($("themeMode").value);$("modelMode").value=p.modelMode||"manual";$("modelGroup").value=p.modelGroup||"all";$("autoLanguage").checked=p.autoLanguage!==false;$("notifyDone").checked=p.notifyDone===true;$("wakeWord").checked=false;voiceOutputEnabled=p.voiceOutput===true;$("voiceOutput").textContent=voiceOutputEnabled?"🔊 Voice replies on":"🔇 Voice replies off";$("voiceOutput").setAttribute("aria-pressed",String(voiceOutputEnabled));}


function toast(message, duration=4200) { const el=$("toast"); el.textContent=message; el.classList.add("show"); clearTimeout(el._timer); el._timer=setTimeout(()=>el.classList.remove("show"),duration); }
function setAuthMessage(message, error=true) { $("authMessage").textContent=message; $("authMessage").classList.toggle("success",!error); }
function escapeHtml(value) { return String(value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function safeFormat(value) { let s=escapeHtml(value); s=s.replace(/```([\s\S]*?)```/g,(_,x)=>`<pre><code>${x.trim()}</code></pre>`); s=s.replace(/`([^`]+)`/g,"<code>$1</code>"); s=s.replace(/\*\*(.*?)\*\*/g,"<strong>$1</strong>"); return s; }
function makeId() { return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`; }
function setAuthMode(mode) { authMode=mode; const signup=mode==="signup"; $("authTitle").textContent=signup?"Create your account":"Welcome back"; $("authSubtitle").textContent=signup?"Create your private ZYNORA AI workspace.":"Sign in to continue to your AI workspace."; $("nameLabel").hidden=!signup; $("displayName").hidden=!signup; $("displayName").required=signup; $("password").autocomplete=signup?"new-password":"current-password"; $("authSubmit").textContent=signup?"Create account":"Sign in"; $("forgotPassword").hidden=signup; $("switchText").textContent=signup?"Already have an account?":"New to ZYNORA AI?"; $("switchAuth").textContent=signup?"Sign in":"Create account"; setAuthMessage(""); }
$("switchAuth").addEventListener("click",()=>setAuthMode(authMode==="signin"?"signup":"signin"));
$("authForm").addEventListener("submit",async e=>{e.preventDefault(); const email=$("email").value.trim(), password=$("password").value; const btn=$("authSubmit"); btn.disabled=true; setAuthMessage("Please wait…",false); try { if(authMode==="signup"){const name=$("displayName").value.trim(); if(!name) throw Error("Enter your name."); const cred=await createUserWithEmailAndPassword(auth,email,password); await updateProfile(cred.user,{displayName:name}); showProfile(auth.currentUser||cred.user); } else { await signInWithEmailAndPassword(auth,email,password); } } catch(err){setAuthMessage(authError(err));} finally {btn.disabled=false;} });
$("googleSignIn").addEventListener("click",async()=>{try{setAuthMessage("Opening Google sign-in…",false);await signInWithPopup(auth,googleProvider);}catch(err){setAuthMessage(authError(err));}});
$("forgotPassword").addEventListener("click",async()=>{const email=$("email").value.trim();if(!email){setAuthMessage("Enter your email address first.");return;}try{await sendPasswordResetEmail(auth,email);setAuthMessage("Password reset email sent. Check your inbox.",false);}catch(err){setAuthMessage(authError(err));}});
$("signOut").addEventListener("click",async()=>{if(confirm("Sign out of ZYNORA AI?")) { stopListening(false); if ("speechSynthesis" in window) window.speechSynthesis.cancel(); await signOut(auth); }});
function authError(err){const code=err?.code||"";const map={"auth/email-already-in-use":"This email is already registered.","auth/invalid-email":"Enter a valid email address.","auth/weak-password":"Use a password with at least 6 characters.","auth/invalid-credential":"Email or password is incorrect.","auth/popup-closed-by-user":"Google sign-in was cancelled.","auth/unauthorized-domain":"Add your deployed GitHub Pages hostname to Firebase Authorized domains.","auth/operation-not-allowed":"Enable this sign-in method in Firebase Authentication."};return map[code]||err?.message||"Authentication failed.";}


// Primary navigation keeps the chat canvas uncluttered and moves integrations to their own screen.
function setPage(page) {
  const validPages = new Set(["chat", "connections", "voice", "more"]);
  if (!validPages.has(page)) page = "chat";
  const isChat = page === "chat";
  document.querySelectorAll("[data-page]").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  document.querySelectorAll("[data-page-view]").forEach(section => {
    const active = section.dataset.pageView === page;
    section.hidden = !active;
    section.classList.toggle("active", active);
  });
  $("composerWrap").hidden = !isChat || !currentUser;
  if (page !== "voice") stopListening(false);
  if (page === "chat") setTimeout(() => $("prompt")?.focus({ preventScroll: true }), 80);
}
document.querySelectorAll("[data-page]").forEach(button => button.addEventListener("click", () => setPage(button.dataset.page)));

// Voice Assistant: browser-native speech APIs; voice is opt-in and uses the same chat pipeline.
function speechRecognitionConstructor() {
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}
function updateVoiceControls(listening = false) {
  const button = $("voiceListen");
  if (!button) return;
  button.textContent = listening ? "■ Stop listening" : "🎙 Start listening";
  button.setAttribute("aria-pressed", String(listening));
}
function stopListening(showStatus = true) {
  if (recognition) {
    const active = recognition;
    recognition = null;
    try { active.stop(); } catch (_) {}
  }
  updateVoiceControls(false);
  if (showStatus && $("voiceStatus")) $("voiceStatus").textContent = "Listening stopped.";
}
function startListening() {
  const SpeechRecognitionAPI = speechRecognitionConstructor();
  if (!SpeechRecognitionAPI) {
    toast("Voice input is not supported in this browser. Try an updated Chrome browser.");
    $("voiceStatus").textContent = "Voice input is not supported in this browser.";
    return;
  }
  if (!window.isSecureContext) {
    toast("Microphone access requires HTTPS.");
    $("voiceStatus").textContent = "Open ZYNORA using its HTTPS website.";
    return;
  }
  if (recognition) { stopListening(); return; }
  if (busy) { toast("Wait for the current AI reply to finish."); return; }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  const active = new SpeechRecognitionAPI();
  recognition = active;
  active.lang = $("voiceLanguage").value || "en-IN";
  active.continuous = false;
  active.interimResults = true;
  active.maxAlternatives = 1;
  let finalTranscript = "";
  let transcriptSubmitted = false;
  active.onstart = () => {
    updateVoiceControls(true);
    $("voiceStatus").textContent = "Listening… speak now.";
  };
  active.onresult = event => {
    let interim = "";
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0]?.transcript || "";
      if (event.results[i].isFinal) finalTranscript += transcript + " ";
      else interim += transcript;
    }
    $("voiceStatus").textContent = interim ? "Hearing: " + interim : "Recognizing speech…";
    if (finalTranscript.trim() && !transcriptSubmitted) {
      transcriptSubmitted = true;
      const text = finalTranscript.trim();
      $("prompt").value = text;
      $("voiceStatus").textContent = "Sending your voice message…";
      window.setTimeout(() => {
        setPage("chat");
        if (!busy) $("composer").requestSubmit();
      }, 0);
    }
  };
  active.onerror = event => {
    const messages = {
      "not-allowed": "Microphone permission was blocked. Allow microphone access in browser settings.",
      "no-speech": "No speech detected. Tap Start listening and try again.",
      "audio-capture": "No microphone was found or it is unavailable.",
      "network": "Speech recognition network error. Check your internet connection."
    };
    const message = messages[event.error] || "Voice input error: " + event.error;
    $("voiceStatus").textContent = message;
    if (event.error !== "no-speech") toast(message);
  };
  active.onend = () => {
    if (recognition === active) recognition = null;
    updateVoiceControls(false);
    if (!$("voiceStatus").textContent.startsWith("Sending")) {
      $("voiceStatus").textContent = "Listening stopped.";
    }
  };
  try { active.start(); }
  catch (error) {
    recognition = null;
    updateVoiceControls(false);
    $("voiceStatus").textContent = "Could not start microphone. Try again.";
    toast("Could not start voice input: " + error.message);
  }
}
function speakReply(text) {
  if (!voiceOutputEnabled || !("speechSynthesis" in window) || !text) return;
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = $("voiceLanguage").value;
  utterance.rate = 1;
  utterance.pitch = 1;
  const voices = window.speechSynthesis.getVoices();
  const prefix = utterance.lang.toLowerCase().split("-")[0];
  const preferred = voices.find(voice => voice.lang.toLowerCase() === utterance.lang.toLowerCase())
    || voices.find(voice => voice.lang.toLowerCase().startsWith(prefix));
  if (preferred) utterance.voice = preferred;
  utterance.onerror = () => {
    $("voiceStatus").textContent = "Could not play the spoken reply. Check device sound settings.";
  };
  window.speechSynthesis.speak(utterance);
}
$("chatMic").addEventListener("click",()=>{if(recognition)stopListening();else startListening();});
$("voiceListen").addEventListener("click", () => {
  if (recognition) stopListening();
  else startListening();
});
$("voiceOutput").addEventListener("click", () => {
  voiceOutputEnabled = !voiceOutputEnabled;
  savePrefs({voiceOutput:voiceOutputEnabled});
  $("voiceOutput").textContent = voiceOutputEnabled ? "🔊 Voice replies on" : "🔇 Voice replies off";
  $("voiceOutput").setAttribute("aria-pressed", String(voiceOutputEnabled));
  if (!voiceOutputEnabled && "speechSynthesis" in window) window.speechSynthesis.cancel();
  $("voiceStatus").textContent = voiceOutputEnabled ? "Spoken AI replies enabled." : "Spoken AI replies disabled.";
});
$("voiceLanguage").addEventListener("change", () => {
  if (recognition) stopListening(false);
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  $("voiceStatus").textContent = "Voice language: " + $("voiceLanguage").selectedOptions[0].textContent;
});

onAuthStateChanged(auth, async user => {
  currentUser = user || null;
  if (!user) {
    disableWakeWord(); stopListening(false);
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    $("allowWorkspaceForReply").checked = false;
    $("authScreen").hidden = false; $("appScreen").hidden = true; $("composerWrap").hidden = true;
    messages = []; currentChatId = null; return;
  }
  // Render the workspace immediately; network-bound setup must not hold up the chat UI.
  $("authScreen").hidden = true; $("appScreen").hidden = false; $("composerWrap").hidden = false;
  showProfile(user); setPage("chat"); newChat();
  const startupTasks = [
    loadModels(), checkBackend(), loadHistory(), loadGoogleWorkspaceStatus(),
    loadMcpServers()
  ];
  handleWorkspaceRedirect();
  const results = await Promise.allSettled(startupTasks);
  results.forEach((result, index) => {
    if (result.status === "rejected") console.warn("ZYNORA startup task failed:", index, result.reason);
  });
});
function showProfile(user){const name=user.displayName||user.email?.split("@")[0]||"ZYNORA User";$("welcomeName").textContent=name.split(/\s+/)[0];$("profileName").textContent=name;$("profileEmail").textContent=user.email||"";$("profileFallback").textContent=(name.trim()[0]||"N").toUpperCase();if(user.photoURL){$("profilePhoto").src=user.photoURL;$("profilePhoto").hidden=false;$("profileFallback").hidden=true;$("profilePhoto").onerror=()=>{$("profilePhoto").hidden=true;$("profileFallback").hidden=false;};}else{$("profilePhoto").hidden=true;$("profileFallback").hidden=false;}}
async function authHeaders(){if(!currentUser)throw Error("Please sign in again.");return {"Content-Type":"application/json","Authorization":"Bearer "+await currentUser.getIdToken()};}
async function api(path,options={}){const headers={...(options.headers||{}),...(await authHeaders())};const response=await fetch(API_BASE+path,{...options,headers});const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||`Backend request failed (${response.status})`);return data;}
async function checkBackend(){try{const h=await api("/api/health",{headers:{}});$("status").textContent=h.status==="ok"?"● Backend online · Cloud account connected":"● Backend unavailable";}catch(e){$("status").textContent="● Backend connection issue";toast(e.message);}}
let modelLoadSequence = 0;
async function loadModels(){
  const select=$("model"), provider=$("provider").value, previous=getPrefs().models?.[provider]||"";
  const requestId = ++modelLoadSequence;
  allModels = [];
  // Show the last known model list immediately while the provider wakes up / refreshes.
  try {
    const cached = JSON.parse(localStorage.getItem("zynora.models."+provider)||"[]");
    if (Array.isArray(cached) && cached.some(item=>item?.id)) {
      allModels = cached.filter(item=>item?.id);
      renderModelOptions(previous);
      $("status").textContent = `● ${allModels.length} cached models · refreshing`;
    } else select.innerHTML="<option value=''>Loading models…</option>";
  } catch { select.innerHTML="<option value=''>Loading models…</option>"; }
  try {
    const d=await api("/api/models/"+provider);
    if (requestId !== modelLoadSequence || provider !== $("provider").value) return;
    const fresh=(d.models||[]).filter(x=>x.id);
    if(!fresh.length) throw Error("Provider returned no available models.");
    allModels=fresh;
    try { localStorage.setItem("zynora.models."+provider, JSON.stringify(fresh)); } catch {}
    renderModelOptions(previous);
    $("status").textContent=`● Connected · ${allModels.length} models`;
  } catch(e) {
    if (requestId !== modelLoadSequence || provider !== $("provider").value) return;
    if (!allModels.length) select.innerHTML="<option value=''>Models unavailable · Retry provider</option>";
    $("status").textContent=allModels.length?`● Using ${allModels.length} cached models`:"● Model service unavailable";
    if (!allModels.length) toast(e.message);
  }
}
function renderModelOptions(preferred=""){const select=$("model"),group=$("modelGroup")?.value||"all";let list=allModels.slice();if(group==="featured")list=list.filter(x=>featuredModel(x.id));if(group==="vision")list=list.filter(x=>modelIsVision(x.id));if(group==="free")list=list.filter(x=>/(:free|free)/i.test(x.id));if(!list.length)list=allModels.slice();select.replaceChildren();list.sort((a,b)=>a.id.localeCompare(b.id)).forEach(item=>{const o=document.createElement("option");o.value=item.id;o.textContent=(featuredModel(item.id)?"★ ":"")+(modelIsVision(item.id)?"◉ Vision · ":"")+(item.name||item.id);select.append(o);});const chosen=list.some(x=>x.id===preferred)?preferred:(list.some(x=>x.id===select.value)?select.value:list[0]?.id);if(chosen)select.value=chosen;savePrefs({models:{...(getPrefs().models||{}),[$("provider").value]:select.value}});}
$("provider").addEventListener("change",async()=>{savePrefs({provider:$("provider").value});await loadModels();});
$("model").addEventListener("change",()=>savePrefs({models:{...(getPrefs().models||{}),[$("provider").value]:$("model").value}}));
$("modelGroup").addEventListener("change",()=>{savePrefs({modelGroup:$("modelGroup").value});renderModelOptions(getPrefs().models?.[$("provider").value]||"");});
$("modelMode").addEventListener("change",()=>savePrefs({modelMode:$("modelMode").value}));
$("themeMode").addEventListener("change",()=>{savePrefs({theme:$("themeMode").value});applyTheme($("themeMode").value);});
const systemThemeQuery=window.matchMedia("(prefers-color-scheme: light)");
systemThemeQuery.addEventListener?.("change",()=>{if($("themeMode").value==="system")applyTheme("system");});
$("autoLanguage").addEventListener("change",()=>savePrefs({autoLanguage:$("autoLanguage").checked}));
$("notifyDone").addEventListener("change",async()=>{if($("notifyDone").checked&&"Notification" in window){const permission=await Notification.requestPermission();if(permission!=="granted"){$("notifyDone").checked=false;toast("Allow notifications in browser settings to enable alerts.");return;}}savePrefs({notifyDone:$("notifyDone").checked});});


// Google Workspace OAuth connection controls. OAuth tokens never enter the browser.
async function loadGoogleWorkspaceStatus() {
  const statusIds = { gmail: "gmailStatus", calendar: "calendarStatus", drive: "driveStatus" };
  try {
    const status = await api("/api/google/status");
    const connected = !!status.connected;
    const services = status.services || {};
    const healthyCount = Object.values(services).filter(item => item && item.ok).length;
    const apiCount = Object.keys(statusIds).length;
    $("workspaceBadge").textContent = !connected ? "Not connected" : healthyCount === apiCount ? "Connected · Ready" : `Account connected · ${healthyCount}/${apiCount} ready`;
    $("workspaceBadge").classList.toggle("connected", connected && healthyCount === apiCount);
    $("navConnectionDot").hidden = !connected;
    $("workspaceStatus").textContent = !connected
      ? "Your Google account is not connected."
      : healthyCount === apiCount ? "Google account connected. Gmail, Calendar and Drive APIs are responding."
      : `Google account connected, but ${apiCount - healthyCount} service API(s) need attention.`;
    $("googleConnect").hidden = connected;
    $("googleDisconnect").hidden = !connected;
    for (const [service, id] of Object.entries(statusIds)) {
      const node = $(id), item = services[service];
      if (!node) continue;
      node.classList.toggle("ok", !!item?.ok);
      node.classList.toggle("error", !!item && !item.ok);
      node.classList.toggle("pending", !item);
      node.textContent = !connected ? "Not connected" : item?.ok ? "API ready · Access verified" : (item?.message || "API check failed");
    }
    return status;
  } catch (error) {
    $("workspaceStatus").textContent = "Could not check Google connection. " + error.message;
    for (const id of Object.values(statusIds)) { const node = $(id); if (node) { node.className = "service-health error"; node.textContent = "Status check failed"; } }
  }
}
function handleWorkspaceRedirect() {
  const params = new URLSearchParams(window.location.search);
  const result = params.get("workspace");
  if (!result) return;
  if (result === "connected") toast("Google Workspace connected with read-only access.");
  else if (result === "error") toast("Google connection was not completed. Check OAuth setup and try again.");
  params.delete("workspace");
  const query = params.toString();
  history.replaceState({}, "", window.location.pathname + (query ? "?" + query : "") + window.location.hash);
  loadGoogleWorkspaceStatus();
  refreshWorkspaceTools();
}
$("googleConnect").addEventListener("click", async () => {
  const button = $("googleConnect");
  button.disabled = true;
  button.textContent = "Connecting…";
  try {
    const result = await api("/api/google/oauth/start", { method: "POST", body: "{}" });
    if (!result.url || !result.url.startsWith("https://accounts.google.com/")) throw Error("Google returned an invalid authorization URL.");
    window.location.assign(result.url);
  } catch (error) {
    toast(error.message);
    button.disabled = false;
    button.textContent = "Connect Google account";
  }
});
$("googleDisconnect").addEventListener("click", async () => {
  if (!confirm("Disconnect Google Workspace from ZYNORA AI?")) return;
  const button = $("googleDisconnect");
  button.disabled = true;
  try {
    await api("/api/google/disconnect", { method: "DELETE" });
    toast("Google Workspace disconnected.");
    await loadGoogleWorkspaceStatus();
  } catch (error) { toast(error.message); }
  finally { button.disabled = false; }
});

// Workspace tool discovery, permission toggles, and safe read-only execution.
function renderToolCards(container, items, kind) {
  container.replaceChildren();
  if (!items?.length) { container.textContent = "No results found."; return; }
  for (const item of items) {
    const card = document.createElement("article"); card.className = "tool-result-card";
    const title = document.createElement("b");
    title.textContent = item.subject || item.summary || item.name || "Workspace item";
    card.append(title);
    const lines = kind === "gmail"
      ? [`From: ${item.from || "Unknown"}`, `Date: ${item.date || ""}`, item.snippet || "", `Message ID: ${item.id || ""}`]
      : kind === "calendar"
        ? [`Start: ${item.start || ""}`, `End: ${item.end || ""}`, item.location || "", item.description || ""]
        : [`Type: ${item.mimeType || "File"}`, `Modified: ${item.modifiedTime || ""}`, `File ID: ${item.id || ""}`];
    for (const line of lines.filter(Boolean)) { const p = document.createElement("p"); p.textContent = line; card.append(p); }
    if (kind === "gmail" && item.id) { const btn = document.createElement("button"); btn.type = "button"; btn.className = "tool-inline-button"; btn.textContent = "Read message"; btn.addEventListener("click", () => readGmailMessage(item.id)); card.append(btn); }
    if (kind === "drive" && item.id && (item.mimeType === "application/vnd.google-apps.document" || item.mimeType === "text/plain")) { const btn = document.createElement("button"); btn.type = "button"; btn.className = "tool-inline-button"; btn.textContent = "Preview text"; btn.addEventListener("click", () => previewDriveFile(item.id)); card.append(btn); }
    container.append(card);
  }
}
async function runWorkspaceTool(tool, args, target, kind) {
  if (!currentUser) { toast("Sign in to use Workspace tools."); return; }
  target.textContent = "Working…";
  try {
    const response = await api("/api/workspace/execute", { method: "POST", body: JSON.stringify({ tool, arguments: args }) });
    const result = response.result || {};
    if (kind === "gmail") renderToolCards(target, result.messages || [], "gmail");
    else if (kind === "calendar") renderToolCards(target, result.events || [], "calendar");
    else if (kind === "drive") renderToolCards(target, result.files || [], "drive");
    if (kind === "message") {
      target.replaceChildren();
      const heading = document.createElement("b"); heading.textContent = result.subject || result.file?.name || "Preview"; target.append(heading);
      const meta = document.createElement("p"); meta.textContent = [result.from, result.date].filter(Boolean).join(" · "); target.append(meta);
      const body = document.createElement("pre"); body.textContent = result.text || result.snippet || "No plain-text content available."; target.append(body);
    }
  } catch (error) { target.textContent = "Error: " + error.message; toast(error.message); }
}
function readGmailMessage(messageId) { runWorkspaceTool("gmail.get", { messageId }, $("gmailResults"), "message"); }
function previewDriveFile(fileId) { runWorkspaceTool("drive.preview", { fileId }, $("driveResults"), "message"); }
async function refreshWorkspaceTools() {
  try {
    const [discovery, permissions] = await Promise.all([api("/api/workspace/tools"), api("/api/google/permissions")]);
    const services = permissions.services || {};
    $("permGmail").checked = services.gmail !== false;
    $("permCalendar").checked = services.calendar !== false;
    $("permDrive").checked = services.drive !== false;
    const ready = discovery.connected;
    const health = await api("/api/google/status");
    ["gmail","calendar","drive"].forEach(service => {
      const enabled = ready && services[service] !== false && health.services?.[service]?.ok === true;
      const box = $(service === "gmail" ? "permGmail" : service === "calendar" ? "permCalendar" : "permDrive");
      box.disabled = !ready || health.services?.[service]?.ok !== true;
      document.querySelectorAll(`[data-tool-tab="${service}"]`).forEach(button => button.disabled = !enabled);
    });
    const anyReady = ["gmail","calendar","drive"].some(service => services[service] !== false && health.services?.[service]?.ok === true);
    let mcpAvailable=false;try{const m=await api("/api/mcp/servers");mcpAvailable=(m.servers||[]).some(server=>(server.tools||[]).some(tool=>tool.aiEnabled===true&&tool.readOnly===true));}catch(_){}
    $("allowWorkspaceForReply").disabled = (!ready || !anyReady) && !mcpAvailable;
    if (!ready) ["gmailResults","calendarResults","driveResults"].forEach(id => $(id).textContent = "Connect your Google account first.");
  } catch (error) { ["gmailResults","calendarResults","driveResults"].forEach(id => $(id).textContent = "Workspace tools unavailable: " + error.message); }
}
document.querySelectorAll("[data-tool-tab]").forEach(button => button.addEventListener("click", () => {
  document.querySelectorAll("[data-tool-tab]").forEach(x => x.classList.toggle("active", x === button));
  document.querySelectorAll("[data-tool-pane]").forEach(x => x.hidden = x.dataset.toolPane !== button.dataset.toolTab);
}));
$("gmailSearchForm").addEventListener("submit", event => { event.preventDefault(); runWorkspaceTool("gmail.search", { query: $("gmailQuery").value.trim(), maxResults: 8 }, $("gmailResults"), "gmail"); });
$("loadCalendar").addEventListener("click", () => runWorkspaceTool("calendar.list", { days: Number($("calendarDays").value), maxResults: 20 }, $("calendarResults"), "calendar"));
$("driveSearchForm").addEventListener("submit", event => { event.preventDefault(); runWorkspaceTool("drive.search", { query: $("driveQuery").value.trim(), maxResults: 12 }, $("driveResults"), "drive"); });
$("saveWorkspacePermissions").addEventListener("click", async () => {
  const button = $("saveWorkspacePermissions"); button.disabled = true;
  try {
    await api("/api/google/permissions", { method: "PUT", body: JSON.stringify({ services: { gmail: $("permGmail").checked, calendar: $("permCalendar").checked, drive: $("permDrive").checked } }) });
    toast("Workspace permissions saved."); await refreshWorkspaceTools();
  } catch (error) { toast(error.message); } finally { button.disabled = false; }
});
$("refreshWorkspaceTools").addEventListener("click", refreshWorkspaceTools);
["permGmail", "permCalendar", "permDrive"].forEach(id => $(id).addEventListener("change", async () => {
  if (!currentUser) return;
  const button = $("saveWorkspacePermissions");
  button.disabled = true;
  try {
    await api("/api/google/permissions", { method: "PUT", body: JSON.stringify({ services: { gmail: $("permGmail").checked, calendar: $("permCalendar").checked, drive: $("permDrive").checked } }) });
    toast("Permission updated.");
    await refreshWorkspaceTools();
  } catch (error) {
    toast(error.message);
    await refreshWorkspaceTools();
  } finally { button.disabled = false; }
}));


// External MCP connection manager. Tool execution is confirmation-gated; AI access
// is available only for tools the account owner explicitly marks read-only.
function renderMcpServers(servers=[]){const host=$('mcpServerList');host.replaceChildren();if(!servers.length){host.textContent='No external MCP servers connected yet.';return;}for(const server of servers){const card=document.createElement('article');card.className='mcp-server-card';const head=document.createElement('div');head.className='mcp-server-head';const title=document.createElement('b');title.textContent=server.name;const state=document.createElement('span');state.className='mcp-state'+(server.connected?' ok':'');state.textContent=server.connected?'Connected':'Unavailable';head.append(title,state);card.append(head);const url=document.createElement('p');url.className='mcp-url';url.textContent=server.url;card.append(url);const tools=document.createElement('div');tools.className='mcp-tool-list';for(const tool of server.tools||[]){const row=document.createElement('div');row.className='mcp-tool-row';const info=document.createElement('div');info.className='mcp-tool-info';const nm=document.createElement('b');nm.textContent=tool.name;const desc=document.createElement('small');desc.textContent=tool.description||'No description provided';info.append(nm,desc);const controls=document.createElement('div');controls.className='mcp-tool-controls';const readLabel=document.createElement('label');const read=document.createElement('input');read.type='checkbox';read.checked=tool.readOnly===true;read.setAttribute('aria-label','I confirm this tool is read-only');readLabel.append(read,document.createTextNode(' Read-only'));const aiLabel=document.createElement('label');const ai=document.createElement('input');ai.type='checkbox';ai.checked=tool.aiEnabled===true;ai.disabled=!read.checked;ai.setAttribute('aria-label','Allow AI to use this tool');aiLabel.append(ai,document.createTextNode(' Allow AI'));const save=document.createElement('button');save.type='button';save.className='small-action';save.textContent='Save';save.addEventListener('click',async()=>{save.disabled=true;try{await api(`/api/mcp/servers/${encodeURIComponent(server.id)}/tools`,{method:'PATCH',body:JSON.stringify({name:tool.name,readOnly:read.checked,aiEnabled:ai.checked})});toast('Tool permission saved.');await loadMcpServers();}catch(e){toast(e.message);}finally{save.disabled=false;}});read.addEventListener('change',()=>{ai.disabled=!read.checked;if(!read.checked)ai.checked=false;});controls.append(readLabel,aiLabel,save);row.append(info,controls);tools.append(row);
const callBox=document.createElement('details');callBox.className='mcp-call-box';const summary=document.createElement('summary');summary.textContent='Run tool manually';const args=document.createElement('textarea');args.rows=3;args.placeholder='Tool arguments as JSON';args.value='{}';const run=document.createElement('button');run.type='button';run.className='small-action';run.textContent='Review & run';const output=document.createElement('pre');output.hidden=true;run.addEventListener('click',async()=>{let parsed;try{parsed=JSON.parse(args.value||'{}');}catch{toast('Arguments must be valid JSON.');return;}if(!confirm(`Run external MCP tool ${tool.name}? This server may perform actions beyond ZYNORA control. Continue only if you trust it.`))return;run.disabled=true;output.hidden=false;output.textContent='Executing…';try{const result=await api(`/api/mcp/servers/${encodeURIComponent(server.id)}/call`,{method:'POST',body:JSON.stringify({name:tool.name,arguments:parsed,confirm:true})});output.textContent=JSON.stringify(result.result,null,2);}catch(e){output.textContent='Error: '+e.message;}finally{run.disabled=false;}});callBox.append(summary,args,run,output);tools.append(callBox);
}card.append(tools);const actions=document.createElement('div');actions.className='mcp-server-actions';const refresh=document.createElement('button');refresh.type='button';refresh.className='small-action';refresh.textContent='Refresh tools';refresh.addEventListener('click',async()=>{refresh.disabled=true;try{await api(`/api/mcp/servers/${encodeURIComponent(server.id)}/refresh`,{method:'POST',body:'{}'});toast('MCP tools refreshed.');await loadMcpServers();}catch(e){toast(e.message);}finally{refresh.disabled=false;}});const remove=document.createElement('button');remove.type='button';remove.className='small-action danger';remove.textContent='Disconnect';remove.addEventListener('click',async()=>{if(!confirm(`Remove MCP server ${server.name}?`))return;try{await api(`/api/mcp/servers/${encodeURIComponent(server.id)}`,{method:'DELETE'});toast('MCP server removed.');await loadMcpServers();}catch(e){toast(e.message);}});actions.append(refresh,remove);card.append(actions);host.append(card);}}
async function loadMcpServers(){if(!currentUser)return;const host=$('mcpServerList');host.textContent='Loading MCP connections…';try{const data=await api('/api/mcp/servers');renderMcpServers(data.servers||[]);if(typeof refreshWorkspaceTools==='function')await refreshWorkspaceTools();}catch(e){host.textContent='MCP manager unavailable: '+e.message;}}
$('mcpConnectForm').addEventListener('submit',async e=>{e.preventDefault();const btn=$('mcpConnectButton');btn.disabled=true;btn.textContent='Connecting…';try{const data=await api('/api/mcp/servers',{method:'POST',body:JSON.stringify({name:$('mcpName').value.trim(),url:$('mcpUrl').value.trim(),token:$('mcpToken').value})});$('mcpToken').value='';$('mcpConnectForm').reset();toast(`Connected. Discovered ${(data.tools||[]).length} tools; all are disabled by default.`);await loadMcpServers();}catch(err){toast(err.message);}finally{btn.disabled=false;btn.textContent='Connect & discover tools';}});
$('refreshMcpServers').addEventListener('click',loadMcpServers);

// Attachments: image vision requests and local PDF text extraction. Files are not persisted in Firestore.
async function extractPdfText(file){const lib=await import("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.min.mjs");lib.GlobalWorkerOptions.workerSrc="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.4.168/pdf.worker.min.mjs";const pdf=await lib.getDocument({data:await file.arrayBuffer()}).promise;let out="";for(let n=1;n<=Math.min(pdf.numPages,20);n++){const page=await pdf.getPage(n),content=await page.getTextContent();out+=content.items.map(x=>x.str).join(" ")+"\n";}return out.slice(0,24000);}
function renderAttachments(){const host=$("attachmentPreview");host.replaceChildren();pendingFiles.forEach((item,index)=>{const chip=document.createElement("span");chip.className="attachment-chip";chip.textContent=item.file.name;const remove=document.createElement("button");remove.type="button";remove.textContent="×";remove.setAttribute("aria-label","Remove "+item.file.name);remove.addEventListener("click",()=>{pendingFiles.splice(index,1);renderAttachments();});chip.append(remove);host.append(chip);});}
async function addFiles(fileList){for(const file of Array.from(fileList||[])){if(pendingFiles.length>=5){toast("Attach up to five files per message.");break;}if(file.size>3*1024*1024){toast(file.name+" is over the 3 MB per-file limit.");continue;}if(pendingFiles.reduce((n,x)=>n+x.file.size,0)+file.size>6*1024*1024){toast("Keep total attachments under 6 MB per message.");break;}try{if(file.type.startsWith("image/")){const data=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(file);});pendingFiles.push({file,type:"image",data});}else if(file.type==="application/pdf"||/\.(txt|md|csv)$/i.test(file.name)){const content=file.type==="application/pdf"?await extractPdfText(file):await file.text();pendingFiles.push({file,type:"text",content:content.slice(0,24000)});}else toast("Unsupported file: "+file.name);}catch(e){toast("Could not read "+file.name+": "+e.message);}}renderAttachments();}
$("attachFile").addEventListener("click",()=>$("fileInput").click());$("cameraButton").addEventListener("click",()=>$("cameraInput").click());$("fileInput").addEventListener("change",e=>{addFiles(e.target.files);e.target.value="";});$("cameraInput").addEventListener("change",e=>{addFiles(e.target.files);e.target.value="";});
function notifyTaskComplete(){if(!$("notifyDone")?.checked||!document.hidden||!("Notification" in window)||Notification.permission!=="granted")return;const title="ZYNORA AI · Task complete",options={body:"Your response is ready. Return to ZYNORA AI to view it.",tag:"zynora-task-complete"};if(navigator.serviceWorker?.controller)navigator.serviceWorker.ready.then(reg=>reg.showNotification(title,options)).catch(()=>new Notification(title,options));else new Notification(title,options);}
function enableWakeWord(){if(wakeRecognition)return;const C=speechRecognitionConstructor();if(!C){toast("Wake-word detection is unavailable in this browser.");$("wakeWord").checked=false;return;}if(!window.isSecureContext){toast("Wake-word mode requires HTTPS.");$("wakeWord").checked=false;return;}const r=new C();wakeRecognition=r;r.lang="en-IN";r.continuous=true;r.interimResults=true;r.onresult=e=>{let heard="";for(let i=e.resultIndex;i<e.results.length;i++)heard+=e.results[i][0]?.transcript||"";if(/\bhey\s+zynora\b/i.test(heard)){$("wakeWord").checked=false;disableWakeWord();setPage("chat");startListening();}};r.onerror=()=>{wakeRecognition=null;if($("wakeWord").checked)setTimeout(enableWakeWord,1800);};r.onend=()=>{wakeRecognition=null;if($("wakeWord").checked&&!document.hidden)setTimeout(enableWakeWord,800);};try{r.start();}catch{wakeRecognition=null;toast("Could not start wake-word listening.");}}
function disableWakeWord(){if(wakeRecognition){const r=wakeRecognition;wakeRecognition=null;try{r.stop();}catch{}}}
$("wakeWord").addEventListener("change",()=>{wakeEnabled=$("wakeWord").checked;if(wakeEnabled){if(document.hidden){$("wakeWord").checked=false;toast("Keep ZYNORA open and visible for wake-word listening.");return;}enableWakeWord();toast("Hey Zynora listening while this page stays open.");}else disableWakeWord();});document.addEventListener("visibilitychange",()=>{if(document.hidden){disableWakeWord();}else if($("wakeWord")?.checked)enableWakeWord();});
function newChat(){if(busy)return;messages=[];currentChatId=makeId();$("chat").replaceChildren();$("welcome").hidden=false;$("prompt").value="";document.querySelectorAll(".history-item").forEach(x=>x.classList.remove("active"));}
$("newChat").addEventListener("click",newChat);
$("clear").addEventListener("click",()=>{if(busy)return;newChat();});
function addMessage(role,text,meta="",attachments=[]){ $("welcome").hidden=true;const row=document.createElement("div");row.className="message "+role;const av=document.createElement("div");av.className="avatar";av.textContent=role==="user"?(currentUser?.displayName?.[0]||"Y").toUpperCase():"✦";const bubble=document.createElement("div");bubble.className="bubble";bubble.innerHTML=safeFormat(text);for(const attachment of attachments){if(attachment.type==="image"&&attachment.data){const image=document.createElement("img");image.className="message-attachment";image.src=attachment.data;image.alt=attachment.file.name||"Attached image";bubble.append(image);}else if(attachment.type==="text"){const label=document.createElement("div");label.className="meta";label.textContent="Attached: "+(attachment.file?.name||"document");bubble.append(label);}}if(meta){const m=document.createElement("div");m.className="meta";m.textContent=meta;bubble.append(m);}row.append(av,bubble);$("chat").append(row);window.scrollTo({top:document.body.scrollHeight,behavior:"smooth"});return row;}
function scheduleSave(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>saveCurrentChat().catch(e=>toast("Cloud save failed: "+e.message)),700);}
let chatSaveQueue = Promise.resolve();
function saveCurrentChat(){
  if(!currentUser||!currentChatId||!messages.length) return Promise.resolve();
  const user=currentUser, chatId=currentChatId, snapshot=messages.slice(-80).map(item=>({...item}));
  const first=snapshot.find(m=>m.role==="user")?.content||"New conversation";
  const title=first.replace(/\s+/g," ").slice(0,58)||"New conversation";
  const provider=$("provider").value, model=$("model").value;
  chatSaveQueue=chatSaveQueue.catch(()=>{}).then(async()=>{
    await setDoc(doc(db,"users",user.uid,"chats",chatId),{
      title,messages:snapshot,provider,model,updatedAt:serverTimestamp(),createdAt:serverTimestamp()
    },{merge:true});
    loadHistory(chatId).catch(error=>console.warn("Chat history refresh failed:",error));
  });
  return chatSaveQueue;
}
async function loadHistory(activeId=null){if(!currentUser)return;const list=$("historyList");list.innerHTML="<p class='empty-history'>Loading your chats…</p>";try{const q=query(collection(db,"users",currentUser.uid,"chats"),orderBy("updatedAt","desc"),limit(50));const snap=await getDocs(q);list.replaceChildren();if(snap.empty){list.innerHTML="<p class='empty-history'>Your conversations will appear here.</p>";return;}snap.forEach(item=>{const data=item.data();const wrap=document.createElement("div");wrap.className="history-row";const open=document.createElement("button");open.className="history-item"+(item.id===activeId?" active":"");open.textContent=data.title||"New conversation";open.title=data.title||"New conversation";open.addEventListener("click",()=>openChat(item.id));const del=document.createElement("button");del.className="delete-chat";del.type="button";del.textContent="×";del.title="Delete conversation";del.addEventListener("click",async()=>{if(!confirm("Delete this cloud conversation?"))return;try{await deleteDoc(doc(db,"users",currentUser.uid,"chats",item.id));if(currentChatId===item.id)newChat();await loadHistory(currentChatId);}catch(e){toast(e.message);}});wrap.append(open,del);list.append(wrap);});}catch(e){list.innerHTML="<p class='empty-history'>Could not load chat history. Check Firestore rules.</p>";toast(e.message);}}
async function openChat(id){if(busy)return;try{const snap=await getDoc(doc(db,"users",currentUser.uid,"chats",id));if(!snap.exists())throw Error("Conversation not found.");const data=snap.data();currentChatId=id;messages=Array.isArray(data.messages)?data.messages:[];$("provider").value=data.provider||"groq";await loadModels();if(data.model&&[...$("model").options].some(o=>o.value===data.model))$("model").value=data.model;$("chat").replaceChildren();$("welcome").hidden=messages.length>0;messages.forEach(m=>addMessage(m.role,m.content,m.role==="assistant"?`${data.provider||"AI"} · ${data.model||""}`:""));await loadHistory(id);}catch(e){toast(e.message);}}
async function sendMessage(e){
  e.preventDefault();
  let text=$("prompt").value.trim();
  if(!text&&pendingFiles.length) text="Please analyse the attached file(s).";
  if(!text||busy) return;
  if(!$("model").value){toast("Models are still loading. Please wait a moment or retry the provider.");return;}
  const attachments=pendingFiles.slice(), provider=$("provider").value;
  let model=$("model").value;
  if($("modelMode").value==="auto"){
    const suggested=chooseTaskModel(text,attachments.some(x=>x.type==="image"));
    if(suggested){model=suggested;$("model").value=model;savePrefs({models:{...(getPrefs().models||{}),[provider]:model}});}
    else if(attachments.some(x=>x.type==="image")&&!modelIsVision(model)){
      toast("No likely vision model was found for this provider. Choose a vision model manually or switch provider.");return;
    }
  }
  const originalText=text;
  const languageRule=detectReplyLanguage(text);
  if(languageRule) text += "\n\n[Response language preference: "+languageRule+"]";
  busy=true; $("send").disabled=true; $("prompt").value=""; pendingFiles=[]; renderAttachments();
  messages.push({role:"user",content:text});
  addMessage("user",originalText,"",attachments);
  const pending=addMessage("assistant","Thinking…");
  try {
    const requestMessages=messages.slice(-40).map(m=>({...m}));
    const last=requestMessages[requestMessages.length-1];
    if(attachments.length){
      last.attachments=attachments.map(x=>x.type==="image"
        ? {type:"image_url",image_url:{url:x.data}}
        : {type:"text",text:"\n\n[Extracted file: "+x.file.name+"]\n"+x.content});
    }
    const data=await api("/api/chat",{method:"POST",body:JSON.stringify({provider,model,messages:requestMessages,workspaceToolsEnabled:$("allowWorkspaceForReply").checked})});
    pending.remove();
    messages.push({role:"assistant",content:data.reply});
    const toolMeta=(data.toolsUsed||[]).length?" · Workspace: "+[...new Set(data.toolsUsed)].join(", "):"";
    addMessage("assistant",data.reply,provider+" · "+model+toolMeta);
    speakReply(data.reply); notifyTaskComplete();
    // Cloud history is best-effort and must never block the next prompt or invalidate a good answer.
    saveCurrentChat().catch(error=>toast("Reply sent, but cloud history could not be saved: "+error.message));
  } catch(err) {
    pending.remove();
    // Keep the user's question in the transcript so retrying/follow-up remains coherent.
    addMessage("assistant","Request failed: "+err.message);
    toast(err.message);
  } finally {
    busy=false; $("send").disabled=false; $("allowWorkspaceForReply").checked=false;
    $("prompt").focus();
  }
}
$("composer").addEventListener("submit",sendMessage);
$("prompt").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();$("composer").requestSubmit();}});
document.querySelectorAll("[data-prompt]").forEach(button=>button.addEventListener("click",()=>{$("prompt").value=button.dataset.prompt;$("prompt").focus();}));

// PWA install CTA: only show when the browser says the app is installable.
let zynoraInstallPrompt = null;
const installButton = $("installAppButton");
function isZynoraInstalled(){
  return window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    window.navigator.standalone === true;
}
function hideInstallButton(){
  if(installButton) installButton.hidden = true;
}
function refreshInstallButton(){
  if(!installButton) return;
  if(isZynoraInstalled()){ hideInstallButton(); return; }
  // Keep a discoverable manual-install path on Safari and other browsers without this event.
  installButton.hidden = false;
  const hint = installButton.querySelector(".install-app-copy small");
  if(hint) hint.textContent = zynoraInstallPrompt ? "Add ZYNORA to your home screen" : "Install or add to your home screen";
}
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  zynoraInstallPrompt = event;
  refreshInstallButton();
});
window.addEventListener("appinstalled", () => {
  zynoraInstallPrompt = null;
  hideInstallButton();
  try { localStorage.setItem("zynora.pwa.installed","1"); } catch {}
});
if(installButton){
  installButton.addEventListener("click", async () => {
    if(isZynoraInstalled()){ hideInstallButton(); return; }
    if(!zynoraInstallPrompt){
      const ua=navigator.userAgent||"";
      if(/iPhone|iPad|iPod/i.test(ua)) toast("To install: open this page in Safari, tap Share, then choose Add to Home Screen.",7000);
      else if(/Android/i.test(ua)) toast("To install: open the browser menu (⋮) and choose Install app or Add to Home screen.",7000);
      else toast("To install: use your browser menu and choose Install app or Create shortcut.",7000);
      return;
    }
    const promptEvent = zynoraInstallPrompt;
    zynoraInstallPrompt = null;
    refreshInstallButton();
    try{
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if(choice?.outcome === "accepted") hideInstallButton();
      else refreshInstallButton();
    }catch(error){
      console.warn("ZYNORA install prompt:",error);
      refreshInstallButton();
    }
  });
  refreshInstallButton();
  window.matchMedia("(display-mode: standalone)").addEventListener?.("change",refreshInstallButton);
}

if("serviceWorker" in navigator)window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(err=>console.warn("PWA service worker:",err)));
setAuthMode("signin");
initPreferences(); 
