import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Lock,
  ArrowRight,
  Loader2,
  AlertCircle,
  FileDown,
  FileText,
  Printer,
  MessageSquare,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { isVerifiedAdmin } from '../lib/firebase';
import {
  ensureUserChatDocument,
  logUserActivity,
  subscribeToAllChats,
  subscribeToMessages,
} from '../lib/chatService';
import {
  exportConversationPdf,
  exportConversationTxt,
  formatTimestamp,
} from '../lib/exportDocument';
import type { ChatDocument, ChatMessage, PlatformSettings } from '../types/chat';

interface PreviousChatsPageProps {
  user: User;
  settings: PlatformSettings;
  onBackToLiveChat: () => void;
}

export const PreviousChatsPage: React.FC<PreviousChatsPageProps> = ({
  user,
  settings,
  onBackToLiveChat,
}) => {
  const [codeInput, setCodeInput] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [historyUnlocked, setHistoryUnlocked] = useState(false);
  const [verifiedRole, setVerifiedRole] = useState<'customer' | 'admin' | null>(
    null,
  );

  const [chats, setChats] = useState<ChatDocument[]>([]);
  const [selectedChat, setSelectedChat] = useState<ChatDocument | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingDocs, setLoadingDocs] = useState(false);

  const admin = verifiedRole === 'admin' && isVerifiedAdmin(user);

  const handleVerifySecretCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = codeInput.trim();
    if (!cleaned) {
      setVerifyError('Please enter the secret code.');
      return;
    }

    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await fetch('/api/gate/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: cleaned }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        role?: 'customer' | 'admin';
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setVerifyError(data.error || 'Invalid secret code.');
        return;
      }
      const nextRole = data.role === 'admin' ? 'admin' : 'customer';
      setCodeInput('');
      setVerifiedRole(nextRole);
      setHistoryUnlocked(true);
      void logUserActivity(
        user,
        'previous_chats_unlocked',
        'Verified secret code to view saved previous chats',
      ).catch(() => {});
    } catch {
      setVerifyError('Unable to verify secret code right now.');
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    if (!historyUnlocked) return;
    setLoadingDocs(true);

    if (admin) {
      const unsub = subscribeToAllChats(
        (list) => {
          setChats(list);
          setSelectedChat((prev) =>
            prev ? list.find((c) => c.id === prev.id) ?? list[0] ?? null : list[0] ?? null,
          );
          setLoadingDocs(false);
        },
        () => {
          setLoadingDocs(false);
        },
      );
      return () => unsub();
    }

    let active = true;
    void ensureUserChatDocument(user)
      .then((docData) => {
        if (!active) return;
        setChats([docData]);
        setSelectedChat(docData);
        setLoadingDocs(false);
      })
      .catch(() => {
        if (active) setLoadingDocs(false);
      });

    return () => {
      active = false;
    };
  }, [historyUnlocked, admin, user]);

  useEffect(() => {
    if (!historyUnlocked || !selectedChat) {
      setMessages([]);
      return;
    }

    const unsub = subscribeToMessages(selectedChat.id, (msgs) => {
      setMessages(msgs);
    });
    return () => unsub();
  }, [historyUnlocked, selectedChat?.id]);

  // Step 1: Always require re-entering the same secret login code for Previous Chats
  if (!historyUnlocked) {
    return (
      <div className="relative overflow-hidden min-h-[calc(100vh-10rem)] flex items-center justify-center px-4 py-12">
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
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-white">
                Unlock Previous Chats
              </h1>
              <p className="text-xs text-slate-400">
                Enter your secret access code again to open saved chat documents.
              </p>
            </div>
          </div>

          {verifyError && (
            <div
              className="flex items-start gap-2.5 rounded-lg bg-red-950/50 border border-red-800/70 p-3 text-xs text-red-200"
              role="alert"
            >
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{verifyError}</span>
            </div>
          )}

          <form
            onSubmit={(e) => void handleVerifySecretCode(e)}
            className="space-y-4"
          >
            <div>
              <label
                htmlFor="previous-chats-secret-code"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Secret Code
              </label>
              <input
                id="previous-chats-secret-code"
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
              disabled={verifying}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white transition-all cursor-pointer"
            >
              {verifying ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying...</span>
                </>
              ) : (
                <>
                  <span>Open Previous Chats</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="pt-1 text-center">
            <button
              type="button"
              onClick={onBackToLiveChat}
              className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
            >
              Return to current chat
            </button>
          </div>
        </motion.div>
      </div>
    );
  }

  // Step 2: Unlocked Saved Previous Chat Documents
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="no-print flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Previous Chat Documents
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {admin
              ? `Archive of all saved Gmail visitor chats (${chats.length})`
              : `Saved conversation history for ${user.email} with ${settings.hostDisplayName}`}
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToLiveChat}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <MessageSquare className="w-3.5 h-3.5" />
          <span>Continue in Live Chat</span>
        </button>
      </div>

      {loadingDocs ? (
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-10 text-center text-sm text-slate-400">
          Loading saved conversation documents...
        </div>
      ) : !selectedChat ? (
        <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-10 text-center text-sm text-slate-400">
          No previous chat documents found yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {admin && chats.length > 1 && (
            <div className="no-print lg:col-span-4 bg-slate-900/70 border border-slate-800 rounded-xl divide-y divide-slate-800/80 max-h-[600px] overflow-y-auto">
              {chats.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedChat(c)}
                  className={`w-full text-left p-4 space-y-1 transition-colors cursor-pointer ${
                    selectedChat.id === c.id
                      ? 'bg-slate-800/80'
                      : 'hover:bg-slate-800/40'
                  }`}
                >
                  <div className="font-medium text-sm text-white truncate">
                    {c.visitorName}
                  </div>
                  <div className="text-xs text-slate-400 truncate">
                    {c.visitorEmail}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {c.messageCount} msgs · {formatTimestamp(c.updatedAt)}
                  </div>
                </button>
              ))}
            </div>
          )}

          <div
            className={`${
              admin && chats.length > 1 ? 'lg:col-span-8' : 'lg:col-span-12'
            } print-document bg-slate-900/75 border border-slate-800 rounded-xl overflow-hidden`}
          >
            <div className="border-b border-slate-800 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="font-display text-base font-semibold text-white">
                  {selectedChat.visitorName} · {selectedChat.conversationId}
                </div>
                <div className="text-xs text-slate-400 tabular-nums">
                  {selectedChat.visitorEmail} · Created{' '}
                  {formatTimestamp(selectedChat.createdAt)} ·{' '}
                  {messages.length}{' '}
                  {messages.length === 1 ? 'message' : 'messages'}
                </div>
              </div>

              <div className="no-print flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    exportConversationPdf(selectedChat, messages);
                    void logUserActivity(
                      user,
                      'export_pdf',
                      `Exported PDF from Previous Chats (${selectedChat.conversationId})`,
                    ).catch(() => {});
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700/70 cursor-pointer"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    exportConversationTxt(selectedChat, messages);
                    void logUserActivity(
                      user,
                      'export_txt',
                      `Exported TXT from Previous Chats (${selectedChat.conversationId})`,
                    ).catch(() => {});
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700/70 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>TXT</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700/70 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
              </div>
            </div>

            <div className="p-6 space-y-5 max-h-[540px] overflow-y-auto bg-slate-950/50">
              {messages.length === 0 ? (
                <p className="text-sm text-slate-400 italic">
                  No previous messages have been saved in this document yet.
                </p>
              ) : (
                messages.map((msg, idx) => (
                  <div
                    key={msg.id}
                    className="pb-4 border-b border-slate-800/60 last:border-b-0 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-4 text-xs">
                      <span className="font-semibold text-slate-200">
                        {String(idx + 1).padStart(2, '0')}. {msg.senderName} (
                        {msg.sender === 'host' ? 'Owner' : 'Visitor'})
                      </span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {formatTimestamp(msg.createdAt)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                      {msg.text}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
