import { GoogleGenAI, Modality, type LiveServerMessage } from '@google/genai';
import type { WebSocket } from 'ws';

const HTTP_OPTIONS = {
  headers: {
    'User-Agent': 'aistudio-build',
  },
};

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim() ?? '';
  if (!key) {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please check your key in Settings > Secrets.',
    );
  }
  return key;
}

// Default v1 client for standard generateContent / chats (gemini-4-hydrogen, gemini-3.5-flash-lite)
let cachedDefaultAi: GoogleGenAI | null = null;
export function getDefaultAi(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!cachedDefaultAi) {
    cachedDefaultAi = new GoogleGenAI({
      apiKey,
      httpOptions: HTTP_OPTIONS,
    });
  }
  return cachedDefaultAi;
}

// Dedicated v1beta client for Decisions API (gemini-decision-1)
let cachedDecisionsAi: GoogleGenAI | null = null;
export function getDecisionsAi(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!cachedDecisionsAi) {
    cachedDecisionsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: HTTP_OPTIONS,
    });
  }
  return cachedDecisionsAi;
}

// Dedicated v1beta client for Live API (gemini-4-live) & voices.list
let cachedLiveAi: GoogleGenAI | null = null;
export function getLiveAi(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!cachedLiveAi) {
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: HTTP_OPTIONS,
    });
  }
  return cachedLiveAi;
}

export const ALLOWED_CHAT_MODELS = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
] as const;

export type AllowedChatModel = (typeof ALLOWED_CHAT_MODELS)[number];

export function parseChatModel(input: unknown): AllowedChatModel {
  if (input === 'gemini-3.5-flash-lite') return 'gemini-3.5-flash-lite';
  return 'gemini-4-hydrogen';
}

export function extractApiError(err: unknown): {
  status: number;
  message: string;
} {
  if (err && typeof err === 'object') {
    const anyErr = err as {
      status?: number;
      code?: number;
      message?: string;
    };
    const msg =
      typeof anyErr.message === 'string' && anyErr.message.trim()
        ? anyErr.message.trim()
        : 'Gemini API request failed.';
    const statusCandidate =
      typeof anyErr.status === 'number'
        ? anyErr.status
        : typeof anyErr.code === 'number'
          ? anyErr.code
          : 500;
    const status =
      statusCandidate >= 400 && statusCandidate < 600 ? statusCandidate : 500;
    return { status, message: msg };
  }
  return {
    status: 500,
    message: err instanceof Error ? err.message : 'Gemini API request failed.',
  };
}

export async function openLiveVoiceBridge(options: {
  clientWs: WebSocket;
  voiceName: string;
  systemInstruction: string;
}): Promise<void> {
  const { clientWs, voiceName, systemInstruction } = options;
  const liveAi = getLiveAi();

  let closed = false;
  const session = await liveAi.live.connect({
    model: 'gemini-4-live',
    config: {
      responseModalities: [Modality.AUDIO],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: {
            voiceName: voiceName || 'Zephyr',
          },
        },
      },
      systemInstruction:
        systemInstruction.trim() ||
        'You are a concise, helpful real-time voice assistant for MINI CHAT.AI.STUDIO.',
    },
    callbacks: {
      onmessage: (message: LiveServerMessage) => {
        if (closed || clientWs.readyState !== clientWs.OPEN) return;

        const content = message.serverContent;
        if (content?.inputTranscription?.text) {
          clientWs.send(
            JSON.stringify({ inputTranscript: content.inputTranscription.text }),
          );
        }
        if (content?.outputTranscription?.text) {
          clientWs.send(
            JSON.stringify({
              outputTranscript: content.outputTranscription.text,
            }),
          );
        }
        for (const part of content?.modelTurn?.parts ?? []) {
          if (part.inlineData?.data) {
            clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
          }
        }
        if (content?.interrupted) {
          clientWs.send(JSON.stringify({ interrupted: true }));
        }
        if (content?.turnComplete) {
          clientWs.send(JSON.stringify({ turnComplete: true }));
        }
      },
      onerror: (err: unknown) => {
        if (closed || clientWs.readyState !== clientWs.OPEN) return;
        const { message } = extractApiError(err);
        clientWs.send(JSON.stringify({ error: message }));
      },
      onclose: () => {
        if (!closed && clientWs.readyState === clientWs.OPEN) {
          clientWs.close();
        }
        closed = true;
      },
    },
  });

  if (clientWs.readyState === clientWs.OPEN) {
    clientWs.send(JSON.stringify({ ready: true, voiceName }));
  }

  clientWs.on('message', (raw) => {
    if (closed) return;
    try {
      const parsed = JSON.parse(raw.toString()) as {
        audio?: string;
        text?: string;
      };
      if (typeof parsed.audio === 'string' && parsed.audio.length > 0) {
        session.sendRealtimeInput({
          audio: {
            data: parsed.audio,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } else if (typeof parsed.text === 'string' && parsed.text.trim()) {
        session.sendRealtimeInput({
          text: parsed.text.trim(),
        });
      }
    } catch {
      // Ignore malformed frame
    }
  });

  const cleanup = () => {
    if (closed) return;
    closed = true;
    try {
      session.close();
    } catch {
      // Ignore close error
    }
  };

  clientWs.on('close', cleanup);
  clientWs.on('error', cleanup);
}
