import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Lock,
  ArrowRight,
  Loader2,
  AlertCircle,
  Mail,
  Send,
  ShieldCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  ADMIN_EMAIL,
  formatGoogleAuthError,
  getGmailAccessToken,
  isVerifiedAdmin,
  requestGmailSendAccess,
  signInWithGoogle,
  switchGoogleAccount,
} from '../lib/firebase';
import { ensureUserChatDocument, logUserActivity } from '../lib/chatService';
import { sendGmailAlert } from '../lib/gmailService';
import { ChatWindow } from '../components/ChatWindow';
import type { ChatDocument, PlatformSettings } from '../types/chat';

interface AccessAndChatFlowProps {
  gateConfigured: boolean;
  gateUnlocked: boolean;
  gateRole: 'customer' | 'admin' | null;
  gateLoading: boolean;
  user: User | null;
  authReady: boolean;
  settings: PlatformSettings;
  onUnlock: (token: string, role: 'customer' | 'admin') => void;
  onConfiguredAndUnlock: (token: string, role: 'customer' | 'admin') => void;
  onLockGate: () => void;
  onOpenAdminInbox: () => void;
  onOpenPreviousChats: () => void;
  onOpenAiStudio: () => void;
}

export const AccessAndChatFlow: React.FC<AccessAndChatFlowProps> = ({
  gateConfigured,
  gateUnlocked,
  gateRole,
  gateLoading,
  user,
  authReady,
  settings,
  onUnlock,
  onConfiguredAndUnlock,
  onLockGate,
  onOpenAdminInbox,
  onOpenPreviousChats,
  onOpenAiStudio,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const loggedSessionKeyRef = useRef<string | null>(null);

  const [chatDoc, setChatDoc] = useState<ChatDocument | null>(null);
  const [loadingChat, setLoadingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const [showGmailNoticePrompt, setShowGmailNoticePrompt] = useState(true);
  const [sendingLoginNotice, setSendingLoginNotice] = useState(false);
  const [loginNoticeFeedback, setLoginNoticeFeedback] = useState<string | null>(
    null,
  );

  // Once unlocked and signed in with Google:
  // - If admin secret code was entered AND verified owner Google account -> open Admin Workspace
  // - If customer secret code was entered -> open Customer Direct Chat page
  useEffect(() => {
    if (!gateUnlocked || !gateRole || !authReady || !user) {
      setChatDoc(null);
      loggedSessionKeyRef.current = null;
      return;
    }

    if (gateRole === 'admin') {
      if (!isVerifiedAdmin(user)) {
        setChatDoc(null);
        return;
      }
      const sessionKey = `${user.uid}:admin`;
      if (loggedSessionKeyRef.current !== sessionKey) {
        loggedSessionKeyRef.current = sessionKey;
        void logUserActivity(
          user,
          'login',
          'Signed in with admin access code (owner verified)',
        ).catch(() => {});
      }
      onOpenAdminInbox();
      return;
    }

    const sessionKey = `${user.uid}:customer`;
    if (loggedSessionKeyRef.current !== sessionKey) {
      loggedSessionKeyRef.current = sessionKey;
      setShowGmailNoticePrompt(true);
      setLoginNoticeFeedback(null);
      void logUserActivity(
        user,
        'login',
        'Signed in with Google account',
      ).catch(() => {});
    }

    let cancelled = false;
    setLoadingChat(true);
    setChatError(null);

    void ensureUserChatDocument(user)
      .then((docData) => {
        if (!cancelled) {
          setChatDoc(docData);
          setLoadingChat(false);
          void logUserActivity(
            user,
            'chat_opened',
            `Opened customer chat (${docData.conversationId})`,
          ).catch(() => {});
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setChatError(
            err instanceof Error
              ? err.message
              : 'Unable to open your Gmail chat document.',
          );
          setLoadingChat(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [gateUnlocked, gateRole, authReady, user, onOpenAdminInbox]);

  const handleGateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim();
    if (!cleaned) {
      setGateError('Please enter the secret code.');
      return;
    }

    setSubmitting(true);
    setGateError(null);

    const endpoint = gateConfigured ? '/api/gate/verify' : '/api/gate/setup';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleaned }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        role?: 'customer' | 'admin';
        error?: string;
      };
      if (!res.ok || !data.token) {
        setGateError(data.error || 'Invalid secret code.');
        return;
      }
      const verifiedRole = data.role === 'admin' ? 'admin' : 'customer';
      setCodeInput('');
      if (gateConfigured) {
        onUnlock(data.token, verifiedRole);
      } else {
        onConfiguredAndUnlock(data.token, verifiedRole);
      }
    } catch {
      setGateError('Network error verifying secret code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualGoogleSignIn = async () => {
    setGoogleSigningIn(true);
    setGoogleError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setGoogleError(formatGoogleAuthError(err));
    } finally {
      setGoogleSigningIn(false);
    }
  };

  if (gateLoading) {
    return (
      <div className="max-w-md mx-auto px-4 py-24 text-center text-sm text-slate-400">
        Loading access gate...
      </div>
    );
  }

  // 1. Unified Secret Code Gate (single input detects customer vs admin code automatically)
  if (!gateUnlocked) {
    return (
      <div className="relative overflow-hidden min-h-[calc(100vh-9rem)] flex items-center justify-center px-4 py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[720px] h-[360px] rounded-full bg-gradient-to-tr from-blue-600/20 via-indigo-600/15 to-purple-600/15 blur-3xl"
        />

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="relative w-full max-w-md bg-slate-900/75 backdrop-blur-md border border-slate-800 rounded-xl p-6 sm:p-8 space-y-6"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-white">
                {gateConfigured ? 'Enter Secret Code' : 'Set Secret Entry Code'}
              </h1>
              <p className="text-xs text-slate-400">
                Enter your secret access code to continue with Google.
              </p>
            </div>
          </div>

          {gateError && (
            <div
              className="flex items-start gap-2.5 rounded-lg bg-red-950/50 border border-red-800/70 p-3 text-xs text-red-200"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{gateError}</span>
            </div>
          )}

          <form onSubmit={(e) => void handleGateSubmit(e)} className="space-y-4">
            <div>
              <label
                htmlFor="secret-entry-code"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Secret Access Code
              </label>
              <input
                id="secret-entry-code"
                type="password"
                inputMode="numeric"
                autoFocus
                autoComplete="off"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="Enter secret code"
                className="w-full font-mono text-base tracking-widest rounded-lg bg-slate-950/90 border border-slate-800 px-4 py-3 text-white placeholder:text-slate-600 placeholder:tracking-normal focus:outline-none focus:border-blue-500 transition-colors"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white transition-all cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying...</span>
                </>
              ) : (
                <>
                  <span>
                    {gateConfigured ? 'Continue' : 'Save Code & Continue'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        </motion.div>
      </div>
    );
  }

  // 2. Google Sign-In Step (Sole Auth Choice)
  if (!authReady || !user) {
    return (
      <div className="relative overflow-hidden min-h-[calc(100vh-9rem)] flex items-center justify-center px-4 py-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[720px] h-[360px] rounded-full bg-gradient-to-tr from-blue-600/20 via-indigo-600/15 to-purple-600/15 blur-3xl"
        />

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="relative w-full max-w-md bg-slate-900/75 backdrop-blur-md border border-slate-800 rounded-xl p-6 sm:p-8 space-y-6"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-300">
              {gateRole === 'admin' ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <Mail className="w-5 h-5" />
              )}
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-white">
                {gateRole === 'admin'
                  ? 'Verify Owner Google Account'
                  : `Chat Directly with ${ADMIN_EMAIL}`}
              </h1>
              <p className="text-xs text-slate-400">
                {gateRole === 'admin'
                  ? `Sign in with ${ADMIN_EMAIL} to open your Owner Workspace.`
                  : `Anyone with a Google / Gmail account can sign in here to connect and chat directly with ${ADMIN_EMAIL}.`}
              </p>
            </div>
          </div>

          {googleError && (
            <div
              className="flex items-start gap-2.5 rounded-lg bg-amber-950/50 border border-amber-800/70 p-3 text-xs text-amber-200"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{googleError}</span>
            </div>
          )}

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              disabled={googleSigningIn || !authReady}
              onClick={() => void handleManualGoogleSignIn()}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-lg text-sm font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white transition-all cursor-pointer"
            >
              {googleSigningIn ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Continuing with Google...</span>
                </>
              ) : (
                <>
                  <span>Continue with Google Account</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>

            <button
              type="button"
              disabled={googleSigningIn || !authReady}
              onClick={() => {
                setGoogleSigningIn(true);
                setGoogleError(null);
                void switchGoogleAccount()
                  .catch((err) => {
                    setGoogleError(formatGoogleAuthError(err));
                  })
                  .finally(() => setGoogleSigningIn(false));
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-200 transition-colors cursor-pointer"
            >
              <span>Choose a Different Google Account</span>
            </button>
          </div>

          <div className="text-center">
            <button
              type="button"
              onClick={onLockGate}
              className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Re-enter secret code
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  // 2b. Exclusive Owner Google Account Enforcement when Admin Code was entered
  if (gateRole === 'admin' && !isVerifiedAdmin(user)) {
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="bg-slate-900/75 backdrop-blur-md border border-slate-800 rounded-xl p-8 space-y-5">
          <div className="w-11 h-11 rounded-lg bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-xl font-bold text-white">
              Owner Google Account Required
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              You are signed in as <span className="font-mono text-white">{user.email}</span>. That access code is strictly restricted to <span className="font-mono text-blue-300">{ADMIN_EMAIL}</span>.
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void switchGoogleAccount()}
              className="w-full px-4 py-2.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white cursor-pointer"
            >
              Switch Google Account to {ADMIN_EMAIL}
            </button>
            <button
              type="button"
              onClick={onLockGate}
              className="w-full px-4 py-2.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
            >
              Re-enter Secret Code
            </button>
          </div>
        </div>
      </div>
    );
  }

  const handleConfirmLoginNotice = async () => {
    if (!user || !chatDoc) return;
    setSendingLoginNotice(true);
    setLoginNoticeFeedback(null);
    try {
      let token = getGmailAccessToken();
      if (!token) {
        token = await requestGmailSendAccess();
      }
      if (!token) {
        setLoginNoticeFeedback(
          'Gmail send access is needed to deliver the notice. Please retry and allow Gmail send.',
        );
        return;
      }

      await sendGmailAlert({
        accessToken: token,
        to: ADMIN_EMAIL,
        subject: `[MINI CHAT.AI.STUDIO] Customer Login: ${chatDoc.visitorName} (${chatDoc.visitorEmail})`,
        bodyText: [
          'Customer Login & Session Activity Notice',
          `Name: ${chatDoc.visitorName}`,
          `Gmail: ${chatDoc.visitorEmail}`,
          `Document ID: ${chatDoc.conversationId}`,
          `Timestamp: ${new Date().toISOString()}`,
        ].join('\n'),
      });
      await logUserActivity(
        user,
        'login',
        `Sent Gmail login notification to ${ADMIN_EMAIL}`,
        true,
      ).catch(() => {});
      setShowGmailNoticePrompt(false);
      setLoginNoticeFeedback(`Login activity notice sent to ${ADMIN_EMAIL}.`);
    } catch (err) {
      setLoginNoticeFeedback(
        err instanceof Error
          ? err.message
          : 'Unable to send Gmail login notification.',
      );
    } finally {
      setSendingLoginNotice(false);
    }
  };

  // 3. Customer Direct 1-on-1 Gmail Chat Document
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Direct Chat with {ADMIN_EMAIL}
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Signed in as {user.email} · Connected directly to{' '}
            <a
              href={`mailto:${ADMIN_EMAIL}`}
              className="text-blue-400 hover:text-blue-300 underline"
            >
              {ADMIN_EMAIL}
            </a>{' '}
            · Saved automatically
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={onOpenAiStudio}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            AI Studio
          </button>
          <button
            type="button"
            onClick={onOpenPreviousChats}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Previous Chats
          </button>
          <button
            type="button"
            onClick={onLockGate}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-700/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Change Code
          </button>
          <button
            type="button"
            onClick={() => void switchGoogleAccount()}
            className="text-xs font-medium text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Switch Google Account
          </button>
        </div>
      </div>

      {showGmailNoticePrompt && chatDoc && (
        <div className="rounded-xl bg-slate-900/80 border border-indigo-500/35 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="text-slate-200">
            Send a direct Gmail notice to <span className="font-mono text-indigo-300">{ADMIN_EMAIL}</span> letting them know you signed in and opened chat?
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={sendingLoginNotice}
              onClick={() => void handleConfirmLoginNotice()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              {sendingLoginNotice ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Sending...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Confirm &amp; Notify Owner</span>
                </>
              )}
            </button>
            <a
              href={`mailto:${ADMIN_EMAIL}?subject=${encodeURIComponent(
                `[MINI CHAT.AI.STUDIO] Customer Login: ${chatDoc.visitorName} (${chatDoc.visitorEmail})`,
              )}&body=${encodeURIComponent(
                `Signed in and opened chat (${chatDoc.conversationId}).`,
              )}`}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 whitespace-nowrap shrink-0"
            >
              Open Email App
            </a>
            <button
              type="button"
              onClick={() => setShowGmailNoticePrompt(false)}
              className="px-2.5 py-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {loginNoticeFeedback && (
        <div className="rounded-lg bg-emerald-950/40 border border-emerald-800/70 px-4 py-2.5 text-xs text-emerald-200">
          {loginNoticeFeedback}
        </div>
      )}

      {chatError && (
        <div className="rounded-lg bg-red-950/50 border border-red-800/70 p-4 text-sm text-red-200">
          {chatError}
        </div>
      )}

      {loadingChat || !chatDoc ? (
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-10 text-center text-sm text-slate-400">
          Opening your Gmail conversation document...
        </div>
      ) : (
        <ChatWindow
          chatId={chatDoc.id}
          viewerRole="visitor"
          viewerName={chatDoc.visitorName}
          onDeleted={() => {
            setChatDoc(null);
            void ensureUserChatDocument(user).then(setChatDoc);
          }}
        />
      )}
    </div>
  );
};
