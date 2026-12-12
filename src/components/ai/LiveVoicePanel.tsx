import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Send,
  AlertCircle,
  Loader2,
} from 'lucide-react';

interface LiveVoicePanelProps {
  gateToken: string;
}

interface VoiceOption {
  id: string;
  displayName: string;
  gender?: string;
}

interface TranscriptLine {
  id: string;
  speaker: 'You' | 'Gemini';
  text: string;
}

const DEFAULT_VOICES: VoiceOption[] = [
  { id: 'Zephyr', displayName: 'Zephyr' },
  { id: 'Puck', displayName: 'Puck' },
  { id: 'Charon', displayName: 'Charon' },
  { id: 'Kore', displayName: 'Kore' },
  { id: 'Fenrir', displayName: 'Fenrir' },
];

function float32ToPcm16Base64(input: Float32Array): string {
  const pcm16 = new Int16Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(pcm16.buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const pcm16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) {
    float32[i] = pcm16[i] / 0x8000;
  }
  return float32;
}

export const LiveVoicePanel: React.FC<LiveVoicePanelProps> = ({ gateToken }) => {
  const [voices, setVoices] = useState<VoiceOption[]>(DEFAULT_VOICES);
  const [selectedVoice, setSelectedVoice] = useState('Zephyr');
  const [systemInstruction, setSystemInstruction] = useState(
    'You are a friendly, concise voice assistant for MINI CHAT.AI.STUDIO.',
  );

  const [status, setStatus] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [transcripts, setTranscripts] = useState<TranscriptLine[]>([]);
  const [nudgeText, setNudgeText] = useState('');

  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const mutedRef = useRef<boolean>(false);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    let active = true;
    void fetch('/api/ai/voices', {
      headers: { Authorization: `Bearer ${gateToken}` },
    })
      .then((res) => res.json())
      .then((data: { ok?: boolean; voices?: VoiceOption[] }) => {
        if (active && data.ok && Array.isArray(data.voices) && data.voices.length > 0) {
          setVoices(data.voices);
        }
      })
      .catch(() => {
        // Keep default preset list if voices endpoint cannot be reached yet
      });
    return () => {
      active = false;
    };
  }, [gateToken]);

  const stopQueuedPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Already ended
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const cleanupSession = useCallback(() => {
    stopQueuedPlayback();
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore close
      }
      wsRef.current = null;
    }
    setStatus('idle');
    setMuted(false);
  }, [stopQueuedPlayback]);

  useEffect(() => {
    return () => {
      cleanupSession();
    };
  }, [cleanupSession]);

  const appendTranscript = useCallback(
    (speaker: 'You' | 'Gemini', chunkText: string) => {
      if (!chunkText) return;
      setTranscripts((prev) => {
        const last = prev[prev.length - 1];
        if (last && last.speaker === speaker) {
          return [
            ...prev.slice(0, -1),
            { ...last, text: last.text + chunkText },
          ];
        }
        return [
          ...prev,
          { id: `${Date.now()}-${Math.random()}`, speaker, text: chunkText },
        ];
      });
    },
    [],
  );

  const playPcm24kChunk = useCallback((base64Audio: string) => {
    const ctx = outputCtxRef.current;
    if (!ctx) return;

    const floatData = base64Pcm16ToFloat32(base64Audio);
    const buffer = ctx.createBuffer(1, floatData.length, 24000);
    buffer.getChannelData(0).set(floatData);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter(
        (s) => s !== source,
      );
    };
  }, []);

  const handleStartLive = async () => {
    if (status !== 'idle') return;
    setError(null);
    setTranscripts([]);
    setStatus('connecting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/api/live?token=${encodeURIComponent(
        gateToken,
      )}&voice=${encodeURIComponent(selectedVoice)}&system=${encodeURIComponent(
        systemInstruction,
      )}`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        const source = inputCtx.createMediaStreamSource(stream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (ev) => {
          if (mutedRef.current || ws.readyState !== WebSocket.OPEN) return;
          const pcmBase64 = float32ToPcm16Base64(ev.inputBuffer.getChannelData(0));
          ws.send(JSON.stringify({ audio: pcmBase64 }));
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      ws.onmessage = (ev) => {
        const msg = JSON.parse(ev.data as string) as {
          ready?: boolean;
          audio?: string;
          inputTranscript?: string;
          outputTranscript?: string;
          interrupted?: boolean;
          error?: string;
        };

        if (msg.ready) {
          setStatus('live');
        }
        if (msg.error) {
          setError(msg.error);
          cleanupSession();
          return;
        }
        if (msg.interrupted) {
          stopQueuedPlayback();
        }
        if (msg.audio) {
          playPcm24kChunk(msg.audio);
        }
        if (msg.inputTranscript) {
          appendTranscript('You', msg.inputTranscript);
        }
        if (msg.outputTranscript) {
          appendTranscript('Gemini', msg.outputTranscript);
        }
      };

      ws.onerror = () => {
        setError('Live voice WebSocket connection failed.');
        cleanupSession();
      };

      ws.onclose = () => {
        cleanupSession();
      };
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to access microphone or start Live Voice.',
      );
      cleanupSession();
    }
  };

  const handleSendTextNudge = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nudgeText.trim();
    if (!cleaned || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }
    wsRef.current.send(JSON.stringify({ text: cleaned }));
    appendTranscript('You', cleaned);
    setNudgeText('');
  };

  return (
    <div className="bg-slate-900/75 border border-slate-800 rounded-xl overflow-hidden">
      <div className="border-b border-slate-800 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-300">
            <Radio className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Live Voice Conversations
            </h2>
            <p className="text-xs text-slate-400">
              Real-time bidirectional voice assistant powered by gemini-4-live (16 kHz mic / 24 kHz audio).
            </p>
          </div>
        </div>

        <select
          aria-label="Assistant voice"
          disabled={status !== 'idle'}
          value={selectedVoice}
          onChange={(e) => setSelectedVoice(e.target.value)}
          className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-60 focus:outline-none focus:border-blue-500"
        >
          {voices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.displayName}
              {v.gender ? ` (${v.gender})` : ''}
            </option>
          ))}
        </select>
      </div>

      <div className="p-5 space-y-5">
        <div className="space-y-1.5">
          <label
            htmlFor="live-voice-system"
            className="block text-xs font-medium text-slate-300"
          >
            Voice Assistant Instructions
          </label>
          <input
            id="live-voice-system"
            type="text"
            disabled={status !== 'idle'}
            value={systemInstruction}
            onChange={(e) => setSystemInstruction(e.target.value)}
            className="w-full rounded-lg bg-slate-950 border border-slate-800 px-3.5 py-2 text-xs text-slate-100 disabled:opacity-60 focus:outline-none focus:border-blue-500"
          />
        </div>

        {error && (
          <div
            className="flex items-start gap-2.5 rounded-lg bg-red-950/50 border border-red-800/70 p-3 text-xs text-red-200"
            role="alert"
          >
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {status === 'idle' ? (
            <button
              type="button"
              onClick={() => void handleStartLive()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-500 hover:to-indigo-500 text-white cursor-pointer"
            >
              <Mic className="w-4 h-4" />
              <span>Start Voice Session</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={status === 'connecting'}
                onClick={() => setMuted((m) => !m)}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold border cursor-pointer ${
                  muted
                    ? 'bg-amber-950/60 border-amber-700 text-amber-200'
                    : 'bg-slate-800 border-slate-700 text-white'
                }`}
              >
                {status === 'connecting' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Connecting...</span>
                  </>
                ) : muted ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    <span>Mic Muted</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4 text-emerald-400" />
                    <span>Mic Live</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={cleanupSession}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-red-600 hover:bg-red-500 text-white cursor-pointer"
              >
                <PhoneOff className="w-4 h-4" />
                <span>End Voice Session</span>
              </button>
            </>
          )}
        </div>

        <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 min-h-[220px] max-h-[340px] overflow-y-auto space-y-3">
          {transcripts.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-12">
              {status === 'live'
                ? 'Listening... speak naturally into your microphone.'
                : 'Start a voice session to speak directly with Gemini Live and view real-time transcripts.'}
            </p>
          ) : (
            transcripts.map((line) => (
              <div key={line.id} className="text-xs space-y-0.5">
                <span
                  className={`font-semibold ${
                    line.speaker === 'You' ? 'text-blue-400' : 'text-purple-300'
                  }`}
                >
                  {line.speaker}:{' '}
                </span>
                <span className="text-slate-200 leading-relaxed">
                  {line.text}
                </span>
              </div>
            ))
          )}
        </div>

        {status === 'live' && (
          <form onSubmit={handleSendTextNudge} className="flex items-center gap-2">
            <input
              type="text"
              value={nudgeText}
              onChange={(e) => setNudgeText(e.target.value)}
              placeholder="Send a text message into the live voice session..."
              className="flex-1 rounded-lg bg-slate-950 border border-slate-800 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={!nudgeText.trim()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-white cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Send</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
