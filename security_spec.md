# Security Specification: MINI CHAT.AI.STUDIO

## 1. Data Invariants
1. **Verified Admin Identity**: Administrative access is strictly restricted to the sole verified owner Google account (`bharadwajkirann7@gmail.com`) with `email_verified == true`.
2. **Verified Google Ownership**: Every conversation document lives at `/chats/{chatId}` where `chatId == request.auth.uid`. Reads and writes require verified Google Auth.
3. **Activity Audit Isolation**: `/activity_logs/{logId}` allows verified users to append only their own attributed log entry (`actorUid == request.auth.uid`, `actorEmail == request.auth.token.email`), while `get`, `list`, `update`, and `delete` are strictly restricted to `isAdmin()`.
4. **WebRTC Call Signaling Isolation**: `/chats/{chatId}/calls/{callId}` and ICE candidate subcollections are strictly accessible only to `isAdmin()` or `isChatOwner(chatId)`.
5. **Gmail Send Confirmation**: Sending direct Gmail notifications to `bharadwajkirann7@gmail.com` via `https://www.googleapis.com/auth/gmail.send` always requires explicit user confirmation and keeps the OAuth access token strictly in JS memory.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Chat Read**: `get /chats/{uid}` without Firebase Auth -> DENIED.
2. **Cross-User Chat Read**: User A `get /chats/{userB_uid}` -> DENIED.
3. **Non-Admin Activity Log Read/List**: User A `get` or `list /activity_logs` -> DENIED.
4. **Forged Activity Log Attribution**: User A `create /activity_logs/{id}` with `actorUid: userB_uid` or forged `actorEmail` -> DENIED.
5. **Unverified Admin Email Spoof**: Token with `email == 'bharadwajkirann7@gmail.com'` and `email_verified == false` -> DENIED.
6. **Cross-User Call Signaling Hijack**: User A `create` or `get` under `/chats/{userB_uid}/calls/{callId}` -> DENIED.
7. **Oversized SDP / Call Poisoning**: `offerSdp.size() > 20000` -> DENIED.
8. **Shadow Field Injection**: `create /chats/{uid}` or `/activity_logs/{id}` with extra `isAdmin: true` -> DENIED.
9. **Forged Timestamp**: `create` with `createdAt != request.time` -> DENIED.
10. **Host Message Spoofing**: Visitor `create /chats/{uid}/messages/m1` with `sender: 'host'` -> DENIED.
11. **Resolved Chat Visitor Write**: Visitor `create` message on a `resolved` conversation -> DENIED.
12. **Unauthorized Settings Mutation**: Visitor `write` on `/settings/platform` -> DENIED.
