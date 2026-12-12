import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Sparkles,
  RotateCcw,
  Loader2,
  AlertCircle,
  SlidersHorizontal,
} from 'lucide-react';

interface ChatTurn {
  id: string;
  role: 'user' | 'model';
  text: string;
}

interface GeminiChatbotPanelProps {
  gateToken: string;
}

const MODEL_OPTIONS = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen (Balanced)',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite (Fast)',
  },
] as const;

export const GeminiChatbotPanel: React.FC<GeminiChatbotPanelProps> = ({
  gateToken,
}) => {
  const [model, setModel] = useState<'gemini-4-hydrogen' | 'gemini-3.5-flash-lite'>(
    'gemini-4-hydrogen',
  );
  const [systemInstruction, setSystemInstruction] = useState(
    'You are a clear, concise, helpful AI assistant inside MINI CHAT.AI.STUDIO.',
  );
  const [showConfig, setShowConfig] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns, streaming]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = input.trim();
    if (!cleaned || streaming) return;

    setError(null);
    setInput('');

    const historySnapshot = turns.map((t) => ({ role: t.role, text: t.text }));
    const userTurnId = `u-${Date.now()}`;
    const modelTurnId = `m-${Date.now() + 1}`;

    setTurns((prev) => [
      ...prev,
      { id: userTurnId, role: 'user', text: cleaned },
      { id: modelTurnId, role: 'model', text: '' },
    ]);
    setStreaming(true);

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${gateToken}`,
        },
        body: JSON.stringify({
          model,
          systemInstruction,
          history: historySnapshot,
          message: cleaned,
        }),
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(errPayload.error || `Request failed (${res.status}).`);
      }

      if (!res.body) {
        throw new Error('No response stream received from server.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const event of events) {
          const line = event.trim();
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice('data:'.length).trim();
          if (!jsonStr) continue;
          const parsed = JSON.parse(jsonStr) as {
            text?: string;
            done?: boolean;
            error?: string;
          };
          if (parsed.error) {
            throw new Error(parsed.error);
          }
          if (parsed.text) {
            setTurns((prev) =>
              prev.map((t) =>
                t.id === modelTurnId ? { ...t, text: t.text + parsed.text } : t,
              ),
            );
          }
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to reach Gemini Chat.';
      setError(msg);
      setTurns((prev) =>
        prev.filter((t) => !(t.id === modelTurnId && t.text.length === 0)),
      );
    } finally {
      setStreaming(false);
    }
  };

  return (
    <div className="bg-slate-900/75 border border-slate-800 rounded-xl overflow-hidden flex flex-col">
      <div className="border-b border-slate-800 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-500/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Gemini AI Chatbot
            </h2>
            <p className="text-xs text-slate-400">
              Multi-turn streaming assistant with customizable model &amp; instructions.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Gemini model"
            value={model}
            onChange={(e) =>
              setModel(
                e.target.value as 'gemini-4-hydrogen' | 'gemini-3.5-flash-lite',
              )
            }
            className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-blue-500"
          >
            {MODEL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setShowConfig((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
              showConfig
                ? 'bg-slate-800 text-white border-slate-700'
                : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800/70'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Instructions</span>
          </button>

          <button
            type="button"
            disabled={turns.length === 0 || streaming}
            onClick={() => {
              setTurns([]);
              setError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-950 text-slate-300 border border-slate-800 hover:bg-slate-800/70 disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>

      {showConfig && (
        <div className="border-b border-slate-800 bg-slate-950/70 px-5 py-3.5 space-y-1.5">
          <label
            htmlFor="ai-chat-system-instruction"
            className="block text-xs font-medium text-slate-300"
          >
            System Instruction
          </label>
          <textarea
            id="ai-chat-system-instruction"
            rows={2}
            value={systemInstruction}
            onChange={(e) => setSystemInstruction(e.target.value)}
            className="w-full rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-xs text-slate-100 focus:outline-none focus:border-blue-500"
          />
        </div>
      )}

      {error && (
        <div className="mx-5 mt-4 flex items-start gap-2.5 rounded-lg bg-red-950/50 border border-red-800/70 p-3 text-xs text-red-200">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="p-5 space-y-4 min-h-[340px] max-h-[500px] overflow-y-auto bg-slate-950/40">
        {turns.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <p className="text-sm text-slate-300 font-medium">
              Start a conversation with {model}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Ask questions, draft replies, brainstorm code, or test multi-turn prompts with streaming output.
            </p>
          </div>
        ) : (
          turns.map((turn) => (
            <div
              key={turn.id}
              className={`flex ${
                turn.role === 'user' ? 'justify-end' : 'justify-start'
              }`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  turn.role === 'user'
                    ? 'bg-blue-600/20 border border-blue-500/35 text-slate-100'
                    : 'bg-slate-900/90 border border-slate-800 text-slate-200'
                }`}
              >
                <div className="text-[11px] font-medium text-slate-400 mb-1">
                  {turn.role === 'user' ? 'You' : model}
                </div>
                {turn.text || (streaming ? 'Thinking...' : '')}
              </div>
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => void handleSend(e)}
        className="border-t border-slate-800 p-4 bg-slate-900/80 flex items-end gap-3"
      >
        <textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void handleSend(e);
            }
          }}
          placeholder="Message Gemini... (Enter to send, Shift+Enter for new line)"
          className="flex-1 resize-none rounded-lg bg-slate-950 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
        />
        <button
          type="submit"
          disabled={streaming || !input.trim()}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-50 text-white shrink-0 cursor-pointer"
        >
          {streaming ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Streaming</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" />
              <span>Send</span>
            </>
          )}
        </button>
      </form>
    </div>
  );
};
