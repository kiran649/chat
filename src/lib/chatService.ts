import {
  collection,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from './firebase';
import { generateConversationId, generateMessageId } from './crypto';
import type {
  ActivityEventType,
  ActivityLog,
  AdminProfile,
  ChatDocument,
  ChatMessage,
  ConversationStatus,
  PlatformSettings,
  SenderRole,
} from '../types/chat';

export const DEFAULT_PLATFORM_SETTINGS: Omit<PlatformSettings, 'updatedAt'> = {
  hostDisplayName: 'bharadwajkirann7@gmail.com',
  retentionDays: 365,
  acceptingNewChats: true,
  supportNotice:
    'Connected directly with bharadwajkirann7@gmail.com. Your conversation history is saved automatically.',
};

function sanitizeName(input: string | null | undefined, fallback: string): string {
  const trimmed = (input ?? '').trim().slice(0, 60);
  return trimmed.length > 0 ? trimmed : fallback;
}

function sanitizeMessageText(input: string): string {
  return input.trim().slice(0, 4000);
}

export async function logUserActivity(
  user: User,
  eventType: ActivityEventType,
  details: string,
  emailNotified = false,
): Promise<void> {
  const email = (user.email ?? '').trim().toLowerCase().slice(0, 120);
  if (email.length < 3) return;
  const actorName = sanitizeName(
    user.displayName || email.split('@')[0],
    'Google User',
  );
  const logId = `act_${crypto.randomUUID().replace(/-/g, '')}`;
  const path = `activity_logs/${logId}`;

  try {
    await setDoc(doc(db, 'activity_logs', logId), {
      actorUid: user.uid,
      actorEmail: email,
      actorName,
      eventType,
      details: details.trim().slice(0, 500),
      emailNotified,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToActivityLogs(
  onData: (logs: ActivityLog[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'activity_logs';
  const q = query(
    collection(db, 'activity_logs'),
    orderBy('createdAt', 'desc'),
    limit(150),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ActivityLog[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ActivityLog, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function markActivityLogsNotified(logIds: string[]): Promise<void> {
  if (logIds.length === 0) return;
  const path = 'activity_logs';
  try {
    const batch = writeBatch(db);
    for (const id of logIds.slice(0, 200)) {
      batch.update(doc(db, 'activity_logs', id), { emailNotified: true });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function ensureUserChatDocument(user: User): Promise<ChatDocument> {
  const path = `chats/${user.uid}`;
  const chatRef = doc(db, 'chats', user.uid);

  try {
    const existingSnap = await getDoc(chatRef);
    if (existingSnap.exists()) {
      return {
        id: existingSnap.id,
        ...(existingSnap.data() as Omit<ChatDocument, 'id'>),
      };
    }

    const email = (user.email ?? '').trim().toLowerCase().slice(0, 120);
    if (email.length < 3) {
      throw new Error(
        'Your Google account did not provide a valid email address.',
      );
    }
    const visitorName = sanitizeName(
      user.displayName || email.split('@')[0],
      'Google User',
    );
    const conversationId = generateConversationId();

    await setDoc(chatRef, {
      conversationId,
      visitorUid: user.uid,
      visitorEmail: email,
      visitorName,
      title: 'Direct Gmail Chat',
      status: 'open',
      messageCount: 0,
      unreadByAdmin: 0,
      unreadByVisitor: 0,
      lastMessagePreview: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const createdSnap = await getDoc(chatRef);
    return {
      id: createdSnap.id,
      ...(createdSnap.data() as Omit<ChatDocument, 'id'>),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeToChat(
  chatId: string,
  onData: (chat: ChatDocument | null) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `chats/${chatId}`;
  return onSnapshot(
    doc(db, 'chats', chatId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData({
        id: snap.id,
        ...(snap.data() as Omit<ChatDocument, 'id'>),
      });
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.GET, path);
    },
  );
}

export function subscribeToMessages(
  chatId: string,
  onData: (messages: ChatMessage[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `chats/${chatId}/messages`;
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(250),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const items: ChatMessage[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ChatMessage, 'id'>),
      }));
      onData(items);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function sendMessage(
  chatId: string,
  sender: SenderRole,
  senderNameInput: string,
  rawText: string,
): Promise<void> {
  const text = sanitizeMessageText(rawText);
  if (!text) {
    throw new Error('Message cannot be empty.');
  }
  const senderName = sanitizeName(
    senderNameInput,
    sender === 'host' ? 'Owner' : 'Google User',
  );
  const messageId = generateMessageId();
  const path = `chats/${chatId}/messages/${messageId}`;
  const preview = text.replace(/\s+/g, ' ').slice(0, 140);

  try {
    const batch = writeBatch(db);
    const msgRef = doc(db, 'chats', chatId, 'messages', messageId);
    const chatRef = doc(db, 'chats', chatId);

    batch.set(msgRef, {
      sender,
      senderName,
      text,
      readByAdmin: sender === 'host',
      readByVisitor: sender === 'visitor',
      createdAt: serverTimestamp(),
    });

    if (sender === 'visitor') {
      batch.update(chatRef, {
        messageCount: increment(1),
        unreadByAdmin: increment(1),
        lastMessagePreview: preview,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(chatRef, {
        messageCount: increment(1),
        unreadByVisitor: increment(1),
        unreadByAdmin: 0,
        lastMessagePreview: preview,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function markConversationRead(
  chatId: string,
  viewerRole: SenderRole,
  messages: ChatMessage[],
): Promise<void> {
  const path = `chats/${chatId}`;
  const unreadMessages = messages.filter((m) =>
    viewerRole === 'host' ? !m.readByAdmin : !m.readByVisitor,
  );
  if (unreadMessages.length === 0) return;

  try {
    const batch = writeBatch(db);
    const chatRef = doc(db, 'chats', chatId);

    if (viewerRole === 'host') {
      batch.update(chatRef, {
        unreadByAdmin: 0,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(chatRef, {
        unreadByVisitor: 0,
        updatedAt: serverTimestamp(),
      });
    }

    for (const msg of unreadMessages.slice(0, 100)) {
      const msgRef = doc(db, 'chats', chatId, 'messages', msg.id);
      if (viewerRole === 'host') {
        batch.update(msgRef, { readByAdmin: true });
      } else {
        batch.update(msgRef, { readByVisitor: true });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateConversationStatus(
  chatId: string,
  status: ConversationStatus,
): Promise<void> {
  const path = `chats/${chatId}`;
  try {
    await updateDoc(doc(db, 'chats', chatId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteConversation(chatId: string): Promise<void> {
  const path = `chats/${chatId}`;
  try {
    const messagesSnap = await getDocs(
      query(collection(db, 'chats', chatId, 'messages'), limit(500)),
    );

    const docsToDelete = messagesSnap.docs;
    const chunkSize = 400;
    for (let i = 0; i < docsToDelete.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const msgDoc of docsToDelete.slice(i, i + chunkSize)) {
        batch.delete(msgDoc.ref);
      }
      if (i + chunkSize >= docsToDelete.length) {
        batch.delete(doc(db, 'chats', chatId));
      }
      await batch.commit();
    }

    if (docsToDelete.length === 0) {
      const batch = writeBatch(db);
      batch.delete(doc(db, 'chats', chatId));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeToAllChats(
  onData: (chats: ChatDocument[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = 'chats';
  const q = query(
    collection(db, 'chats'),
    orderBy('updatedAt', 'desc'),
    limit(100),
  );
  return onSnapshot(
    q,
    (snapshot) => {
      const chats: ChatDocument[] = snapshot.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<ChatDocument, 'id'>),
      }));
      onData(chats);
    },
    (error) => {
      if (onError) {
        onError(error);
        return;
      }
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}

export async function getOrCreateAdminProfile(user: User): Promise<AdminProfile> {
  const path = `admin_profiles/${user.uid}`;
  try {
    const ref = doc(db, 'admin_profiles', user.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as AdminProfile;
    }
    const displayName = (user.displayName || 'Owner').trim().slice(0, 80);
    await setDoc(ref, {
      uid: user.uid,
      displayName,
      email: user.email || ADMIN_EMAIL,
      role: 'owner',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const created = await getDoc(ref);
    return created.data() as AdminProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateAdminDisplayName(
  uid: string,
  displayNameInput: string,
): Promise<void> {
  const displayName = displayNameInput.trim().slice(0, 80);
  if (!displayName) throw new Error('Display name is required.');
  const path = `admin_profiles/${uid}`;
  try {
    await updateDoc(doc(db, 'admin_profiles', uid), {
      displayName,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function getPlatformSettings(): Promise<PlatformSettings> {
  const path = 'settings/platform';
  try {
    const snap = await getDoc(doc(db, 'settings', 'platform'));
    if (!snap.exists()) {
      return {
        ...DEFAULT_PLATFORM_SETTINGS,
        updatedAt: null,
      };
    }
    return snap.data() as PlatformSettings;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePlatformSettings(input: {
  hostDisplayName: string;
  retentionDays: number;
  acceptingNewChats: boolean;
  supportNotice: string;
}): Promise<void> {
  const path = 'settings/platform';
  const hostDisplayName = input.hostDisplayName.trim().slice(0, 60) || 'Owner';
  const retentionDays = Math.max(1, Math.min(3650, Math.round(input.retentionDays)));
  const supportNotice = input.supportNotice.trim().slice(0, 240);

  try {
    await setDoc(doc(db, 'settings', 'platform'), {
      hostDisplayName,
      retentionDays,
      acceptingNewChats: Boolean(input.acceptingNewChats),
      supportNotice,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
