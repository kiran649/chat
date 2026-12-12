# MINI CHAT.AI.STUDIO

**Tagline:** *Your Conversations. Your Code. Your History.*

A secret-code-gated, Google-authenticated 1-on-1 messaging application built with React, TypeScript, Tailwind CSS, Express, jsPDF, and Firebase (Cloud Firestore & Firebase Authentication).

## Access & Chat Flow
1. **Two Login Activities (Customer & Admin)**:
   - **Customer Login**: Enter the customer secret code (`APP_ACCESS_CODE`, or claim on first run) and sign in with Google to connect directly to `bharadwajkirann7@gmail.com`.
   - **Admin Login**: Restricted exclusively to the verified owner Google account (`bharadwajkirann7@gmail.com`) plus the admin secret code (`ADMIN_ACCESS_CODE`, or claim on first run).
2. **Persistent Chat Document & In-Website Voice/Video Calls**: Each verified Gmail user's chat history is saved automatically at `/chats/{uid}` and reloads whenever they sign back in, with **Live Chat**, **Document View**, **Voice Call**, **Video Call**, **Email bharadwajkirann7@gmail.com**, **PDF**, **TXT**, and **Print** options.
3. **Owner Admin Workspace & Gmail Activity Alerts**: Signing in via **Admin Login** opens the live **Owner Inbox**, **Overview**, **Chat Management**, **Activity & Alerts** feed, and **Retention Settings**, with real-time user login/activity logging and Gmail notifications.

## Environment Variables
Set `APP_ACCESS_CODE` and `ADMIN_ACCESS_CODE` in **Settings → Secrets** (see `.env.example`), or claim them on first load.
