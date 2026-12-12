import React from 'react';
import { Check, CheckCheck } from 'lucide-react';
import type { ChatMessage, SenderRole } from '../types/chat';
import { formatShortTime } from '../lib/exportDocument';

interface MessageBubbleProps {
  message: ChatMessage;
  viewerRole: SenderRole;
}

export const MessageBubble: React.FC<MessageBubbleProps> = ({
  message,
  viewerRole,
}) => {
  const isOwnMessage = message.sender === viewerRole;
  const isHostMessage = message.sender === 'host';
  const isReadByOther = isHostMessage
    ? message.readByVisitor
    : message.readByAdmin;

  return (
    <div
      className={`flex flex-col ${
        isOwnMessage ? 'items-end' : 'items-start'
      }`}
    >
      <div className="flex items-center gap-2 mb-1 px-1 text-xs text-slate-400">
        <span className="font-medium text-slate-300">
          {message.senderName}
        </span>
        <span aria-hidden="true">·</span>
        <span>{isHostMessage ? 'Owner' : 'Visitor'}</span>
        <span aria-hidden="true">·</span>
        <span className="font-mono tabular-nums text-[11px] text-slate-500">
          {formatShortTime(message.createdAt)}
        </span>
      </div>

      <div
        className={`max-w-[85%] sm:max-w-[72%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words ${
          isOwnMessage
            ? 'bg-gradient-to-br from-blue-600/90 to-indigo-600/90 text-white border border-blue-400/20'
            : 'bg-slate-900/90 text-slate-100 border border-slate-800'
        }`}
      >
        {message.text}
      </div>

      {isOwnMessage && (
        <div className="flex items-center gap-1 mt-1 px-1 text-[11px] text-slate-500">
          {isReadByOther ? (
            <>
              <CheckCheck className="w-3.5 h-3.5 text-blue-400" />
              <span>Read</span>
            </>
          ) : (
            <>
              <Check className="w-3.5 h-3.5 text-slate-500" />
              <span>Saved</span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
