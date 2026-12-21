
<div align="center">

<img src="1797769308410.png" alt="ZYNORA AI Logo" width="180">

# ✦ ZYNORA AI

### Your Personal AI Workspace

A next-generation multi-model AI platform for conversations, voice assistance, and connected productivity.

<a href="https://aojashvishah.github.io/zynora-ai/">
<img src="https://img.shields.io/badge/OPEN%20LIVE%20APP-0B1020?style=for-the-badge&logo=googlechrome&logoColor=00E5FF">
</a>
<a href="https://github.com/aojashvishah/zynora-ai">
<img src="https://img.shields.io/badge/GITHUB%20REPOSITORY-171515?style=for-the-badge&logo=github&logoColor=white">
</a>
<a href="https://zynora-ai-eios.onrender.com">
<img src="https://img.shields.io/badge/BACKEND%20API-512BD4?style=for-the-badge&logo=render&logoColor=white">
</a>

<br>

<img src="1797666082733.jpg" alt="ZYNORA AI Banner" width="100%">

</div>

---

## Overview

ZYNORA AI is a personal, multi-model AI workspace designed to bring AI conversations, voice interaction, and connected productivity tools together in one place.

It supports multiple AI providers, allowing users to discover available models, choose a model manually, or use task-aware model selection.

The platform also includes Firebase-based authentication and user-scoped chat history, voice input and output, file attachments, Google Workspace connectivity, and external MCP server integrations.

The application is built with a lightweight web stack and can be installed as a Progressive Web App (PWA) on supported devices.

## Features

### Multi-Model AI Workspace
- Multiple providers: Groq, OpenRouter, and Google Gemini.
- Model discovery.
- Manual model selection.
- Task-aware model selection.
- AI conversation workspace.

### Authentication and Chat History
- Firebase Email/Password authentication.
- Google sign-in.
- Firebase Firestore chat history.
- User-scoped data access through Firestore security rules.

### Voice Assistant
- Voice input and spoken responses.
- In-page wake-word listening with Hey Zynora.
- Browser/device speech support.

### Attachments and Media Input
- Image attachments.
- Document attachments.
- Camera input on supported devices.
- Gallery and file selection.

### Google Workspace Integration

Read-only Google Workspace operations:
- Gmail
- Google Calendar
- Google Drive

Access depends on successful OAuth configuration, granted scopes, API enablement, and Google consent-screen settings.

### MCP Connectivity
- External Streamable HTTP MCP server connections.
- Server and tool discovery.
- Connection controls.
- Approval controls.

Only connect to MCP servers you trust. Review requested permissions before approving access.

### Personalization and PWA
- Theme preferences.
- Language preferences.
- Notifications where supported.
- Installable Progressive Web App.

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Architecture | ES Modules |
| Backend | Node.js 20+, Express |
| Authentication | Firebase Authentication |
| Database | Cloud Firestore |
| Server-side Firebase | Firebase Admin SDK |
| AI Providers | Groq, OpenRouter, Gemini |
| Google Integration | Google APIs and OAuth 2.0 |
| Deployment | GitHub Pages and Render |
| App Experience | Progressive Web App |

---

## Project Architecture

```text
ZYNORA AI
│
├── Frontend — GitHub Pages
│   ├── index.html
│   ├── app.js
│   ├── style.css
│   ├── manifest.webmanifest
│   ├── sw.js
│   └── image assets
│
├── Backend — Render
│   └── server.js
│       ├── AI provider endpoints
│       ├── Firebase Admin integration
│       ├── Google OAuth routes
│       ├── Google Workspace routes
│       └── MCP integration routes
│
├── Firebase
│   ├── Authentication
│   └── Cloud Firestore
│
└── External Services
    ├── Groq
    ├── OpenRouter
    ├── Google Gemini
    ├── Google Workspace APIs
    └── External MCP Servers
```

---

## Live Deployment

<div align="center">

<a href="https://aojashvishah.github.io/zynora-ai/">
<img src="https://img.shields.io/badge/LAUNCH%20ZYNORA%20AI-00C9D8?style=for-the-badge&logo=googlechrome&logoColor=101322">
</a>

<a href="https://zynora-ai-eios.onrender.com">
<img src="https://img.shields.io/badge/OPEN%20BACKEND-7C3AED?style=for-the-badge&logo=render&logoColor=white">
</a>

<a href="https://github.com/aojashvishah/zynora-ai">
<img src="https://img.shields.io/badge/VIEW%20SOURCE-24292F?style=for-the-badge&logo=github&logoColor=white">
</a>

</div>

| Component | Deployment |
|---|---|
| Frontend | GitHub Pages |
| Backend | Render Web Service |
| Authentication | Firebase Authentication |
| Chat Storage | Cloud Firestore |

**Frontend URL:** https://aojashvishah.github.io/zynora-ai/

**Backend URL:** https://zynora-ai-eios.onrender.com

---

## Local Development

### Requirements
- Node.js 20 or newer
- npm
- Git
- Firebase project
- AI provider credentials

### 1. Clone Repository

```bash
git clone https://github.com/aojashvishah/zynora-ai.git
cd zynora-ai
```

### 2. Configure Environment

Copy `.env.example` to `.env`.

```bash
cp .env.example .env
```

Add your required server-side credentials.

### 3. Install Dependencies

```bash
npm install
```

### 4. Start Backend

```bash
npm start
```

### 5. Run Frontend

Serve the static frontend through a local development server.

Update `API_BASE` in `app.js` to point to your local backend.

Use HTTPS where required by browser features such as camera access, microphone access, and service workers.

---

## Deployment

### Backend — Render

