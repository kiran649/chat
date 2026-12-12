import React, { useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  Search,
  MessageSquare,
  FileDown,
  FileText,
  Trash2,
  ExternalLink,
  CheckCircle2,
  Save,
  Loader2,
  AlertCircle,
  Mail,
  Send,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  ADMIN_EMAIL,
  formatGoogleAuthError,
  getGmailAccessToken,
  isVerifiedAdmin,
  logOut,
  requestGmailSendAccess,
  signInWithGoogle,
} from '../lib/firebase';
import {
  deleteConversation,
  getOrCreateAdminProfile,
  markActivityLogsNotified,
  savePlatformSettings,
  subscribeToActivityLogs,
  subscribeToAllChats,
  subscribeToMessages,
  updateAdminDisplayName,
} from '../lib/chatService';
import { sendGmailAlert } from '../lib/gmailService';
import {
  exportConversationPdf,
  exportConversationTxt,
  formatTimestamp,
} from '../lib/exportDocument';
import { AdminSidebar } from '../components/AdminSidebar';
import { ChatWindow } from '../components/ChatWindow';
import type {
  ActivityEventType,
  ActivityLog,
  AdminProfile,
  ChatDocument,
  PlatformSettings,
} from '../types/chat';

interface AdminWorkspaceProps {
  currentPath: string;
  user: User | null;
  authReady: boolean;
  settings: PlatformSettings;
  onSettingsSaved: (updated: PlatformSettings) => void;
  onNavigate: (path: string) => void;
}

