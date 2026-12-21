import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import dotenv from "dotenv";
import admin from "firebase-admin";
import { google } from "googleapis";
import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";
dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 10000;
// Render runs Express behind a reverse proxy. Set this before rate-limit middleware.
app.set("trust proxy", 1);
const allowedOrigins = (process.env.FRONTEND_ORIGIN || "https://shashwat0213.github.io").split(",").map(x => x.trim()).filter(Boolean);
app.disable("x-powered-by");
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin(origin, callback) { if (!origin || allowedOrigins.includes(origin)) return callback(null, true); return callback(new Error("Origin not allowed by CORS")); } }));
app.use(express.json({ limit: "12mb" }));
app.use("/api/", rateLimit({ windowMs: 60000, limit: 30, standardHeaders: "draft-7", legacyHeaders: false }));

let firebaseReady = false;
try {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (raw) {
    const serviceAccount = JSON.parse(raw);
    if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: serviceAccount.project_id || process.env.FIREBASE_PROJECT_ID || "zynora-ai" });
    firebaseReady = true;
  } else if (process.env.FIREBASE_SERVICE_ACCOUNT_BASE64) {
    const serviceAccount = JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, "base64").toString("utf8"));
    if (!admin.apps.length) admin.initializeApp({ credential: admin.credential.cert(serviceAccount), projectId: serviceAccount.project_id || process.env.FIREBASE_PROJECT_ID || "zynora-ai" });
    firebaseReady = true;
  }
} catch (error) { console.error("Firebase Admin initialization failed:", error.message); }

// Google Workspace OAuth foundation. Tokens are encrypted before being stored in Firestore.
const GOOGLE_SCOPES = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/calendar.events.readonly",
  "https://www.googleapis.com/auth/drive.readonly"
];
const FRONTEND_URL = process.env.FRONTEND_URL || "https://shashwat0213.github.io/ZYNORA.ai/";
function googleOAuthConfigured() {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && process.env.GOOGLE_REDIRECT_URI && (process.env.GOOGLE_OAUTH_STATE_SECRET || "").length >= 32 && process.env.GOOGLE_TOKEN_ENCRYPTION_KEY);
}
function getGoogleOAuthClient() {
  if (!googleOAuthConfigured()) throw new Error("Google Workspace OAuth is not configured in Render environment variables.");
  return new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, process.env.GOOGLE_REDIRECT_URI);
}
function encryptionKey() {
  const value = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY || "";
  const key = /^[a-f0-9]{64}$/i.test(value) ? Buffer.from(value, "hex") : Buffer.from(value, "base64");
  if (key.length !== 32) throw new Error("GOOGLE_TOKEN_ENCRYPTION_KEY must decode to exactly 32 bytes.");
  return key;
}
function encryptGoogleTokens(tokens) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
  return { version: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: ciphertext.toString("base64") };
}
function decryptGoogleTokens(record) {
  if (!record || record.version !== 1) throw new Error("Stored Google credentials are invalid.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(record.iv, "base64"));
  decipher.setAuthTag(Buffer.from(record.tag, "base64"));
  const plain = Buffer.concat([decipher.update(Buffer.from(record.data, "base64")), decipher.final()]).toString("utf8");
  return JSON.parse(plain);
}
function signOAuthState(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", process.env.GOOGLE_OAUTH_STATE_SECRET).update(body).digest("base64url");
  return `${body}.${signature}`;
}
function verifyOAuthState(state) {
  const [body, signature] = String(state || "").split(".");
  if (!body || !signature) throw new Error("OAuth state is missing or invalid.");
  const expected = crypto.createHmac("sha256", process.env.GOOGLE_OAUTH_STATE_SECRET).update(body).digest();
  const received = Buffer.from(signature, "base64url");
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) throw new Error("OAuth state signature is invalid.");
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  if (!payload.uid || !payload.nonce || payload.exp < Date.now()) throw new Error("OAuth state has expired.");
  return payload;
}
function userGoogleDoc(uid) { return admin.firestore().collection("users").doc(uid).collection("integrations").doc("googleWorkspace"); }

const PROVIDERS = {
  groq: { key: () => process.env.GROQ_API_KEY, base: "https://api.groq.com/openai/v1" },
  openrouter: { key: () => process.env.OPENROUTER_API_KEY, base: "https://openrouter.ai/api/v1" },
  gemini: { key: () => process.env.GEMINI_API_KEY, base: "https://generativelanguage.googleapis.com/v1beta" }
};
function providerConfig(name) { const config = PROVIDERS[name]; if (!config) throw new Error("Unsupported provider"); const key = config.key(); if (!key) throw new Error(`${name} API key is not configured in Render Environment Variables`); return { ...config, key }; }
async function parseProviderResponse(response) { const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data?.error?.message || data?.message || `Provider HTTP ${response.status}`); return data; }
async function requireAuth(req, res, next) {
  try {
    if (!firebaseReady) return res.status(503).json({ error: "Firebase Admin is not configured. Add FIREBASE_SERVICE_ACCOUNT_JSON in Render." });
    const header = req.headers.authorization || "";
    if (!header.startsWith("Bearer ")) return res.status(401).json({ error: "Sign in required." });
    req.user = await admin.auth().verifyIdToken(header.slice(7));
    next();
  } catch (error) { return res.status(401).json({ error: error.code === "auth/id-token-expired" ? "Session expired. Please sign in again." : "Authentication token is invalid." }); }
}
app.get("/api/health", (_req, res) => res.json({ status: "ok", app: "ZYNORA AI API", firebaseAdmin: firebaseReady, providers: { groq: !!process.env.GROQ_API_KEY, openrouter: !!process.env.OPENROUTER_API_KEY, gemini: !!process.env.GEMINI_API_KEY } }));

