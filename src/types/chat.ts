import type { Timestamp } from 'firebase/firestore';

export type ConversationStatus = 'open' | 'resolved';
export type SenderRole = 'visitor' | 'host';

export type ActivityEventType =
  | 'login'
  | 'chat_opened'
  | 'message_sent'
  | 'export_pdf'
  | 'export_txt'
  | 'call_started'
  | 'call_ended'
  | 'previous_chats_unlocked'
  | 'conversation_deleted';

export type CallType = 'voice' | 'video';
export type CallStatus = 'ringing' | 'connected' | 'ended' | 'declined';

export interface ChatDocument {
  id: string;
  conversationId: string;
  visitorUid: string;
  visitorEmail: string;
  visitorName: string;
  title: string;
  status: ConversationStatus;
  messageCount: number;
  unreadByAdmin: number;
  unreadByVisitor: number;
  lastMessagePreview: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ChatMessage {
  id: string;
  sender: SenderRole;
  senderName: string;
  text: string;
  readByAdmin: boolean;
  readByVisitor: boolean;
  createdAt: Timestamp | null;
}

export interface CallSession {
  id: string;
  callType: CallType;
  callerUid: string;
  callerRole: SenderRole;
  callerName: string;
  status: CallStatus;
  offerSdp: string;
  answerSdp: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ActivityLog {
  id: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  eventType: ActivityEventType;
  details: string;
  emailNotified: boolean;
  createdAt: Timestamp | null;
}

export interface AdminProfile {
  uid: string;
  displayName: string;
  email: string;
  role: 'owner';
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface PlatformSettings {
  hostDisplayName: string;
  retentionDays: number;
  acceptingNewChats: boolean;
  supportNotice: string;
  updatedAt: Timestamp | null;
}