export const AdminWorkspace: React.FC<AdminWorkspaceProps> = ({
  currentPath,
  user,
  authReady,
  settings,
  onSettingsSaved,
  onNavigate,
}) => {
  const [chats, setChats] = useState<ChatDocument[]>([]);
  const [chatsLoading, setChatsLoading] = useState(true);
  const [chatsError, setChatsError] = useState<string | null>(null);
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);

  const [selectedChatId, setSelectedChatId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'open' | 'resolved' | 'unread'
  >('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [profileName, setProfileName] = useState('');
  const [hostDisplayName, setHostDisplayName] = useState(settings.hostDisplayName);
  const [retentionDays, setRetentionDays] = useState(settings.retentionDays);
  const [acceptingNewChats, setAcceptingNewChats] = useState(
    settings.acceptingNewChats,
  );
  const [supportNotice, setSupportNotice] = useState(settings.supportNotice);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsSavedMsg, setSettingsSavedMsg] = useState<string | null>(null);

  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [activityLoading, setActivityLoading] = useState(true);
  const [confirmReportSend, setConfirmReportSend] = useState(false);
  const [sendingReport, setSendingReport] = useState(false);
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const [reportError, setReportError] = useState<string | null>(null);

  const adminAuthorized = isVerifiedAdmin(user);

  useEffect(() => {
    setHostDisplayName(settings.hostDisplayName);
    setRetentionDays(settings.retentionDays);
    setAcceptingNewChats(settings.acceptingNewChats);
    setSupportNotice(settings.supportNotice);
  }, [settings]);

  useEffect(() => {
    if (!authReady || !adminAuthorized || !user) {
      setChats([]);
      setChatsLoading(false);
      setActivityLogs([]);
      setActivityLoading(false);
      return;
    }

    setChatsLoading(true);
    setChatsError(null);
    setActivityLoading(true);

    void getOrCreateAdminProfile(user)
      .then((profile) => {
        setAdminProfile(profile);
        setProfileName(profile.displayName);
      })
      .catch(() => {
        // Non-fatal profile fetch error
      });

    const unsub = subscribeToAllChats(
      (list) => {
        setChats(list);
        setChatsLoading(false);
        setSelectedChatId((prev) => {
          if (prev && list.some((c) => c.id === prev)) return prev;
          return list[0]?.id ?? null;
        });
      },
      (err) => {
        setChatsError(err.message);
        setChatsLoading(false);
      },
    );

    const unsubLogs = subscribeToActivityLogs(
      (logs) => {
        setActivityLogs(logs);
        setActivityLoading(false);
      },
      () => {
        setActivityLoading(false);
      },
    );

    return () => {
      unsub();
      unsubLogs();
    };
  }, [authReady, adminAuthorized, user]);

  const unnotifiedLogs = useMemo(
    () => activityLogs.filter((l) => !l.emailNotified),
    [activityLogs],
  );

  const metrics = useMemo(() => {
    const totalConversations = chats.length;
    const totalMessages = chats.reduce((acc, c) => acc + c.messageCount, 0);
    const activeConversations = chats.filter((c) => c.status === 'open').length;
    const unreadConversations = chats.filter((c) => c.unreadByAdmin > 0).length;
    return {
      totalConversations,
      totalMessages,
      activeConversations,
      unreadConversations,
    };
  }, [chats]);

  const filteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return chats.filter((chat) => {
      if (statusFilter === 'open' && chat.status !== 'open') return false;
      if (statusFilter === 'resolved' && chat.status !== 'resolved') return false;
      if (statusFilter === 'unread' && chat.unreadByAdmin === 0) return false;
      if (!q) return true;
      return (
        chat.conversationId.toLowerCase().includes(q) ||
        chat.visitorName.toLowerCase().includes(q) ||
        chat.visitorEmail.toLowerCase().includes(q) ||
        chat.lastMessagePreview.toLowerCase().includes(q)
      );
    });
  }, [chats, searchQuery, statusFilter]);

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
      if (currentPath === '/admin/login') {
        onNavigate('/admin/inbox');
      }
    } catch (err) {
      setAuthError(formatGoogleAuthError(err));
    } finally {
      setSigningIn(false);
    }
  };

  const handleExportRow = (chat: ChatDocument, format: 'pdf' | 'txt') => {
    const unsub = subscribeToMessages(chat.id, (msgs) => {
      unsub();
      if (format === 'pdf') {
        exportConversationPdf(chat, msgs);
      } else {
        exportConversationTxt(chat, msgs);
      }
    });
  };

  const handleDeleteRow = async (chatId: string) => {
    await deleteConversation(chatId);
    setConfirmDeleteId(null);
    if (selectedChatId === chatId) {
      setSelectedChatId(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSavingSettings(true);
    setSettingsSavedMsg(null);
    try {
      if (profileName.trim() && adminProfile) {
        await updateAdminDisplayName(user.uid, profileName);
      }
      await savePlatformSettings({
        hostDisplayName,
        retentionDays,
        acceptingNewChats,
        supportNotice,
      });
      onSettingsSaved({
        hostDisplayName,
        retentionDays,
        acceptingNewChats,
        supportNotice,
        updatedAt: null,
      });
      setSettingsSavedMsg('Platform settings and retention policy saved.');
    } finally {
      setSavingSettings(false);
    }
  };

  const formatEventLabel = (eventType: ActivityEventType): string => {
    switch (eventType) {
      case 'login':
        return 'Signed In';
      case 'chat_opened':
        return 'Opened Chat';
      case 'message_sent':
        return 'Sent Message';
      case 'export_pdf':
        return 'Exported PDF';
      case 'export_txt':
        return 'Exported TXT';
      case 'call_started':
        return 'Started Call';
      case 'call_ended':
        return 'Ended Call';
      case 'previous_chats_unlocked':
        return 'Unlocked History';
      case 'conversation_deleted':
        return 'Deleted Chat';
      default:
        return eventType;
    }
  };

  const handleSendActivityDigest = async () => {
    const logsToSend =
      unnotifiedLogs.length > 0
        ? unnotifiedLogs.slice(0, 25)
        : activityLogs.slice(0, 15);
    if (logsToSend.length === 0) return;

    setSendingReport(true);
    setReportError(null);
    setReportStatus(null);
    try {
      let token = getGmailAccessToken();
      if (!token) {
        token = await requestGmailSendAccess();
      }
      if (!token) {
        setReportError(
          'Gmail send permission was not granted. Please retry and allow Gmail send access.',
        );
        return;
      }

      const lines = logsToSend.map(
        (log, i) =>
          `${i + 1}. [${formatTimestamp(log.createdAt)}] ${log.actorName} (${log.actorEmail}) — ${formatEventLabel(log.eventType)}: ${log.details}`,
      );

      await sendGmailAlert({
        accessToken: token,
        to: ADMIN_EMAIL,
        subject: `[MINI CHAT.AI.STUDIO] Activity Report (${logsToSend.length} events)`,
        bodyText: [
          `MINI CHAT.AI.STUDIO Activity Digest for ${ADMIN_EMAIL}`,
          `Generated: ${new Date().toISOString()}`,
          `Events included: ${logsToSend.length}`,
          '',
          ...lines,
        ].join('\n'),
      });

      const pendingIds = logsToSend.filter((l) => !l.emailNotified).map((l) => l.id);
      if (pendingIds.length > 0) {
        await markActivityLogsNotified(pendingIds);
      }

      setConfirmReportSend(false);
      setReportStatus(
        `Sent ${logsToSend.length} activity event(s) to ${ADMIN_EMAIL} via Gmail.`,
      );
    } catch (err) {
      setReportError(
        err instanceof Error ? err.message : 'Unable to send Gmail report.',
      );
    } finally {
      setSendingReport(false);
    }
  };

  if (!authReady) {
    return (
      <div className="max-w-md mx-auto px-4 py-20 text-center text-sm text-slate-400">
        Checking administrator session...
      </div>
    );
  }

  if (!user || !adminAuthorized) {
    return (
      <div className="max-w-md mx-auto px-4 py-16">
        <div className="bg-slate-900/75 backdrop-blur-md border border-slate-800 rounded-xl p-8 space-y-6">
          <div className="w-11 h-11 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
            <ShieldCheck className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <h1 className="font-display text-2xl font-bold text-white">
              Owner Admin Login
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed">
              Sign in with the verified owner account ({ADMIN_EMAIL}) to access the live inbox, reply to visitors, and manage conversation documents.
            </p>
          </div>

          {user && !adminAuthorized && (
            <div className="rounded-lg bg-amber-950/50 border border-amber-800/70 p-3.5 text-xs text-amber-200 space-y-2">
              <p>
                Signed in as <span className="font-mono">{user.email}</span>, which does not have owner permissions.
              </p>
              <button
                type="button"
                onClick={() => void logOut()}
                className="text-amber-300 underline cursor-pointer"
              >
                Sign out and switch account
              </button>
            </div>
          )}

          {authError && (
            <div className="flex items-start gap-2 rounded-lg bg-red-950/50 border border-red-800/70 p-3 text-xs text-red-200">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          <button
            type="button"
            disabled={signingIn}
            onClick={() => void handleGoogleSignIn()}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white transition-all cursor-pointer"
          >
            {signingIn ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Signing In...</span>
              </>
            ) : (
              <span>Continue with Google</span>
            )}
          </button>
        </div>
      </div>
    );
  }

  const activeView =
    currentPath === '/admin/dashboard'
      ? 'dashboard'
      : currentPath === '/admin/conversations'
        ? 'conversations'
        : currentPath === '/admin/activity'
          ? 'activity'
          : currentPath === '/admin/settings'
            ? 'settings'
            : 'inbox';

  return (
    <div className="min-h-[calc(100vh-8rem)] flex flex-col lg:flex-row">
      <AdminSidebar
        currentPath={
          activeView === 'dashboard' ? '/admin/dashboard' : `/admin/${activeView}`
        }
        unreadCount={metrics.unreadConversations}
        pendingActivityCount={unnotifiedLogs.length}
        adminEmail={user.email || ADMIN_EMAIL}
        onNavigate={onNavigate}
        onSignOut={() => void logOut()}
      />

      <div className="flex-1 p-4 sm:p-8 max-w-6xl w-full mx-auto space-y-8">
        {chatsError && (
          <div className="rounded-lg bg-red-950/50 border border-red-800/70 p-4 text-sm text-red-200">
            {chatsError}
          </div>
        )}

        {activeView === 'dashboard' && (
          <div className="space-y-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-white">
                  Overview
                </h1>
                <p className="text-sm text-slate-400">
                  Real-time summary across all Gmail visitor conversation documents.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/admin/inbox')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                <span>Open Live Inbox</span>
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-1">
                <div className="text-xs text-slate-400">Total Conversations</div>
                <div className="font-display text-2xl font-bold text-white tabular-nums">
                  {metrics.totalConversations}
                </div>
              </div>
              <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-1">
                <div className="text-xs text-slate-400">Total Messages</div>
                <div className="font-display text-2xl font-bold text-white tabular-nums">
                  {metrics.totalMessages}
                </div>
              </div>
              <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-1">
                <div className="text-xs text-slate-400">Active Conversations</div>
                <div className="font-display text-2xl font-bold text-emerald-400 tabular-nums">
                  {metrics.activeConversations}
                </div>
              </div>
              <div className="bg-slate-900/70 border border-slate-800 rounded-xl p-5 space-y-1">
                <div className="text-xs text-slate-400">Unread Conversations</div>
                <div className="font-display text-2xl font-bold text-blue-400 tabular-nums">
                  {metrics.unreadConversations}
                </div>
              </div>
            </div>

            <div className="bg-slate-900/70 border border-slate-800 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-white">
                  Recently Updated Chats
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('/admin/conversations')}
                  className="text-xs text-blue-400 hover:underline cursor-pointer"
                >
                  View all
                </button>
              </div>
              {chatsLoading ? (
                <div className="p-6 text-sm text-slate-400">Loading chats...</div>
              ) : chats.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-400">
                  No visitor conversations recorded yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-800/80">
                  {chats.slice(0, 6).map((chat) => (
                    <div
                      key={chat.id}
                      className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-800/30 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          <span className="font-medium text-sm text-white">
                            {chat.visitorName}
                          </span>
                          <span className="text-xs text-slate-400">
                            {chat.visitorEmail}
                          </span>
                          {chat.unreadByAdmin > 0 && (
                            <span className="text-xs font-semibold text-blue-400 tabular-nums">
                              · {chat.unreadByAdmin} unread
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 truncate">
                          {chat.lastMessagePreview || 'No messages yet'}
                        </p>
                      </div>
                      <div className="flex items-center gap-4 shrink-0">
                        <span className="font-mono text-xs text-slate-500 tabular-nums">
                          {formatTimestamp(chat.updatedAt)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedChatId(chat.id);
                            onNavigate('/admin/inbox');
                          }}
                          className="text-xs font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                        >
                          Open
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeView === 'inbox' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <h1 className="font-display text-2xl font-bold text-white">
                Owner Inbox
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search name, Gmail, message..."
                    className="pl-9 pr-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="flex items-center p-0.5 bg-slate-900 border border-slate-800 rounded-lg text-xs">
                  {(['all', 'open', 'unread', 'resolved'] as const).map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setStatusFilter(tab)}
                      className={`px-2.5 py-1 rounded-md capitalize transition-colors cursor-pointer ${
                        statusFilter === tab
                          ? 'bg-slate-800 text-white font-medium'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-4 bg-slate-900/70 border border-slate-800 rounded-xl divide-y divide-slate-800/80 max-h-[640px] overflow-y-auto">
                {filteredChats.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    No matching conversations.
                  </div>
                ) : (
                  filteredChats.map((chat) => {
                    const active = selectedChatId === chat.id;
                    return (
                      <button
                        key={chat.id}
                        type="button"
                        onClick={() => setSelectedChatId(chat.id)}
                        className={`w-full text-left p-4 space-y-1.5 transition-colors cursor-pointer ${
                          active ? 'bg-slate-800/80' : 'hover:bg-slate-800/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-sm text-white truncate">
                            {chat.visitorName}
                          </span>
                          <span
                            className={`text-[11px] font-medium ${
                              chat.status === 'open'
                                ? 'text-emerald-400'
                                : 'text-amber-400'
                            }`}
                          >
                            {chat.status}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
                          <span className="truncate">{chat.visitorEmail}</span>
                          {chat.unreadByAdmin > 0 && (
                            <span className="font-mono tabular-nums font-semibold text-blue-400 shrink-0">
                              {chat.unreadByAdmin} new
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 truncate">
                          {chat.lastMessagePreview || 'Started conversation'}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>

              <div className="lg:col-span-8">
                {selectedChatId ? (
                  <ChatWindow
                    chatId={selectedChatId}
                    viewerRole="host"
                    viewerName={settings.hostDisplayName}
                    onDeleted={() => setSelectedChatId(null)}
                  />
                ) : (
                  <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-12 text-center text-sm text-slate-400">
                    Select a Gmail conversation from the inbox to read and reply.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {activeView === 'conversations' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl font-bold text-white">
                  Chat Management
                </h1>
                <p className="text-sm text-slate-400">
                  Open, export, or delete saved digital conversation documents.
                </p>
              </div>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by Gmail, visitor, ID..."
                className="px-3.5 py-2 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="bg-slate-900/70 border border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                    <th className="py-3 px-4">Visitor</th>
                    <th className="py-3 px-4">Gmail Account</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Msgs</th>
                    <th className="py-3 px-4">Created</th>
                    <th className="py-3 px-4">Last Activity</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {filteredChats.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-8 text-center text-slate-400"
                      >
                        No conversation documents found.
                      </td>
                    </tr>
                  ) : (
                    filteredChats.map((chat) => (
                      <tr key={chat.id} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-200">
                            {chat.visitorName}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {chat.conversationId}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-300">
                          {chat.visitorEmail}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={
                              chat.status === 'open'
                                ? 'text-emerald-400'
                                : 'text-amber-400'
                            }
                          >
                            {chat.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-300">
                          {chat.messageCount}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400">
                          {formatTimestamp(chat.createdAt)}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400">
                          {formatTimestamp(chat.updatedAt)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedChatId(chat.id);
                                onNavigate('/admin/inbox');
                              }}
                              title="Open document"
                              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportRow(chat, 'pdf')}
                              title="Download PDF"
                              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                            >
                              <FileDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleExportRow(chat, 'txt')}
                              title="Download TXT"
                              className="p-1.5 rounded text-slate-300 hover:text-white hover:bg-slate-800 cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                            </button>
                            {confirmDeleteId === chat.id ? (
                              <button
                                type="button"
                                onClick={() => void handleDeleteRow(chat.id)}
                                className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Confirm
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(chat.id)}
                                title="Delete conversation"
                                className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-slate-800 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeView === 'activity' && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl font-bold text-white">
                  User Activity &amp; Gmail Alerts
                </h1>
                <p className="text-sm text-slate-400">
                  Every login, chat session, message, call, and export is logged here and can be emailed to{' '}
                  <span className="font-mono text-slate-200">{ADMIN_EMAIL}</span>.
                </p>
              </div>
              <button
                type="button"
                disabled={activityLogs.length === 0}
                onClick={() => {
                  setConfirmReportSend((v) => !v);
                  setReportError(null);
                  setReportStatus(null);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Mail className="w-4 h-4" />
                <span>
                  Email Report to {ADMIN_EMAIL}
                  {unnotifiedLogs.length > 0 ? ` (${unnotifiedLogs.length} new)` : ''}
                </span>
              </button>
            </div>

            {confirmReportSend && (
              <div className="rounded-xl bg-indigo-950/40 border border-indigo-500/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <span className="text-indigo-100">
                  Confirm sending a Gmail activity digest of{' '}
                  {unnotifiedLogs.length > 0
                    ? `${Math.min(25, unnotifiedLogs.length)} un-notified event(s)`
                    : `the latest ${Math.min(15, activityLogs.length)} event(s)`}{' '}
                  to <span className="font-mono">{ADMIN_EMAIL}</span>?
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={sendingReport}
                    onClick={() => void handleSendActivityDigest()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white cursor-pointer"
                  >
                    {sendingReport ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Sending...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Confirm &amp; Send via Gmail</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReportSend(false)}
                    className="px-3 py-2 rounded-lg text-slate-400 hover:text-white cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {reportStatus && (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-950/50 border border-emerald-800/70 p-3 text-xs text-emerald-200">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{reportStatus}</span>
              </div>
            )}

            {reportError && (
              <div className="flex items-center gap-2 rounded-lg bg-red-950/50 border border-red-800/70 p-3 text-xs text-red-200">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
                <span>{reportError}</span>
              </div>
            )}

            <div className="bg-slate-900/70 border border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800 text-[11px] font-semibold text-slate-400">
                    <th className="py-3 px-4">Time</th>
                    <th className="py-3 px-4">User</th>
                    <th className="py-3 px-4">Event</th>
                    <th className="py-3 px-4">Details</th>
                    <th className="py-3 px-4 text-right">Gmail Alert</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/80 text-xs">
                  {activityLoading ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Loading activity logs...
                      </td>
                    </tr>
                  ) : activityLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        No user activity recorded yet.
                      </td>
                    </tr>
                  ) : (
                    activityLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-800/30">
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                          {formatTimestamp(log.createdAt)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-200">
                            {log.actorName}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {log.actorEmail}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-medium text-blue-300 whitespace-nowrap">
                          {formatEventLabel(log.eventType)}
                        </td>
                        <td className="py-3 px-4 text-slate-300 max-w-md">
                          {log.details}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <span
                            className={
                              log.emailNotified
                                ? 'text-emerald-400'
                                : 'text-amber-400'
                            }
                          >
                            {log.emailNotified ? 'Emailed' : 'Pending'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {activeView === 'settings' && (
          <div className="max-w-2xl space-y-6">
            <div>
              <h1 className="font-display text-2xl font-bold text-white">
                Platform &amp; Retention Settings
              </h1>
              <p className="text-sm text-slate-400">
                Manage your owner profile, chat availability, and published document retention policy.
              </p>
            </div>

            <form
              onSubmit={(e) => void handleSaveSettings(e)}
              className="bg-slate-900/70 border border-slate-800 rounded-xl p-6 space-y-5"
            >
              {settingsSavedMsg && (
                <div className="flex items-center gap-2 rounded-lg bg-emerald-950/50 border border-emerald-800/70 p-3 text-xs text-emerald-200">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  <span>{settingsSavedMsg}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Admin Profile Name
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full rounded-lg bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Public Host Display Name (shown in chat replies)
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={hostDisplayName}
                  onChange={(e) => setHostDisplayName(e.target.value)}
                  className="w-full rounded-lg bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Document Retention Policy (days)
                </label>
                <input
                  type="number"
                  min={1}
                  max={3650}
                  value={retentionDays}
                  onChange={(e) => setRetentionDays(Number(e.target.value) || 365)}
                  className="w-full font-mono tabular-nums rounded-lg bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Welcome Notice
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={supportNotice}
                  onChange={(e) => setSupportNotice(e.target.value)}
                  className="w-full rounded-lg bg-slate-950/90 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>

              <label className="flex items-center gap-3 text-sm text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptingNewChats}
                  onChange={(e) => setAcceptingNewChats(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-700 bg-slate-950 text-blue-600"
                />
                <span>Accepting new visitor conversations</span>
              </label>

              <button
                type="submit"
                disabled={savingSettings}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white cursor-pointer"
              >
                {savingSettings ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>{savingSettings ? 'Saving...' : 'Save Settings'}</span>
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
