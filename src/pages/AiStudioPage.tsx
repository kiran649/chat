import React, { useState } from 'react';
import {
  Sparkles,
  FileText,
  Scale,
  Radio,
  ArrowLeft,
} from 'lucide-react';
import { GeminiChatbotPanel } from '../components/ai/GeminiChatbotPanel';
import { DocumentAnalyzerPanel } from '../components/ai/DocumentAnalyzerPanel';
import { DecisionsWorkbenchPanel } from '../components/ai/DecisionsWorkbenchPanel';
import { LiveVoicePanel } from '../components/ai/LiveVoicePanel';

interface AiStudioPageProps {
  gateToken: string;
  isAdmin: boolean;
  onBackToChat: () => void;
}

type StudioTool = 'chat' | 'docs' | 'decide' | 'voice';

const STUDIO_TABS: Array<{
  id: StudioTool;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'chat', label: 'Gemini Chat', icon: Sparkles },
  { id: 'docs', label: 'Analyze Docs', icon: FileText },
  { id: 'decide', label: 'Sort & Decide', icon: Scale },
  { id: 'voice', label: 'Live Voice', icon: Radio },
];

export const AiStudioPage: React.FC<AiStudioPageProps> = ({
  gateToken,
  isAdmin,
  onBackToChat,
}) => {
  const [activeTool, setActiveTool] = useState<StudioTool>('chat');

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            AI Studio Workspace
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Gemini Chat, Document &amp; File Analysis, Calibrated Decisions, and Live Voice.
          </p>
        </div>

        <button
          type="button"
          onClick={onBackToChat}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-900 hover:bg-slate-800 text-slate-200 border border-slate-700/80 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>{isAdmin ? 'Back to Owner Inbox' : 'Back to Direct Chat'}</span>
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 p-1.5 bg-slate-900/85 border border-slate-800 rounded-xl">
        {STUDIO_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTool === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTool(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTool === 'chat' && <GeminiChatbotPanel gateToken={gateToken} />}
      {activeTool === 'docs' && <DocumentAnalyzerPanel gateToken={gateToken} />}
      {activeTool === 'decide' && (
        <DecisionsWorkbenchPanel gateToken={gateToken} />
      )}
      {activeTool === 'voice' && <LiveVoicePanel gateToken={gateToken} />}
    </div>
  );
};
