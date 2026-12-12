import React, { useEffect, useRef, useState } from 'react';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  PhoneIncoming,
} from 'lucide-react';
import type { CallSession, CallType, SenderRole } from '../types/chat';
import { auth } from '../lib/firebase';
import { logUserActivity } from '../lib/chatService';
import {
  addIceCandidateDoc,
  answerCallSession,
  createCallSession,
  endCallSession,
  generateCallId,
  RTC_CONFIG,
  subscribeToActiveCalls,
  subscribeToCallDoc,
  subscribeToIceCandidates,
} from '../lib/callService';

interface CallPanelProps {
  chatId: string;
  viewerRole: SenderRole;
  viewerName: string;
  peerLabel: string;
  externalTrigger: { type: CallType; seq: number } | null;
}

export const CallPanel: React.FC<CallPanelProps> = ({
  chatId,
  viewerRole,
  viewerName,
  peerLabel,
  externalTrigger,
}) => {
  const [incomingCall, setIncomingCall] = useState<CallSession | null>(null);
  const [activeCall, setActiveCall] = useState<CallSession | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const unsubCallRef = useRef<(() => void) | null>(null);
  const unsubIceRef = useRef<(() => void) | null>(null);
  const pendingCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const activeCallIdRef = useRef<string | null>(null);
  const lastTriggerSeqRef = useRef<number>(0);

  const cleanupMedia = () => {
    unsubCallRef.current?.();
    unsubCallRef.current = null;
    unsubIceRef.current?.();
    unsubIceRef.current = null;

    if (pcRef.current) {
      pcRef.current.ontrack = null;
      pcRef.current.onicecandidate = null;
      pcRef.current.close();
      pcRef.current = null;
    }

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    remoteStreamRef.current = null;
    pendingCandidatesRef.current = [];
    activeCallIdRef.current = null;
    setActiveCall(null);
    setMicMuted(false);
    setCameraOff(false);
    setElapsedSeconds(0);
  };

  useEffect(() => {
    return () => {
      cleanupMedia();
    };
  }, [chatId]);

  useEffect(() => {
    const unsub = subscribeToActiveCalls(
      chatId,
      (calls) => {
        const currentUid = auth.currentUser?.uid;
        const ringingForMe = calls.find(
          (c) => c.status === 'ringing' && c.callerUid !== currentUid,
        );
        setIncomingCall(ringingForMe ?? null);
      },
      () => {
        // Ignore transient subscription errors
      },
    );
    return () => unsub();
  }, [chatId]);

  useEffect(() => {
    if (!activeCall || activeCall.status !== 'connected') {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeCall?.id, activeCall?.status]);

  const attachStreamsToElements = () => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
    }
  };

  useEffect(() => {
    attachStreamsToElements();
  });

  const setupPeerConnection = (
    callId: string,
    localSide: 'callerCandidates' | 'calleeCandidates',
  ) => {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const remoteStream = new MediaStream();
    remoteStreamRef.current = remoteStream;

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        pc.addTrack(track, localStreamRef.current);
      }
    }

    pc.ontrack = (event) => {
      for (const track of event.streams[0]?.getTracks() ?? [event.track]) {
        remoteStream.addTrack(track);
      }
      attachStreamsToElements();
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        void addIceCandidateDoc({
          chatId,
          callId,
          side: localSide,
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pcRef.current = pc;
    return pc;
  };

  const flushPendingCandidates = async (pc: RTCPeerConnection) => {
    while (pendingCandidatesRef.current.length > 0) {
      const cand = pendingCandidatesRef.current.shift();
      if (cand) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    }
  };

  const startCall = async (callType: CallType) => {
    const currentUser = auth.currentUser;
    if (!currentUser || activeCallIdRef.current) return;

    setCallError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: callType === 'video',
      });
      localStreamRef.current = stream;

      const callId = generateCallId();
      activeCallIdRef.current = callId;
      const pc = setupPeerConnection(callId, 'callerCandidates');

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      await createCallSession({
        chatId,
        callId,
        callType,
        callerUid: currentUser.uid,
        callerRole: viewerRole,
        callerName: viewerName,
        offerSdp: JSON.stringify(offer),
      });

      void logUserActivity(
        currentUser,
        'call_started',
        `Started ${callType} call with ${peerLabel}`,
      ).catch(() => {});

      unsubCallRef.current = subscribeToCallDoc(chatId, callId, (docState) => {
        if (!docState || docState.status === 'ended' || docState.status === 'declined') {
          cleanupMedia();
          return;
        }
        setActiveCall(docState);

        if (
          docState.answerSdp &&
          pc.currentRemoteDescription === null
        ) {
          const answer = JSON.parse(docState.answerSdp) as RTCSessionDescriptionInit;
          void pc.setRemoteDescription(new RTCSessionDescription(answer)).then(() =>
            flushPendingCandidates(pc),
          );
        }
      });

      unsubIceRef.current = subscribeToIceCandidates(
        chatId,
        callId,
        'calleeCandidates',
        (cand) => {
          if (pc.remoteDescription) {
            void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            pendingCandidatesRef.current.push(cand);
          }
        },
      );
    } catch (err) {
      cleanupMedia();
      setCallError(
        err instanceof Error
          ? `Could not start ${callType} call: ${err.message}`
          : `Could not access microphone/camera for ${callType} call.`,
      );
    }
  };

  useEffect(() => {
    if (!externalTrigger || externalTrigger.seq === lastTriggerSeqRef.current) return;
    lastTriggerSeqRef.current = externalTrigger.seq;
    void startCall(externalTrigger.type);
  }, [externalTrigger]);

  const answerIncomingCall = async (call: CallSession) => {
    const currentUser = auth.currentUser;
    if (!currentUser) return;

    setCallError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: call.callType === 'video',
      });
      localStreamRef.current = stream;
      activeCallIdRef.current = call.id;

      const pc = setupPeerConnection(call.id, 'calleeCandidates');
      const offer = JSON.parse(call.offerSdp) as RTCSessionDescriptionInit;
      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      await flushPendingCandidates(pc);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await answerCallSession({
        chatId,
        callId: call.id,
        answerSdp: JSON.stringify(answer),
      });

      unsubCallRef.current = subscribeToCallDoc(chatId, call.id, (docState) => {
        if (!docState || docState.status === 'ended' || docState.status === 'declined') {
          cleanupMedia();
          return;
        }
        setActiveCall(docState);
      });

      unsubIceRef.current = subscribeToIceCandidates(
        chatId,
        call.id,
        'callerCandidates',
        (cand) => {
          if (pc.remoteDescription) {
            void pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
          } else {
            pendingCandidatesRef.current.push(cand);
          }
        },
      );
    } catch (err) {
      cleanupMedia();
      setCallError(
        err instanceof Error
          ? `Could not answer call: ${err.message}`
          : 'Could not access microphone/camera.',
      );
    }
  };

  const handleDeclineIncoming = async (call: CallSession) => {
    await endCallSession(chatId, call.id, 'declined');
    setIncomingCall(null);
  };

  const handleHangUp = async () => {
    const callId = activeCallIdRef.current;
    const currentUser = auth.currentUser;
    cleanupMedia();
    if (callId) {
      await endCallSession(chatId, callId, 'ended');
      if (currentUser) {
        void logUserActivity(
          currentUser,
          'call_ended',
          `Ended call with ${peerLabel}`,
        ).catch(() => {});
      }
    }
  };

  const toggleMic = () => {
    if (!localStreamRef.current) return;
    const next = !micMuted;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !next;
    }
    setMicMuted(next);
  };

  const toggleCamera = () => {
    if (!localStreamRef.current) return;
    const next = !cameraOff;
    for (const track of localStreamRef.current.getVideoTracks()) {
      track.enabled = !next;
    }
    setCameraOff(next);
  };

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = secs % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  return (
    <div className="no-print space-y-3">
      {callError && (
        <div className="mx-4 sm:mx-6 mt-3 rounded-lg bg-red-950/50 border border-red-800/70 px-4 py-2.5 text-xs text-red-200">
          {callError}
        </div>
      )}

      {/* Incoming Call Banner */}
      {incomingCall && !activeCall && (
        <div className="mx-4 sm:mx-6 mt-3 rounded-xl bg-indigo-950/60 border border-indigo-500/40 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-indigo-500/20 flex items-center justify-center text-indigo-300">
              <PhoneIncoming className="w-4 h-4" />
            </div>
            <div>
              <div className="text-sm font-semibold text-white">
                Incoming {incomingCall.callType === 'video' ? 'Video' : 'Voice'} Call
              </div>
              <div className="text-xs text-slate-300">
                From {incomingCall.callerName}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void answerIncomingCall(incomingCall)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer"
            >
              {incomingCall.callType === 'video' ? (
                <Video className="w-3.5 h-3.5" />
              ) : (
                <Phone className="w-3.5 h-3.5" />
              )}
              <span>Answer</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDeclineIncoming(incomingCall)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-red-600/80 hover:bg-red-600 text-white cursor-pointer"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span>Decline</span>
            </button>
          </div>
        </div>
      )}

      {/* Active Call Stage */}
      {activeCall && (
        <div className="mx-4 sm:mx-6 mt-3 rounded-xl bg-slate-950/90 border border-slate-800 p-4 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-xs">
              <span className="font-semibold text-white">
                {activeCall.callType === 'video' ? 'Video Call' : 'Voice Call'} ·{' '}
                {peerLabel}
              </span>
              <span className="text-slate-400">
                {activeCall.status === 'ringing'
                  ? 'Ringing...'
                  : formatDuration(elapsedSeconds)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleMic}
                title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
                className={`p-2 rounded-lg border text-xs cursor-pointer ${
                  micMuted
                    ? 'bg-amber-600/20 border-amber-500/40 text-amber-300'
                    : 'bg-slate-800 border-slate-700 text-slate-200'
                }`}
              >
                {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              {activeCall.callType === 'video' && (
                <button
                  type="button"
                  onClick={toggleCamera}
                  title={cameraOff ? 'Turn camera on' : 'Turn camera off'}
                  className={`p-2 rounded-lg border text-xs cursor-pointer ${
                    cameraOff
                      ? 'bg-amber-600/20 border-amber-500/40 text-amber-300'
                      : 'bg-slate-800 border-slate-700 text-slate-200'
                  }`}
                >
                  {cameraOff ? (
                    <VideoOff className="w-4 h-4" />
                  ) : (
                    <Video className="w-4 h-4" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleHangUp()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-500 text-white cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>End Call</span>
              </button>
            </div>
          </div>

          <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

          {activeCall.callType === 'video' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="relative rounded-lg overflow-hidden bg-slate-900 border border-slate-800 aspect-video">
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className="w-full h-full object-cover"
                />
                <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-slate-950/80 text-[11px] text-slate-200">
                  {peerLabel}
                </div>
              </div>
              <div className="relative rounded-lg overflow-hidden bg-slate-900 border border-slate-800 aspect-video">
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className="w-full h-full object-cover"
                />
                <div className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-slate-950/80 text-[11px] text-slate-200">
                  You ({viewerName})
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
