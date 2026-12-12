import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type { CallSession, CallType, SenderRole } from '../types/chat';

export const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  ],
  iceCandidatePoolSize: 10,
};

export function generateCallId(): string {
  return `call_${crypto.randomUUID().replace(/-/g, '')}`;
}

export function subscribeToActiveCalls(
  chatId: string,
  onCalls: (calls: CallSession[]) => void,
  onError?: (err: Error) => void,
): Unsubscribe {
  const path = `chats/${chatId}/calls`;
  const q = query(
    collection(db, 'chats', chatId, 'calls'),
    orderBy('createdAt', 'desc'),
    limit(10),
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: CallSession[] = snapshot.docs
        .map((d) => ({
          id: d.id,
          ...(d.data() as Omit<CallSession, 'id'>),
        }))
        .filter((c) => c.status === 'ringing' || c.status === 'connected');
      onCalls(list);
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

export function subscribeToCallDoc(
  chatId: string,
  callId: string,
  onCall: (call: CallSession | null) => void,
): Unsubscribe {
  const path = `chats/${chatId}/calls/${callId}`;
  return onSnapshot(
    doc(db, 'chats', chatId, 'calls', callId),
    (snap) => {
      if (!snap.exists()) {
        onCall(null);
        return;
      }
      onCall({
        id: snap.id,
        ...(snap.data() as Omit<CallSession, 'id'>),
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    },
  );
}

export async function createCallSession(params: {
  chatId: string;
  callId: string;
  callType: CallType;
  callerUid: string;
  callerRole: SenderRole;
  callerName: string;
  offerSdp: string;
}): Promise<void> {
  const path = `chats/${params.chatId}/calls/${params.callId}`;
  try {
    await setDoc(doc(db, 'chats', params.chatId, 'calls', params.callId), {
      callType: params.callType,
      callerUid: params.callerUid,
      callerRole: params.callerRole,
      callerName: params.callerName.trim().slice(0, 60) || 'User',
      status: 'ringing',
      offerSdp: params.offerSdp.slice(0, 20000),
      answerSdp: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function answerCallSession(params: {
  chatId: string;
  callId: string;
  answerSdp: string;
}): Promise<void> {
  const path = `chats/${params.chatId}/calls/${params.callId}`;
  try {
    await updateDoc(doc(db, 'chats', params.chatId, 'calls', params.callId), {
      status: 'connected',
      answerSdp: params.answerSdp.slice(0, 20000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function endCallSession(
  chatId: string,
  callId: string,
  status: 'ended' | 'declined' = 'ended',
): Promise<void> {
  const path = `chats/${chatId}/calls/${callId}`;
  try {
    const snap = await getDoc(doc(db, 'chats', chatId, 'calls', callId));
    if (!snap.exists()) return;
    await updateDoc(doc(db, 'chats', chatId, 'calls', callId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addIceCandidateDoc(params: {
  chatId: string;
  callId: string;
  side: 'callerCandidates' | 'calleeCandidates';
  candidate: RTCIceCandidateInit;
}): Promise<void> {
  const candId = `cand_${crypto.randomUUID().replace(/-/g, '')}`;
  const path = `chats/${params.chatId}/calls/${params.callId}/${params.side}/${candId}`;
  if (!params.candidate.candidate) return;
  try {
    await setDoc(
      doc(
        db,
        'chats',
        params.chatId,
        'calls',
        params.callId,
        params.side,
        candId,
      ),
      {
        candidate: params.candidate.candidate.slice(0, 2000),
        sdpMid: (params.candidate.sdpMid ?? '').slice(0, 64),
        sdpMLineIndex: Math.max(
          0,
          Math.min(32, params.candidate.sdpMLineIndex ?? 0),
        ),
        createdAt: serverTimestamp(),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export function subscribeToIceCandidates(
  chatId: string,
  callId: string,
  side: 'callerCandidates' | 'calleeCandidates',
  onCandidate: (cand: RTCIceCandidateInit) => void,
): Unsubscribe {
  const path = `chats/${chatId}/calls/${callId}/${side}`;
  const q = query(collection(db, 'chats', chatId, 'calls', callId, side), limit(100));
  const seen = new Set<string>();

  return onSnapshot(
    q,
    (snapshot) => {
      for (const change of snapshot.docChanges()) {
        if (change.type === 'added' && !seen.has(change.doc.id)) {
          seen.add(change.doc.id);
          const data = change.doc.data() as {
            candidate: string;
            sdpMid: string;
            sdpMLineIndex: number;
          };
          onCandidate({
            candidate: data.candidate,
            sdpMid: data.sdpMid || null,
            sdpMLineIndex: data.sdpMLineIndex ?? 0,
          });
        }
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    },
  );
}
