import React, { useState } from 'react';
import { Send, Loader2 } from 'lucide-react';

interface ChatInputProps {
  disabled?: boolean;
  disabledReason?: string;
  placeholder?: string;
  onSend: (text: string) => Promise<void>;
}

const MAX_LENGTH = 4000;

export const ChatInput: React.FC<ChatInputProps> = ({
  disabled = false,
  disabledReason,
  placeholder = 'Write your message...',
  onSend,
}) => {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending || disabled) return;

    setSending(true);
    setError(null);
    try {
      await onSend(trimmed);
      setText('');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save message. Please retry.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  if (disabled) {
    return (
      <div className="border-t border-slate-800/80 bg-slate-950/60 px-4 sm:px-6 py-4 text-center text-xs text-slate-400">
        {disabledReason || 'This conversation has been marked as resolved.'}
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="no-print border-t border-slate-800/80 bg-slate-950/60 p-4 sm:px-6"
    >
      {error && (
        <div className="mb-2 text-xs text-red-400" role="alert">
          {error}
        </div>
      )}
      <div className="flex items-end gap-3">
        <div className="flex-1">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, MAX_LENGTH))}
            onKeyDown={handleKeyDown}
            rows={2}
            placeholder={placeholder}
            aria-label="Message input"
            className="w-full resize-none rounded-lg bg-slate-900/90 border border-slate-800 px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 transition-colors"
          />
          <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
            <span>Press Enter to send · Shift+Enter for new line</span>
            <span className="font-mono tabular-nums">
              {text.length}/{MAX_LENGTH}
            </span>
          </div>
        </div>

        <button
          type="submit"
          disabled={!text.trim() || sending}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 h-11 rounded-lg text-sm font-semibold bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white transition-all whitespace-nowrap shrink-0 cursor-pointer"
        >
          {sending ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Send className="w-4 h-4" />
          )}
          <span>{sending ? 'Saving...' : 'Send'}</span>
        </button>
      </div>
    </form>
  );
};
