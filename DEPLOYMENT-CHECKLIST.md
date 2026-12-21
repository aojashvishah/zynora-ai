# ZYNORA AI deployment checklist

- [x] Confirmed GitHub Pages URL: `https://aojashvishah.github.io/zynora-ai/`.
- [ ] Create GitHub repository `aojashvishah/zynora-ai` and push this project.
- [ ] Enable GitHub Pages from `main` / root.
- [ ] Confirm the Render service URL `https://zynora-ai-eios.onrender.com` belongs to the new service.
- [ ] Configure Render environment variables from `.env.example` (real secrets only in Render).
- [ ] Create Firebase Admin service-account JSON for project `zynora-ai` and add to Render.
- [ ] Enable Firebase Email/Password + Google sign-in and create Firestore database.
- [ ] Publish `firestore.rules` to the new Firebase project.
- [ ] Add the final Pages hostname to Firebase Authorized domains.
- [ ] Create new Google OAuth Web client and configure callback URI on Render.
- [ ] Add new Groq, OpenRouter and Gemini API keys to Render.
- [ ] Test `/api/health`, sign-up, sign-in, chat, each provider, uploads, voice, history, Google OAuth and MCP.
