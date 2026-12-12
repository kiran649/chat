import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  FileDown,
  FileText,
  Printer,
  Trash2,
  MessageSquare,
  FileCode2,
  CheckCircle2,
  RotateCcw,
  Phone,
  Video,
  Mail,
  Loader2,
} from 'lucide-react';
import type {
  CallType,
  ChatDocument,
  ChatMessage,
  SenderRole,
} from '../types/chat';
import {
  ADMIN_EMAIL,
  auth,
  getGmailAccessToken,
  requestGmailSendAccess,
} from '../lib/firebase';
import {
  deleteConversation,
  logUserActivity,
  markConversationRead,
  sendMessage,
  subscribeToChat,
  subscribeToMessages,
  updateConversationStatus,
} from '../lib/chatService';
import { sendGmailAlert } from '../lib/gmailService';
import {
  exportConversationPdf,
  exportConversationTxt,
  formatTimestamp,
} from '../lib/exportDocument';
import { CallPanel } from './CallPanel';
import { MessageBubble } from './MessageBubble';
import { ChatInput } from './ChatInput';

interface ChatWindowProps {
  chatId: string;
  viewerRole: SenderRole;
  viewerName: string;
  onDeleted?: () => void;
}

export const ChatWindow: React.FC<ChatWindowProps> = ({
  chatId,
  viewerRole,
  viewerName,
  onDeleted,
}) => {
  const [chat, setChat] = useState<ChatDocument | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'chat' | 'document'>('chat');
  const [copiedId, setCopiedId] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [callTrigger, setCallTrigger] = useState<{
    type: CallType;
    seq: number;
  } | null>(null);
  const [confirmGmailAlert, setConfirmGmailAlert] = useState(false);
  const [sendingGmailAlert, setSendingGmailAlert] = useState(false);
  const [gmailAlertMsg, setGmailAlertMsg] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLoading(true);
    setError(null);

    const unsubChat = subscribeToChat(
      chatId,
      (docData) => {
        setChat(docData);
        setLoading(false);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      },
    );

    const unsubMessages = subscribeToMessages(
      chatId,
      (msgs) => {
        setMessages(msgs);
      },
      (err) => {
        setError(err.message);
      },
    );

    return () => {
      unsubChat();
      unsubMessages();
    };
  }, [chatId]);

  useEffect(() => {
    if (!chat || messages.length === 0) return;
    const hasUnread = messages.some((m) =>
      viewerRole === 'host' ? !m.readByAdmin : !m.readByVisitor,
    );
    if (hasUnread) {
      void markConversationRead(chatId, viewerRole, messages).catch(() => {
        // Non-blocking read sync
      });
    }
  }, [chatId, chat, messages, viewerRole]);

  useEffect(() => {
    if (viewMode === 'chat') {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, viewMode]);

  const handleCopyId = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleSend = async (text: string) => {
    await sendMessage(chatId, viewerRole, viewerName, text);
    if (auth.currentUser) {
      const preview = text.trim().replace(/\s+/g, ' ').slice(0, 120);
      void logUserActivity(
        auth.currentUser,
        'message_sent',
        `Sent message (${viewerRole}): "${preview}"`,
      ).catch(() => {});
    }
  };

  const handleExportPdf = () => {
    if (!chat) return;
    exportConversationPdf(chat, messages);
    if (auth.currentUser) {
      void logUserActivity(
        auth.currentUser,
        'export_pdf',
        `Exported PDF document (${chat.conversationId})`,
      ).catch(() => {});
    }
  };

  const handleExportTxt = () => {
    if (!chat) return;
    exportConversationTxt(chat, messages);
    if (auth.currentUser) {
      void logUserActivity(
        auth.currentUser,
        'export_txt',
        `Exported TXT document (${chat.conversationId})`,
      ).catch(() => {});
    }
  };

  const handleSendGmailNotice = async () => {
    if (!chat || !auth.currentUser) return;
    setSendingGmailAlert(true);
    setGmailAlertMsg(null);
    try {
      let token = getGmailAccessToken();
      if (!token) {
        token = await requestGmailSendAccess();
      }
      if (!token) {
        setGmailAlertMsg(
          'Gmail send permission was not granted. Please try again and allow Gmail send access.',
        );
        return;
      }

      const latest = messages[messages.length - 1];
      await sendGmailAlert({
        accessToken: token,
        to: ADMIN_EMAIL,
        subject: `[MINI CHAT.AI.STUDIO] Activity from ${chat.visitorName} (${chat.visitorEmail})`,
        bodyText: [
          `User: ${chat.visitorName}`,
          `Gmail: ${chat.visitorEmail}`,
          `Document ID: ${chat.conversationId}`,
          `Messages in thread: ${messages.length}`,
          latest
            ? `Latest message (${latest.senderName}): ${latest.text}`
            : 'No messages sent yet.',
          `Time: ${new Date().toISOString()}`,
        ].join('\n'),
      });
      await logUserActivity(
        auth.currentUser,
        'message_sent',
        `Sent Gmail alert to ${ADMIN_EMAIL} for ${chat.conversationId}`,
        true,
      ).catch(() => {});
      setConfirmGmailAlert(false);
      setGmailAlertMsg(`Gmail notification sent to ${ADMIN_EMAIL}.`);
    } catch (err) {
      setGmailAlertMsg(
        err instanceof Error
          ? err.message
          : 'Unable to send Gmail notification.',
      );
    } finally {
      setSendingGmailAlert(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!chat) return;
    const nextStatus = chat.status === 'open' ? 'resolved' : 'open';
    await updateConversationStatus(chatId, nextStatus);
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const docRefId = chat?.conversationId ?? chatId;
      await deleteConversation(chatId);
      if (auth.currentUser) {
        void logUserActivity(
          auth.currentUser,
          'conversation_deleted',
          `Deleted conversation document (${docRefId})`,
        ).catch(() => {});
      }
      if (onDeleted) onDeleted();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to delete conversation.',
      );
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-8 space-y-4">
        <div className="h-6 w-1/3 bg-slate-800 rounded" />
        <div className="h-4 w-2/3 bg-slate-800 rounded" />
        <div className="h-48 w-full bg-slate-800/60 rounded-lg" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-950/40 border border-red-800/70 rounded-xl p-6 text-sm text-red-200">
        {error}
      </div>
    );
  }

  if (!chat) {
    return (
      <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-8 text-center space-y-2">
        <h3 className="font-display text-lg font-semibold text-white">
          Conversation Not Found
        </h3>
        <p className="text-sm text-slate-400">
          This conversation may have been deleted or removed under our retention policy.
        </p>
      </div>
    );
  }

  return (
    <div className="print-document flex flex-col bg-slate-900/75 backdrop-blur-md border border-slate-800 rounded-xl overflow-hidden">
      {/* Header Toolbar */}
      <div className="border-b border-slate-800/80 px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-3 flex-wrap">
            <h2 className="font-display text-base sm:text-lg font-semibold text-white truncate">
              {viewerRole === 'host'
                ? `${chat.visitorName} (${chat.visitorEmail})`
                : `Direct Chat with ${ADMIN_EMAIL}`}
            </h2>
            <button
              type="button"
              onClick={() => void handleCopyId(chat.conversationId)}
              title="Copy Document ID"
              className="no-print inline-flex items-center gap-1.5 font-mono text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
            >
              <span>{chat.conversationId}</span>
              {copiedId ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-slate-500" />
              )}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
            <span>{chat.visitorEmail}</span>
            <span aria-hidden="true">·</span>
            <span
              className={
                chat.status === 'open' ? 'text-emerald-400' : 'text-amber-400'
              }
            >
              {chat.status === 'open' ? 'Open' : 'Resolved'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {messages.length} {messages.length === 1 ? 'message' : 'messages'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              Created {formatTimestamp(chat.createdAt)}
            </span>
          </div>
        </div>

        <div className="no-print flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              setCallTrigger({ type: 'voice', seq: Date.now() })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-200 border border-emerald-500/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Phone className="w-3.5 h-3.5" />
            <span>Voice Call</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setCallTrigger({ type: 'video', seq: Date.now() })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600/20 hover:bg-blue-600/30 text-blue-200 border border-blue-500/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Video className="w-3.5 h-3.5" />
            <span>Video Call</span>
          </button>

          {viewerRole === 'visitor' && (
            <button
              type="button"
              onClick={() => {
                setConfirmGmailAlert((v) => !v);
                setGmailAlertMsg(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-200 border border-indigo-500/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5" />
              <span>Email {ADMIN_EMAIL}</span>
            </button>
          )}

          <div className="flex items-center p-0.5 bg-slate-950/90 border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('chat')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'chat'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              <span>Live Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('document')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'document'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Document View</span>
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-100 border border-slate-700/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={handleExportTxt}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-100 border border-slate-700/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>TXT</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-100 border border-slate-700/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Print</span>
          </button>

          {viewerRole === 'host' && (
            <button
              type="button"
              onClick={() => void handleToggleStatus()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-200 border border-indigo-500/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {chat.status === 'open' ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Mark Resolved</span>
                </>
              ) : (
                <>
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reopen</span>
                </>
              )}
            </button>
          )}

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Delete conversation"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-red-300 hover:bg-red-950/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-2 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Explicit Confirmation Bar for Sending Gmail Alert */}
      {confirmGmailAlert && (
        <div className="no-print border-b border-slate-800/80 bg-indigo-950/40 px-4 sm:px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <span className="text-indigo-100">
            Send a Gmail notification from your account ({chat.visitorEmail}) to{' '}
            <span className="font-mono">{ADMIN_EMAIL}</span> with your activity summary?
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={sendingGmailAlert}
              onClick={() => void handleSendGmailNotice()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white cursor-pointer"
            >
              {sendingGmailAlert ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Sending...</span>
                </>
              ) : (
                <span>Confirm &amp; Send Gmail</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setConfirmGmailAlert(false)}
              className="px-2.5 py-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {gmailAlertMsg && (
        <div className="no-print border-b border-slate-800/80 bg-slate-950/60 px-4 sm:px-6 py-2.5 text-xs text-emerald-300">
          {gmailAlertMsg}
        </div>
      )}

      {/* In-Website Voice & Video Call Panel */}
      <CallPanel
        chatId={chatId}
        viewerRole={viewerRole}
        viewerName={viewerName}
        peerLabel={viewerRole === 'host' ? chat.visitorName : ADMIN_EMAIL}
        externalTrigger={callTrigger}
      />

      {/* Main Content Area: Live Chat vs Digital Document View */}
      {viewMode === 'chat' ? (
        <div className="flex-1 min-h-[380px] max-h-[540px] overflow-y-auto p-4 sm:p-6 space-y-5 bg-[#070B14]/40">
          {messages.length === 0 ? (
            <div className="h-64 flex flex-col items-center justify-center text-center space-y-2">
              <p className="text-sm font-medium text-slate-200">
                Your Gmail conversation document is open.
              </p>
              <p className="text-xs text-slate-400 max-w-md">
                Send a message below or start a Voice/Video Call directly inside the website.
              </p>
            </div>
          ) : (
            messages.map((msg) => (
              <MessageBubble key={msg.id} message={msg} viewerRole={viewerRole} />
            ))
          )}
          <div ref={bottomRef} />
        </div>
      ) : (
        <div className="flex-1 min-h-[380px] max-h-[540px] overflow-y-auto p-6 sm:p-8 bg-slate-950/60 space-y-6">
          <div className="border-b border-slate-800 pb-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-slate-500">Document ID: </span>
              <span className="font-mono text-slate-200">
                {chat.conversationId}
              </span>
            </div>
            <div>
              <span className="text-slate-500">Status: </span>
              <span className="text-slate-200 capitalize">{chat.status}</span>
            </div>
            <div>
              <span className="text-slate-500">Gmail Account: </span>
              <span className="text-slate-200">{chat.visitorEmail}</span>
            </div>
            <div>
              <span className="text-slate-500">Last Activity: </span>
              <span className="text-slate-200 tabular-nums">
                {formatTimestamp(chat.updatedAt)}
              </span>
            </div>
          </div>

          {messages.length === 0 ? (
            <p className="text-sm text-slate-400 italic">
              No messages recorded in this document yet.
            </p>
          ) : (
            <div className="space-y-5">
              {messages.map((msg, idx) => (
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
              ))}
            </div>
          )}
        </div>
      )}

      <ChatInput
        disabled={chat.status === 'resolved' && viewerRole === 'visitor'}
        disabledReason="This conversation was marked resolved by the owner."
        placeholder={
          viewerRole === 'host'
            ? `Reply to ${chat.visitorName}...`
            : 'Write a message...'
        }
        onSend={handleSend}
      />
    </div>
  );
};