1. Create a Web Service connected to `aojashvishah/zynora-ai`.
2. Root directory: repository root.
3. Build command: `npm install`.
4. Start command: `npm start`.
5. Add environment variables from `.env.example`.
6. Deploy the backend.
7. Check deployment logs and service health.

[Render Dashboard](https://render.com/)

### Frontend — GitHub Pages

1. Push project files to the `main` branch.
2. Open repository Settings → Pages.
3. Select deployment from `main` branch.
4. Select `/ (root)`.
5. Save configuration.
6. Verify the published website.
7. Configure Firebase authorized domains and Google OAuth origins.

[GitHub Pages Guide](https://pages.github.com/)

---

## Firebase Configuration

ZYNORA AI uses an independent Firebase project named `zynora-ai`.

1. Create or select the Firebase project.
2. Enable Email/Password authentication.
3. Enable Google authentication.
4. Add the GitHub Pages hostname to Authorized Domains.
5. Create or enable Cloud Firestore.
6. Review and deploy `firestore.rules`.
7. Configure Firebase web app settings in `app.js`.
8. Configure Firebase Admin credentials in Render.

**Important:** Firebase web configuration is not a replacement for Firestore security rules.

Never expose the service-account private key in frontend code or Git commits.

[Firebase Console](https://console.firebase.google.com/)

---

## Google Workspace OAuth Setup

Create a Google Cloud project and configure an OAuth consent screen and a Web Application OAuth client.

### OAuth Callback URI

```text
https://zynora-ai-eios.onrender.com/api/google/oauth/callback
```

### Required Environment Variables

```env
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_OAUTH_STATE_SECRET=
GOOGLE_TOKEN_ENCRYPTION_KEY=
```

### Configuration Requirements

- Use the exact callback URI.
- Add the frontend origin where required.
- Use a strong OAuth state secret of at least 32 characters.
- Use a 32-byte token encryption key encoded as 64 hexadecimal characters.
- Enable required Google APIs.
- Request only necessary OAuth scopes.
- Keep the consent screen in testing until publishing requirements are completed.

[Google Cloud Console](https://console.cloud.google.com/)

---

## AI Provider Configuration

Create provider credentials and configure them in the backend environment.

```env
GROQ_API_KEY=
OPENROUTER_API_KEY=
GEMINI_API_KEY=
```

All private provider keys must remain server-side.

Never place private credentials inside `app.js` or public frontend files.

- [Groq Console](https://console.groq.com/)
- [OpenRouter](https://openrouter.ai/)
- [Gemini AI Studio](https://aistudio.google.com/)

---

## Environment Variables

The following variables are referenced in the project configuration. Check `.env.example` and the backend implementation for the exact requirements.

| Variable | Purpose |
|---|---|
| `GROQ_API_KEY` | Groq provider access |
| `OPENROUTER_API_KEY` | OpenRouter provider access |
| `GEMINI_API_KEY` | Gemini provider access |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Firebase Admin service account |
| `GOOGLE_CLIENT_ID` | Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth client secret |
| `GOOGLE_OAUTH_STATE_SECRET` | OAuth state protection |
| `GOOGLE_TOKEN_ENCRYPTION_KEY` | Google token encryption |

**Never publish actual secret values.**

---

## Security

Security is an essential part of a connected AI workspace.

- Keep API keys and OAuth secrets in backend environment variables.
- Never commit `.env` or service-account JSON files.
- Restrict Firestore access to authenticated users' own data.
- Validate authentication and authorization on protected backend routes.
- Protect OAuth state and securely handle stored tokens.
- Keep Google Workspace scopes limited to intended read-only operations.
- Review MCP server identity, requested tools, and permissions.
- Avoid exposing sensitive data in logs and error responses.
- Rotate credentials immediately if they are accidentally exposed.

---

## Repository Structure

```text
zynora-ai/
│
├── index.html
├── app.js
├── style.css
├── server.js
├── package.json
├── firestore.rules
├── manifest.webmanifest
├── sw.js
├── .env.example
├── public/
│   └── index.html
└── image assets/
```

The actual repository may contain additional assets or folders.

---

## Troubleshooting

| Issue | Things to Check |
|---|---|
| Frontend cannot reach backend | API_BASE, Render status, CORS |
| AI provider request fails | API key, model ID, provider availability |
| Firebase sign-in fails | Providers, authorized domains, Firebase config |
| Chat history does not load | Firestore rules and authentication |
| Google Workspace unavailable | OAuth callback, scopes, API enablement |
| Voice features do not work | Browser support and microphone permission |
| PWA does not install | Manifest, icons, service worker, HTTPS |

---

## Project Credits

<div align="center">

# ✦ ZYNORA AI

Designed as a personal multi-model AI workspace.

**Developer: SuMo 💗🧿**

</div>

---

## Disclaimer

ZYNORA AI is an independent project. Third-party services, APIs, model availability, authentication requirements, usage limits, and pricing are controlled by their respective providers.

Feature availability depends on correct configuration, deployment, permissions, and provider support.

---

<div align="center">

<img src="1797769308410.png" alt="ZYNORA AI Logo" width="110">

### Intelligence. Connectivity. Productivity.

<a href="https://aojashvishah.github.io/zynora-ai/">
<img src="https://img.shields.io/badge/EXPERIENCE%20ZYNORA%20AI-00D9E8?style=for-the-badge&logo=googlechrome&logoColor=101322">
</a>

<a href="https://github.com/aojashvishah/zynora-ai">
<img src="https://img.shields.io/badge/EXPLORE%20THE%20REPOSITORY-20232A?style=for-the-badge&logo=github&logoColor=white">
</a>

**Built for a more connected AI experience.**

</div>