// Google Workspace connection: Gmail/Calendar/Drive are read-only in this phase.
app.post("/api/google/oauth/start", requireAuth, async (req, res) => {
  try {
    if (!googleOAuthConfigured()) return res.status(503).json({ error: "Google OAuth setup is incomplete. Add the required Google OAuth variables in Render." });
    encryptionKey();
    const nonce = crypto.randomBytes(24).toString("base64url");
    const payload = { uid: req.user.uid, nonce, exp: Date.now() + 10 * 60 * 1000 };
    await admin.firestore().collection("users").doc(req.user.uid).collection("oauthStates").doc(nonce).set({ createdAt: admin.firestore.FieldValue.serverTimestamp(), expiresAt: new Date(payload.exp) });
    const oauth = getGoogleOAuthClient();
    const url = oauth.generateAuthUrl({ access_type: "offline", prompt: "consent", include_granted_scopes: true, scope: GOOGLE_SCOPES, state: signOAuthState(payload) });
    res.json({ url });
  } catch (error) { res.status(400).json({ error: error.message || "Could not start Google connection." }); }
});
app.get("/api/google/oauth/callback", async (req, res) => {
  try {
    if (!googleOAuthConfigured() || !firebaseReady) throw new Error("Google Workspace OAuth is not configured.");
    if (req.query.error) throw new Error("Google authorization was cancelled or denied.");
    const payload = verifyOAuthState(req.query.state);
    const stateRef = admin.firestore().collection("users").doc(payload.uid).collection("oauthStates").doc(payload.nonce);
    const stateSnap = await stateRef.get();
    if (!stateSnap.exists) throw new Error("OAuth request expired or was already used. Please try again.");
    await stateRef.delete();
    const oauth = getGoogleOAuthClient();
    const { tokens } = await oauth.getToken(String(req.query.code || ""));
    if (!tokens.access_token) throw new Error("Google did not return an access token.");
    const previous = await userGoogleDoc(payload.uid).get();
    let previousTokens = {};
    if (previous.exists && previous.data().encryptedTokens) {
      try { previousTokens = decryptGoogleTokens(previous.data().encryptedTokens); } catch (_) {}
    }
    const mergedTokens = { ...previousTokens, ...tokens, refresh_token: tokens.refresh_token || previousTokens.refresh_token };
    await userGoogleDoc(payload.uid).set({
      encryptedTokens: encryptGoogleTokens(mergedTokens),
      connected: true,
      scopes: GOOGLE_SCOPES,
      connectedAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    res.redirect(302, `${FRONTEND_URL}${FRONTEND_URL.includes("?") ? "&" : "?"}workspace=connected`);
  } catch (error) {
    console.error("Google OAuth callback failed:", error.message);
    res.redirect(302, `${FRONTEND_URL}${FRONTEND_URL.includes("?") ? "&" : "?"}workspace=error`);
  }
});
app.get("/api/google/status", requireAuth, async (req, res) => {
  try {
    const snap = await userGoogleDoc(req.user.uid).get();
    const data = snap.exists ? snap.data() : {};
    if (!data.connected || !data.encryptedTokens) return res.json({ connected: false, services: { gmail: { ok: false, message: "Not connected" }, calendar: { ok: false, message: "Not connected" }, drive: { ok: false, message: "Not connected" } }, scopes: [], connectedAt: null });
    const { oauth } = await getWorkspaceClient(req.user.uid);
    const checks = await Promise.allSettled([
      google.gmail({ version: "v1", auth: oauth }).users.getProfile({ userId: "me" }),
      google.calendar({ version: "v3", auth: oauth }).events.list({ calendarId: "primary", timeMin: new Date().toISOString(), maxResults: 1, singleEvents: true }),
      google.drive({ version: "v3", auth: oauth }).files.list({ pageSize: 1, fields: "files(id,name)" })
    ]);
    const names = ["gmail", "calendar", "drive"];
    const services = {};
    checks.forEach((check, index) => {
      if (check.status === "fulfilled") services[names[index]] = { ok: true, message: "API ready" };
      else {
        const error = check.reason || {};
        const reason = error.errors?.[0]?.reason || error.response?.data?.error?.status || "";
        const message = error.response?.data?.error?.message || error.message || "Google API request failed.";
        const apiDisabled = /SERVICE_DISABLED|accessNotConfigured|has not been used|API.*disabled/i.test(`${reason} ${message}`);
        services[names[index]] = { ok: false, code: apiDisabled ? "API_DISABLED" : (error.code || error.response?.status || "API_ERROR"), message: apiDisabled ? `${names[index]} API disabled in Google Cloud project.` : message.slice(0, 220) };
      }
    });
    res.json({ connected: true, services, scopes: data.scopes || [], connectedAt: data.connectedAt?.toDate?.()?.toISOString() || null });
  } catch (error) { res.status(500).json({ error: error.message || "Could not verify Google service status." }); }
});
app.delete("/api/google/disconnect", requireAuth, async (req, res) => {
  try {
    const ref = userGoogleDoc(req.user.uid);
    const snap = await ref.get();
    if (snap.exists && snap.data().encryptedTokens) {
      try {
        const tokens = decryptGoogleTokens(snap.data().encryptedTokens);
        if (tokens.refresh_token || tokens.access_token) {
          const oauth = getGoogleOAuthClient();
          oauth.setCredentials(tokens);
          await oauth.revokeCredentials().catch(() => {});
        }
      } catch (_) {}
    }
    await ref.delete();
    res.json({ disconnected: true });
  } catch (error) { res.status(500).json({ error: "Could not disconnect Google Workspace." }); }
});
// NEXUS Workspace tool registry. All currently exposed tools are read-only.
// This is an app-level MCP-style discovery/execution gateway, not a public MCP transport server.
const WORKSPACE_TOOLS = [
  { name: "gmail.search", service: "gmail", description: "Search Gmail and return message previews.", inputSchema: { type: "object", properties: { query: { type: "string", maxLength: 200 }, maxResults: { type: "integer", minimum: 1, maximum: 10 } }, required: ["query"] }, readOnly: true, requiresConfirmation: false },
  { name: "gmail.get", service: "gmail", description: "Read one Gmail message (text content only; attachments are not downloaded).", inputSchema: { type: "object", properties: { messageId: { type: "string", maxLength: 200 } }, required: ["messageId"] }, readOnly: true, requiresConfirmation: false },
  { name: "calendar.list", service: "calendar", description: "List upcoming Google Calendar events.", inputSchema: { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 30 }, maxResults: { type: "integer", minimum: 1, maximum: 30 } } }, readOnly: true, requiresConfirmation: false },
  { name: "drive.search", service: "drive", description: "Search Google Drive files and folders by name.", inputSchema: { type: "object", properties: { query: { type: "string", maxLength: 200 }, maxResults: { type: "integer", minimum: 1, maximum: 20 } }, required: ["query"] }, readOnly: true, requiresConfirmation: false },
  { name: "drive.preview", service: "drive", description: "Preview a Google Doc or plain-text file. Other file types are not downloaded.", inputSchema: { type: "object", properties: { fileId: { type: "string", maxLength: 200 } }, required: ["fileId"] }, readOnly: true, requiresConfirmation: false }
];
const WORKSPACE_SERVICES = ["gmail", "calendar", "drive"];
function clampInt(value, fallback, min, max) { const n = Number.parseInt(value, 10); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback; }
async function getWorkspaceClient(uid) {
  const ref = userGoogleDoc(uid);
  const snap = await ref.get();
  if (!snap.exists || !snap.data().connected || !snap.data().encryptedTokens) throw new Error("Connect your Google account first.");
  const data = snap.data();
  const oauth = getGoogleOAuthClient();
  const credentials = decryptGoogleTokens(data.encryptedTokens);
  oauth.setCredentials(credentials);
  oauth.on("tokens", async updated => {
    try {
      const latest = { ...credentials, ...updated, refresh_token: updated.refresh_token || credentials.refresh_token };
      await ref.set({ encryptedTokens: encryptGoogleTokens(latest), updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    } catch (error) { console.error("Google token refresh persistence failed:", error.message); }
  });
  return { oauth, data };
}
async function requireWorkspaceService(uid, service) {
  const { oauth, data } = await getWorkspaceClient(uid);
  const enabled = data.enabledServices || { gmail: true, calendar: true, drive: true };
  if (!WORKSPACE_SERVICES.includes(service) || enabled[service] !== true) throw new Error(`${service} access is disabled in ZYNORA permissions.`);
  return oauth;
}
function decodeBase64Url(value) { return Buffer.from(String(value || "").replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); }
function findPlainTextPart(payload) {
  if (!payload) return "";
  if (payload.mimeType === "text/plain" && payload.body?.data) return decodeBase64Url(payload.body.data);
  for (const part of (payload.parts || [])) { const found = findPlainTextPart(part); if (found) return found; }
  return "";
}
function headerValue(headers, name) { return (headers || []).find(h => String(h.name).toLowerCase() === name.toLowerCase())?.value || ""; }
function safeGmailQuery(value) { const q = String(value || "").trim(); if (!q || q.length > 200) throw new Error("Enter a Gmail search query (1–200 characters)."); return q; }
async function executeWorkspaceTool(uid, toolName, args = {}) {
  const tool = WORKSPACE_TOOLS.find(item => item.name === toolName);
  if (!tool) throw new Error("Unknown workspace tool.");
  if (!tool.readOnly) {
    if (args.confirmation !== true) throw new Error("Explicit confirmation is required for this action.");
    throw new Error("Write actions are not enabled in this release.");
  }
  const oauth = await requireWorkspaceService(uid, tool.service);
  if (toolName === "gmail.search") {
    const gmail = google.gmail({ version: "v1", auth: oauth });
    const query = safeGmailQuery(args.query);
    const list = await gmail.users.messages.list({ userId: "me", q: query, maxResults: clampInt(args.maxResults, 8, 1, 10) });
    const messages = await Promise.all((list.data.messages || []).map(async item => {
      const result = await gmail.users.messages.get({ userId: "me", id: item.id, format: "metadata", metadataHeaders: ["From", "To", "Subject", "Date"] });
      const h = result.data.payload?.headers || [];
      return { id: item.id, threadId: item.threadId, from: headerValue(h, "From"), to: headerValue(h, "To"), subject: headerValue(h, "Subject") || "(No subject)", date: headerValue(h, "Date"), snippet: result.data.snippet || "" };
    }));
    return { tool: toolName, query, messages };
  }
  if (toolName === "gmail.get") {
    const id = String(args.messageId || ""); if (!/^[\w-]{1,200}$/.test(id)) throw new Error("Invalid Gmail message ID.");
    const gmail = google.gmail({ version: "v1", auth: oauth });
    const result = await gmail.users.messages.get({ userId: "me", id, format: "full" });
    const h = result.data.payload?.headers || [];
    return { tool: toolName, id, from: headerValue(h, "From"), to: headerValue(h, "To"), subject: headerValue(h, "Subject"), date: headerValue(h, "Date"), snippet: result.data.snippet || "", text: findPlainTextPart(result.data.payload).slice(0, 18000) };
  }
  if (toolName === "calendar.list") {
    const days = clampInt(args.days, 14, 1, 30), maxResults = clampInt(args.maxResults, 15, 1, 30);
    const calendar = google.calendar({ version: "v3", auth: oauth });
    const now = new Date(), end = new Date(now.getTime() + days * 86400000);
    const result = await calendar.events.list({ calendarId: "primary", timeMin: now.toISOString(), timeMax: end.toISOString(), maxResults, singleEvents: true, orderBy: "startTime" });
    return { tool: toolName, days, events: (result.data.items || []).map(e => ({ id: e.id, summary: e.summary || "(No title)", description: String(e.description || "").slice(0, 1500), location: e.location || "", start: e.start?.dateTime || e.start?.date || "", end: e.end?.dateTime || e.end?.date || "", htmlLink: e.htmlLink || "" })) };
  }
  if (toolName === "drive.search") {
    const query = String(args.query || "").trim(); if (!query || query.length > 200) throw new Error("Enter a Drive filename search (1–200 characters).");
    const drive = google.drive({ version: "v3", auth: oauth });
    const escaped = query.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const result = await drive.files.list({ q: `trashed = false and name contains '${escaped}'`, pageSize: clampInt(args.maxResults, 12, 1, 20), orderBy: "modifiedTime desc", fields: "files(id,name,mimeType,modifiedTime,webViewLink,size)" });
    return { tool: toolName, query, files: (result.data.files || []).map(f => ({ id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime || "", webViewLink: f.webViewLink || "", size: f.size || "" })) };
  }
  if (toolName === "drive.preview") {
    const id = String(args.fileId || ""); if (!/^[\w-]{1,200}$/.test(id)) throw new Error("Invalid Drive file ID.");
    const drive = google.drive({ version: "v3", auth: oauth });
    const meta = await drive.files.get({ fileId: id, fields: "id,name,mimeType,webViewLink" });
    const mime = meta.data.mimeType;
    if (mime === "application/vnd.google-apps.document") {
      const exported = await drive.files.export({ fileId: id, mimeType: "text/plain" }, { responseType: "text" });
      return { tool: toolName, file: { id, name: meta.data.name, mimeType: mime, webViewLink: meta.data.webViewLink || "" }, text: String(exported.data || "").slice(0, 18000) };
    }
    if (mime === "text/plain") {
      const downloaded = await drive.files.get({ fileId: id, alt: "media" }, { responseType: "text" });
      return { tool: toolName, file: { id, name: meta.data.name, mimeType: mime, webViewLink: meta.data.webViewLink || "" }, text: String(downloaded.data || "").slice(0, 18000) };
    }
    throw new Error("Preview supports Google Docs and text/plain files only. Other file types are not downloaded.");
  }
  throw new Error("Tool is not available.");
}
app.get("/api/workspace/tools", requireAuth, async (req, res) => {
  try {
    const snap = await userGoogleDoc(req.user.uid).get();
    const data = snap.exists ? snap.data() : {};
    const enabled = data.enabledServices || { gmail: true, calendar: true, drive: true };
    res.json({ connected: !!data.connected, enabledServices: enabled, tools: WORKSPACE_TOOLS.map(({ name, service, description, inputSchema, readOnly, requiresConfirmation }) => ({ name, service, description, inputSchema, readOnly, requiresConfirmation, enabled: !!data.connected && enabled[service] === true })) });
  } catch (error) { res.status(500).json({ error: "Could not discover workspace tools." }); }
});
app.get("/api/google/permissions", requireAuth, async (req, res) => {
  try {
    const snap = await userGoogleDoc(req.user.uid).get();
    const data = snap.exists ? snap.data() : {};
    res.json({ connected: !!data.connected, services: data.enabledServices || { gmail: true, calendar: true, drive: true }, policy: { defaultMode: "read-only", writesEnabled: false, confirmationRequiredForWrites: true } });
  } catch (_) { res.status(500).json({ error: "Could not load permissions." }); }
});
app.put("/api/google/permissions", requireAuth, async (req, res) => {
  try {
    const ref = userGoogleDoc(req.user.uid), snap = await ref.get();
    if (!snap.exists || !snap.data().connected) return res.status(400).json({ error: "Connect Google before changing workspace permissions." });
    const input = req.body?.services || {};
    const services = Object.fromEntries(WORKSPACE_SERVICES.map(name => [name, input[name] === true]));
    await ref.set({ enabledServices: services, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    res.json({ saved: true, services, policy: { defaultMode: "read-only", writesEnabled: false, confirmationRequiredForWrites: true } });
  } catch (error) { res.status(400).json({ error: error.message || "Could not save permissions." }); }
});
app.post("/api/workspace/execute", requireAuth, async (req, res) => {
  try {
    const tool = String(req.body?.tool || "");
    const args = req.body?.arguments && typeof req.body.arguments === "object" ? req.body.arguments : {};
    const result = await executeWorkspaceTool(req.user.uid, tool, args);
    res.json({ success: true, readOnly: true, result });
  } catch (error) { res.status(400).json({ success: false, error: error.message || "Workspace tool failed." }); }
});

// JSON-RPC tool discovery/call surface for ZYNORA's in-app MCP-style gateway.
// It intentionally exposes only read-only tools; it is not a standalone Streamable HTTP MCP server.
app.post("/api/mcp", requireAuth, async (req, res) => {
  const rpc = req.body || {};
  const id = rpc.id ?? null;
  const respond = payload => res.json({ jsonrpc: "2.0", id, ...payload });
  if (rpc.jsonrpc !== "2.0" || typeof rpc.method !== "string") return respond({ error: { code: -32600, message: "Invalid JSON-RPC request." } });
  if (rpc.method === "initialize") return respond({ result: { protocolVersion: "2025-03-26", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "nexus-workspace-tools", version: "1.0.0" } } });
  if (rpc.method === "notifications/initialized") return res.status(202).end();
  if (rpc.method === "tools/list") return respond({ result: { tools: WORKSPACE_TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) } });
  if (rpc.method === "tools/call") {
    const name = String(rpc.params?.name || "");
    const args = rpc.params?.arguments && typeof rpc.params.arguments === "object" ? rpc.params.arguments : {};
    try {
      const result = await executeWorkspaceTool(req.user.uid, name, args);
      return respond({ result: { content: [{ type: "text", text: JSON.stringify(result) }], isError: false } });
    } catch (error) {
      return respond({ result: { content: [{ type: "text", text: error.message || "Tool execution failed." }], isError: true } });
    }
  }
  return respond({ error: { code: -32601, message: "Method not found." } });
});


// External MCP Connection Manager (Streamable HTTP JSON-RPC). Each user's server
// configuration and optional bearer credential are isolated in their own Firestore path.
const mcpCollection = uid => admin.firestore().collection("users").doc(uid).collection("mcpServers");
const mcpSafeName = value => String(value || "").trim().replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").slice(0, 40);
function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) { const p=ip.split('.').map(Number); return p[0]===10 || p[0]===127 || p[0]===0 || (p[0]===169&&p[1]===254) || (p[0]===172&&p[1]>=16&&p[1]<=31) || (p[0]===192&&p[1]===168) || (p[0]===100&&p[1]>=64&&p[1]<=127) || p[0]>=224; }
  if (net.isIPv6(ip)) { const x=ip.toLowerCase(); return x==='::1' || x==='::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80:') || x.startsWith('::ffff:127.') || x.startsWith('::ffff:10.') || x.startsWith('::ffff:192.168.'); }
  return true;
}
async function validateMcpUrl(raw) {
  let u; try { u=new URL(String(raw||'')); } catch { throw new Error('Enter a valid MCP server URL.'); }
  if (u.protocol !== 'https:') throw new Error('External MCP servers must use HTTPS.');
  if (u.username || u.password || u.search || u.hash) throw new Error('MCP URL cannot contain credentials, query parameters or fragments.');
  const host=u.hostname.toLowerCase().replace(/^\[|\]$/g,'');
  if (host==='localhost' || host.endsWith('.localhost') || host.endsWith('.local') || net.isIP(host) && isPrivateAddress(host)) throw new Error('Private/local MCP hosts are blocked for security.');
  const records=await dns.lookup(host,{all:true,verbatim:true});
  if (!records.length || records.some(r=>isPrivateAddress(r.address))) throw new Error('MCP host resolves to a private or reserved IP address.');
  return u;
}
function mcpRpcId(){return crypto.randomUUID();}
async function parseMcpHttp(response) {
  const text=await response.text();
  if (!response.ok) throw new Error(`MCP server returned HTTP ${response.status}: ${text.slice(0,500)}`);
  if (!text.trim()) return {data:{},sessionId:response.headers.get('mcp-session-id')||''};
  let data;
  try { data=JSON.parse(text); }
  catch { const events=text.split(/\r?\n/).filter(x=>x.startsWith('data:')).map(x=>x.slice(5).trim()).filter(Boolean); for(let i=events.length-1;i>=0;i--){try{data=JSON.parse(events[i]);break;}catch{}} }
  if (!data) throw new Error('MCP server response was not valid JSON or JSON-RPC SSE.');
  return {data,sessionId:response.headers.get('mcp-session-id')||''};
}
async function mcpPost(uid, serverData, method, params={}, sessionId='') {
  const url=await validateMcpUrl(serverData.url);
  const headers={'content-type':'application/json','accept':'application/json, text/event-stream'};
  if (serverData.encryptedToken) { const token=decryptGoogleTokens(serverData.encryptedToken).token; if(token) headers.authorization=`Bearer ${token}`; }
  if(sessionId) headers['mcp-session-id']=sessionId;
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),25000);
  try {
    const rpc={jsonrpc:'2.0',method,params};if(!method.startsWith('notifications/'))rpc.id=mcpRpcId();const response=await fetch(url,{method:'POST',headers,redirect:'error',signal:controller.signal,body:JSON.stringify(rpc)});
    const parsed=await parseMcpHttp(response);
    if(parsed.data.error) throw new Error(parsed.data.error.message||'MCP JSON-RPC error.');
    return {result:parsed.data.result||{},sessionId:parsed.sessionId||sessionId};
  } catch(e) { if(e.name==='AbortError') throw new Error('MCP server timed out.'); throw e; }
  finally { clearTimeout(timer); }
}
async function initializeMcpServer(uid, data) {
  const init=await mcpPost(uid,data,'initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'ZYNORA AI',version:'3.1.0'}});
  await mcpPost(uid,data,'notifications/initialized',{},init.sessionId);
  const listed=await mcpPost(uid,data,'tools/list',{},init.sessionId);
  const tools=Array.isArray(listed.result.tools)?listed.result.tools.slice(0,100):[];
  return {tools,sessionId:listed.sessionId||init.sessionId,serverInfo:init.result.serverInfo||{name:data.name,version:'unknown'},protocolVersion:init.result.protocolVersion||'unknown'};
}
function mcpPublicTool(serverId, tool) {
  const localName=`mcp_${String(serverId).replace(/-/g,'_')}_${String(tool.name||'').replace(/[^a-zA-Z0-9_]/g,'_')}`.slice(0,64);
  return {name:localName,description:`External MCP tool (${serverId}): ${String(tool.description||tool.name||'').slice(0,500)}. Only enabled tools explicitly marked read-only by the account owner are available to AI.`,inputSchema:tool.inputSchema||{type:'object',properties:{}},serverId,remoteName:tool.name};
}
app.get('/api/mcp/servers',requireAuth,async(req,res)=>{
  try{const snap=await mcpCollection(req.user.uid).get();const servers=snap.docs.map(d=>{const x=d.data();return{id:d.id,name:x.name,url:x.url,connected:!!x.connected,tools:(x.tools||[]).map(t=>({name:t.name,description:t.description||'',inputSchema:t.inputSchema||{type:'object',properties:{}},aiEnabled:t.aiEnabled===true,readOnly:t.readOnly===true})),lastError:x.lastError||'',updatedAt:x.updatedAt?.toDate?.()?.toISOString()||null};});res.json({servers});}
  catch(e){res.status(500).json({error:'Could not load MCP servers.'});}
});
app.post('/api/mcp/servers',requireAuth,async(req,res)=>{
  try{
    const name=String(req.body?.name||'').trim().slice(0,60), url=String(req.body?.url||'').trim(), token=String(req.body?.token||'');
    if(name.length<2) return res.status(400).json({error:'Server name must be at least 2 characters.'});
    if(token.length>4000) return res.status(400).json({error:'Credential is too long.'});
    await validateMcpUrl(url);
    const id=mcpSafeName(name).toLowerCase()+'-'+crypto.randomBytes(4).toString('hex');
    const data={name,url,connected:false,tools:[],createdAt:admin.firestore.FieldValue.serverTimestamp(),updatedAt:admin.firestore.FieldValue.serverTimestamp()};
    if(token) data.encryptedToken=encryptGoogleTokens({token});
    const init=await initializeMcpServer(req.user.uid,data);
    data.connected=true;data.tools=init.tools.map(t=>({...t,aiEnabled:false,readOnly:false}));data.serverInfo=init.serverInfo;data.protocolVersion=init.protocolVersion;data.sessionId=init.sessionId||'';
    await mcpCollection(req.user.uid).doc(id).set(data);
    res.json({id,name,url,connected:true,tools:data.tools.map(t=>({name:t.name,description:t.description||'',inputSchema:t.inputSchema,aiEnabled:false,readOnly:false}))});
  }catch(e){res.status(400).json({error:e.message||'Could not connect MCP server.'});}
});
app.post('/api/mcp/servers/:id/refresh',requireAuth,async(req,res)=>{
  try{const ref=mcpCollection(req.user.uid).doc(req.params.id),snap=await ref.get();if(!snap.exists)return res.status(404).json({error:'MCP server not found.'});const data=snap.data();const init=await initializeMcpServer(req.user.uid,data);const old=new Map((data.tools||[]).map(t=>[t.name,t]));const tools=init.tools.map(t=>({...t,aiEnabled:old.get(t.name)?.aiEnabled===true&&old.get(t.name)?.readOnly===true,readOnly:old.get(t.name)?.readOnly===true}));await ref.update({tools,connected:true,lastError:'',sessionId:init.sessionId||'',serverInfo:init.serverInfo,protocolVersion:init.protocolVersion,updatedAt:admin.firestore.FieldValue.serverTimestamp()});res.json({tools:tools.map(t=>({name:t.name,description:t.description||'',inputSchema:t.inputSchema,aiEnabled:t.aiEnabled,readOnly:t.readOnly}))});}
  catch(e){res.status(400).json({error:e.message||'Could not refresh MCP tools.'});}
});
app.patch('/api/mcp/servers/:id/tools',requireAuth,async(req,res)=>{
  try{const name=String(req.body?.name||''),aiEnabled=req.body?.aiEnabled===true,readOnly=req.body?.readOnly===true;if(aiEnabled&&!readOnly)return res.status(400).json({error:'AI execution can only be enabled after you explicitly mark this tool read-only.'});const ref=mcpCollection(req.user.uid).doc(req.params.id),snap=await ref.get();if(!snap.exists)return res.status(404).json({error:'MCP server not found.'});const tools=snap.data().tools||[];const target=tools.find(t=>t.name===name);if(!target)return res.status(404).json({error:'Tool not found.'});target.readOnly=readOnly;target.aiEnabled=aiEnabled&&readOnly;await ref.update({tools,updatedAt:admin.firestore.FieldValue.serverTimestamp()});res.json({ok:true,tool:{name,readOnly:target.readOnly,aiEnabled:target.aiEnabled}});}
  catch(e){res.status(400).json({error:e.message||'Could not update tool permission.'});}
});
app.post('/api/mcp/servers/:id/call',requireAuth,async(req,res)=>{
  try{const ref=mcpCollection(req.user.uid).doc(req.params.id),snap=await ref.get();if(!snap.exists)return res.status(404).json({error:'MCP server not found.'});const data=snap.data(),name=String(req.body?.name||''),args=req.body?.arguments&&typeof req.body.arguments==='object'?req.body.arguments:{};const tool=(data.tools||[]).find(t=>t.name===name);if(!tool)return res.status(404).json({error:'Tool not found on this server.'});if(req.body?.confirm!==true)return res.status(400).json({error:'Confirm this external tool call in ZYNORA before execution.'});if(!args||typeof args!=='object'||Array.isArray(args)||JSON.stringify(args).length>32000)throw new Error('MCP tool arguments must be a JSON object under 32 KB.');const call=await mcpPost(req.user.uid,data,'tools/call',{name,arguments:args},data.sessionId||'');res.json({result:call.result});}
  catch(e){res.status(400).json({error:e.message||'MCP tool call failed.'});}
});
app.delete('/api/mcp/servers/:id',requireAuth,async(req,res)=>{try{await mcpCollection(req.user.uid).doc(req.params.id).delete();res.json({ok:true});}catch(e){res.status(500).json({error:'Could not remove MCP server.'});}});
async function getAiMcpTools(uid){const snap=await mcpCollection(uid).get(),out=[];for(const doc of snap.docs){const data=doc.data();if(!data.connected)continue;for(const tool of data.tools||[])if(tool.aiEnabled===true&&tool.readOnly===true)out.push(mcpPublicTool(doc.id,tool));}return out.slice(0,40);}
async function executeAiMcpTool(uid,publicTool,args){if(!args||typeof args!=='object'||Array.isArray(args)||JSON.stringify(args).length>32000)throw new Error('MCP tool arguments must be a JSON object under 32 KB.');const ref=mcpCollection(uid).doc(publicTool.serverId),snap=await ref.get();if(!snap.exists)throw new Error('MCP connection no longer exists.');const data=snap.data();const tool=(data.tools||[]).find(t=>t.name===publicTool.remoteName);if(!tool||tool.aiEnabled!==true||tool.readOnly!==true)throw new Error('MCP tool permission is disabled.');const call=await mcpPost(uid,data,'tools/call',{name:tool.name,arguments:args||{}},data.sessionId||'');return call.result;}

app.get("/api/models/:provider", requireAuth, async (req, res) => {
  try {
    const name = req.params.provider.toLowerCase(), config = providerConfig(name); let url, headers = {};
    if (name === "gemini") url = `${config.base}/models?key=${encodeURIComponent(config.key)}`;
    else { url = `${config.base}/models`; headers.Authorization = `Bearer ${config.key}`; }
    const data = await parseProviderResponse(await fetch(url, { headers }));
    const models = name === "gemini"
      ? (data.models || []).filter(x => (x.supportedGenerationMethods || []).includes("generateContent")).map(x => ({ id: (x.name || "").replace(/^models\//, ""), name: x.displayName || x.name }))
      : (data.data || []).filter(x => x.id && !x.id.includes("whisper") && !x.id.includes("guard")).map(x => ({ id: x.id, name: x.name || x.id }));
    res.json({ models });
  } catch (error) { res.status(400).json({ error: error.message }); }
});
function canonicalToolName(name) {
  const candidate = String(name || "").replace(/_/g, ".");
  return WORKSPACE_TOOLS.some(tool => tool.name === candidate) ? candidate : "";
}
function toGeminiSchema(schema) {
  const typeMap = { object: "OBJECT", string: "STRING", integer: "INTEGER", number: "NUMBER", boolean: "BOOLEAN", array: "ARRAY" };
  const result = { type: typeMap[schema.type] || "STRING" };
  if (schema.description) result.description = schema.description;
  if (schema.required) result.required = schema.required;
  if (schema.properties) result.properties = Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, toGeminiSchema(value)]));
  if (schema.items) result.items = toGeminiSchema(schema.items);
  if (schema.maxLength) result.maxLength = schema.maxLength;
  if (schema.minimum !== undefined) result.minimum = schema.minimum;
  if (schema.maximum !== undefined) result.maximum = schema.maximum;
  return result;
}
function modelToolDefinitions(mcpTools=[], workspaceTools=WORKSPACE_TOOLS) {
  return [...workspaceTools.map(tool => ({
    type: "function",
    function: { name: tool.name.replace(/\./g, "_"), description: tool.description, parameters: tool.inputSchema }
  })), ...mcpTools.map(tool=>({type:"function",function:{name:tool.name,description:tool.description,parameters:tool.inputSchema}}))];
}
function geminiToolDefinitions(mcpTools=[], workspaceTools=WORKSPACE_TOOLS) {
  return [...workspaceTools.map(tool => ({ name: tool.name.replace(/\./g, "_"), description: tool.description, parameters: toGeminiSchema(tool.inputSchema) })), ...mcpTools.map(tool=>({name:tool.name,description:tool.description,parameters:toGeminiSchema(tool.inputSchema)}))];
}
async function runOpenAICompatibleChat(config, model, initialMessages, uid, allowTools, mcpTools=[], workspaceTools=WORKSPACE_TOOLS) {
  const working = initialMessages.map(message => ({ ...message }));
  const toolsUsed = [];
  for (let turn = 0; turn < 4; turn++) {
    const providerMessages=working.map(m=>{if(!m.attachments?.length)return {role:m.role,content:m.content};const content=[{type:"text",text:m.content||"Please analyse the attached file."},...m.attachments.map(a=>a.type==="text"?{type:"text",text:a.text}:{type:"image_url",image_url:a.image_url})];return {role:m.role,content};});
    const body = { model, messages: providerMessages, temperature: 0.7, max_tokens: 4096 };
    if (allowTools) body.tools = modelToolDefinitions(mcpTools,workspaceTools);
    const headers = { Authorization: `Bearer ${config.key}`, "Content-Type": "application/json" };
    if (config.name === "openrouter") { headers["HTTP-Referer"] = process.env.SITE_URL || "https://shashwat0213.github.io/ZYNORA.ai/"; headers["X-Title"] = "ZYNORA AI"; }
    const data = await parseProviderResponse(await fetch(`${config.base}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) }));
    const message = data.choices?.[0]?.message;
    if (!message) throw new Error("AI provider returned an invalid response.");
    const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    if (!calls.length) {
      const content = message.content || "";
      return { reply: Array.isArray(content) ? content.map(part => part.text || "").join("") : content, toolsUsed };
    }
    if (!allowTools) throw new Error("The model requested a Workspace tool when tool access was not enabled.");
    if (calls.length > 3) throw new Error("The model requested too many Workspace tools in one step.");
    working.push(message);
    for (const call of calls) {
      const providerName = call.function?.name || "";
      const name = canonicalToolName(providerName);
      const external = mcpTools.find(t=>t.name===providerName);
      if (!name && !external) throw new Error("The model requested an unknown or unapproved tool.");
      let args = {};
      try { args = JSON.parse(call.function?.arguments || "{}"); } catch (_) { throw new Error("The AI returned invalid tool arguments."); }
      let result;
      try { result = name ? await executeWorkspaceTool(uid, name, args) : await executeAiMcpTool(uid, external, args); toolsUsed.push(name || external.name); }
      catch (error) { result = { error: error.message || "Tool execution failed." }; }
      working.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result).slice(0, 22000) });
    }
  }
  throw new Error("Workspace tool-call limit reached. Please ask a narrower question.");
}
async function runGeminiChat(config, model, initialMessages, uid, allowTools, mcpTools=[], workspaceTools=WORKSPACE_TOOLS) {
  const contents = initialMessages.map(item => { const parts=[{text:item.content||""}];for(const a of item.attachments||[]){if(a.type==="text")parts.push({text:String(a.text||"").slice(0,24000)});else if(a.type==="image_url"){const url=a.image_url?.url||"",m=url.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/);if(m)parts.push({inlineData:{mimeType:m[1],data:m[2]}});}}return {role:item.role==="assistant"?"model":"user",parts};});
  const toolsUsed = [];
  for (let turn = 0; turn < 4; turn++) {
    const body = { contents, generationConfig: { temperature: 0.7, maxOutputTokens: 4096 } };
    if (allowTools) body.tools = [{ functionDeclarations: geminiToolDefinitions(mcpTools,workspaceTools) }];
    const url = `${config.base}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(config.key)}`;
    const data = await parseProviderResponse(await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    const candidate = data.candidates?.[0];
    const parts = candidate?.content?.parts || [];
    const calls = parts.filter(part => part.functionCall?.name);
    if (!calls.length) return { reply: parts.map(part => part.text || "").join(""), toolsUsed };
    if (!allowTools) throw new Error("The model requested a Workspace tool when tool access was not enabled.");
    if (calls.length > 3) throw new Error("The model requested too many Workspace tools in one step.");
    contents.push({ role: "model", parts });
    for (const part of calls) {
      const providerName = part.functionCall.name;
      const name = canonicalToolName(providerName);
      const external = mcpTools.find(t=>t.name===providerName);
      if (!name && !external) throw new Error("The model requested an unknown or unapproved tool.");
      let result;
      try { result = name ? await executeWorkspaceTool(uid, name, part.functionCall.args || {}) : await executeAiMcpTool(uid, external, part.functionCall.args || {}); toolsUsed.push(name || external.name); }
      catch (error) { result = { error: error.message || "Tool execution failed." }; }
      contents.push({ role: "function", parts: [{ functionResponse: { name: providerName, response: { result } } }] });
    }
  }
  throw new Error("Workspace tool-call limit reached. Please ask a narrower question.");
}
app.post("/api/chat", requireAuth, async (req, res) => {
  try {
    const name = String(req.body?.provider || "").toLowerCase(), model = String(req.body?.model || ""), rawMessages = req.body?.messages;
    if (!model || model.length > 180) return res.status(400).json({ error: "Choose a valid model." });
    if (!Array.isArray(rawMessages) || !rawMessages.length || rawMessages.length > 40) return res.status(400).json({ error: "Conversation must contain 1–40 messages." });
    const messages = rawMessages.map(item => {const content=String(item.content||"").slice(0,12000);const attachments=Array.isArray(item.attachments)?item.attachments.slice(0,5).map(a=>{if(a.type==="text")return {type:"text",text:String(a.text||"").slice(0,24000)};if(a.type==="image_url"){const url=String(a.image_url?.url||"");if(!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(url)||url.length>7*1024*1024)throw new Error("Invalid or oversized image attachment.");return {type:"image_url",image_url:{url}};}return null;}).filter(Boolean):[];return {role:item.role==="assistant"?"assistant":"user",content,attachments};});
    if (messages.some(item => !item.content.trim() && !item.attachments.length)) return res.status(400).json({ error: "Empty messages are not allowed." });
    const config = providerConfig(name);
    const allowTools = req.body?.workspaceToolsEnabled === true;
    let mcpTools=[], workspaceTools=[];
    if (allowTools) {
      const googleSnap = await userGoogleDoc(req.user.uid).get();
      if (googleSnap.exists && googleSnap.data().connected) {
        const services = googleSnap.data().enabledServices || { gmail: true, calendar: true, drive: true };
        workspaceTools = WORKSPACE_TOOLS.filter(tool=>services[tool.service]===true);
      }
      mcpTools = await getAiMcpTools(req.user.uid);
      if (!workspaceTools.length && !mcpTools.length) return res.status(400).json({ error: "Connect Google Workspace or add an approved MCP connection before enabling tools." });
    }
    const result = name === "gemini"
      ? await runGeminiChat({ ...config, name }, model, messages, req.user.uid, allowTools, mcpTools, workspaceTools)
      : await runOpenAICompatibleChat({ ...config, name }, model, messages, req.user.uid, allowTools, mcpTools, workspaceTools);
    if (!result.reply) throw new Error("Model returned an empty response.");
    res.json({ reply: result.reply, toolsUsed: result.toolsUsed || [] });
  } catch (error) { res.status(400).json({ error: error.message || "Request failed." }); }
});
app.get("/", (_req, res) => res.json({ app: "ZYNORA AI API", status: "running", firebaseAdmin: firebaseReady, endpoints: ["/api/health", "/api/models/:provider", "/api/chat", "/api/google/*", "/api/workspace/*", "/api/mcp"] }));
app.use((error, _req, res, _next) => {
  if (res.headersSent) return;
  const status = error.message?.includes("CORS") ? 403
    : error.type === "entity.too.large" ? 413
    : error instanceof SyntaxError && error.status === 400 && "body" in error ? 400
    : 500;
  res.status(status).json({
    error: status === 500 ? "Internal server error" : (error.message || "Request failed.")
  });
});
app.listen(PORT, "0.0.0.0", () => console.log(`ZYNORA AI backend listening on ${PORT}; Firebase Admin: ${firebaseReady}`));
