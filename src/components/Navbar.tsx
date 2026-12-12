import React from 'react';
import type { User } from 'firebase/auth';
import { isVerifiedAdmin, switchGoogleAccount } from '../lib/firebase';

interface NavbarProps {
  gateUnlocked: boolean;
  gateRole: 'customer' | 'admin' | null;
  user: User | null;
  currentPath: string;
  onNavigate: (path: string) => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  gateUnlocked,
  gateRole,
  user,
  currentPath,
  onNavigate,
}) => {
  const admin = gateRole === 'admin' && isVerifiedAdmin(user);

  const navLinks =
    gateUnlocked && user
      ? [
          ...(admin
            ? [{ label: 'Owner Inbox', path: '/admin/inbox' }]
            : [{ label: 'Chat', path: '/' }]),
          { label: 'AI Studio', path: '/ai-studio' },
          { label: 'Previous Chats', path: '/previous-chats' },
          { label: 'Privacy', path: '/privacy' },
        ]
      : [
          { label: 'Login', path: '/' },
          { label: 'Privacy', path: '/privacy' },
          { label: 'Terms', path: '/terms' },
        ];

  return (
    <header className="no-print sticky top-0 z-40 border-b border-slate-800/80 bg-[#070B14]/85 backdrop-blur-md">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onNavigate(admin ? '/admin/inbox' : '/')}
          className="font-display text-base sm:text-lg font-bold tracking-tight text-white hover:text-blue-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          MINI CHAT.AI.STUDIO
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav className="flex items-center gap-5 sm:gap-6 text-xs sm:text-sm font-medium overflow-x-auto">
          {navLinks.map((item) => {
            const isActive =
              item.path === '/'
                ? currentPath === '/'
                : currentPath.startsWith(item.path);
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => onNavigate(item.path)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer py-1 ${
                  isActive
                    ? 'text-white border-b border-blue-400'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="hidden sm:flex items-center gap-3 shrink-0">
          {gateUnlocked && user ? (
            <button
              type="button"
              onClick={() => void switchGoogleAccount()}
              className="inline-flex items-center justify-center px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 hover:bg-slate-800 text-slate-100 border border-slate-700/80 transition-colors whitespace-nowrap shrink-0 cursor-pointer max-w-[200px] truncate"
            >
              {user.email || 'Switch Google Account'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="inline-flex items-center justify-center px-4 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              {gateUnlocked ? 'Google Sign-In' : 'Enter Code'}
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
