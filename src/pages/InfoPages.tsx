import React from 'react';
import { ArrowRight, Mail } from 'lucide-react';
import { ADMIN_EMAIL } from '../lib/firebase';
import type { PlatformSettings } from '../types/chat';

interface InfoPageProps {
  settings: PlatformSettings;
  onNavigate: (path: string) => void;
}

export const AboutPage: React.FC<InfoPageProps> = ({ onNavigate }) => (
  <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-6">
    <h1 className="font-display text-3xl font-bold text-white">
      About MINI CHAT.AI.STUDIO
    </h1>
    <p className="text-slate-300 leading-relaxed">
      MINI CHAT.AI.STUDIO is a private, secret-code-gated direct messaging workspace where verified Google/Gmail users connect and chat directly with {ADMIN_EMAIL}.
    </p>
    <p className="text-slate-400 leading-relaxed text-sm">
      Every conversation is automatically saved as a persistent digital document linked strictly to your Google account so your message history is always available when you return, and can be exported anytime as PDF or TXT.
    </p>
    <div className="pt-2">
      <button
        type="button"
        onClick={() => onNavigate('/')}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
      >
        <span>Return to Chat</span>
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  </div>
);

export const ContactPage: React.FC<InfoPageProps> = ({ onNavigate }) => (
  <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-6">
    <h1 className="font-display text-3xl font-bold text-white">
      Direct Contact
    </h1>
    <p className="text-slate-300 leading-relaxed">
      Enter the secret entry code and sign in with your Google account to chat live with{' '}
      <span className="font-mono text-white">{ADMIN_EMAIL}</span>, or email directly using the address below.
    </p>
    <div className="pt-2 flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => onNavigate('/')}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white cursor-pointer"
      >
        <span>Open Direct Chat</span>
        <ArrowRight className="w-4 h-4" />
      </button>
      <a
        href={`mailto:${ADMIN_EMAIL}`}
        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold bg-slate-900 hover:bg-slate-800 text-slate-100 border border-slate-700/80"
      >
        <Mail className="w-4 h-4 text-blue-400" />
        <span>{ADMIN_EMAIL}</span>
      </a>
    </div>
  </div>
);

export const PrivacyPage: React.FC<InfoPageProps> = ({ settings, onNavigate }) => (
  <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-6">
    <h1 className="font-display text-3xl font-bold text-white">
      Privacy Policy
    </h1>
    <div className="space-y-4 text-sm text-slate-300 leading-relaxed">
      <section className="bg-slate-900/60 border border-slate-800 rounded-xl p-6 space-y-2">
        <h2 className="font-display text-base font-semibold text-white">
          1. Secret Entry Gate &amp; Google Authentication
        </h2>
        <p className="text-slate-400">
          Access to MINI CHAT.AI.STUDIO requires passing the server-verified secret code gate followed by Google Sign-In. Only you and the site administrator ({settings.hostDisplayName}) can view your conversation document.
        </p>
      </section>

      <section className="bg-slate-900/60 border border-slate-800 rounded-xl p-6 space-y-2">
        <h2 className="font-display text-base font-semibold text-white">
          2. Online Document Storage &amp; Retention
        </h2>
        <p className="text-slate-400">
          Your conversation and Gmail display metadata are stored online in Cloud Firestore under an active retention period of{' '}
          <span className="font-mono text-white tabular-nums">
            {settings.retentionDays} days
          </span>
          . You may export or permanently delete your conversation document at any time directly inside your chat window.
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="text-xs font-medium text-blue-400 hover:underline cursor-pointer"
          >
            Go to your conversation
          </button>
        </div>
      </section>
    </div>
  </div>
);

export const TermsPage: React.FC<InfoPageProps> = ({ settings }) => (
  <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-6">
    <h1 className="font-display text-3xl font-bold text-white">
      Terms of Service
    </h1>
    <div className="space-y-4 text-sm text-slate-400 leading-relaxed">
      <p>
        By unlocking MINI CHAT.AI.STUDIO and signing in with your Google account, you agree to use this messaging service responsibly and refrain from abusive or automated traffic.
      </p>
      <p>
        Conversations are saved as digital documents subject to the published{' '}
        <span className="font-mono text-slate-200 tabular-nums">
          {settings.retentionDays}-day
        </span>{' '}
        retention policy.
      </p>
    </div>
  </div>
);
