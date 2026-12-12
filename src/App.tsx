import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, isVerifiedAdmin } from './lib/firebase';
import {
  DEFAULT_PLATFORM_SETTINGS,
  getPlatformSettings,
} from './lib/chatService';
import type { PlatformSettings } from './types/chat';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navbar } from './components/Navbar';
import { Footer } from './components/Footer';
import { AccessAndChatFlow } from './pages/AccessAndChatFlow';
import { PreviousChatsPage } from './pages/PreviousChatsPage';
import { AdminWorkspace } from './pages/AdminWorkspace';
import { AiStudioPage } from './pages/AiStudioPage';
import {
  AboutPage,
  ContactPage,
  PrivacyPage,
  TermsPage,
} from './pages/InfoPages';

function normalizePath(pathname: string): string {
  if (!pathname || pathname === '/') return '/';
  return pathname.endsWith('/') && pathname.length > 1
    ? pathname.slice(0, -1)
    : pathname;
}

export default function App() {
  const [currentPath, setCurrentPath] = useState<string>(() =>
    normalizePath(window.location.pathname),
  );
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [gateLoading, setGateLoading] = useState(true);
  const [gateConfigured, setGateConfigured] = useState(true);
  const [gateToken, setGateToken] = useState<string | null>(null);
  const [gateRole, setGateRole] = useState<'customer' | 'admin' | null>(null);

  const [settings, setSettings] = useState<PlatformSettings>({
    ...DEFAULT_PLATFORM_SETTINGS,
    updatedAt: null,
  });

  const gateUnlocked = Boolean(gateToken && gateRole);

  const navigate = useCallback((to: string) => {
    const target = normalizePath(to);
    if (target !== normalizePath(window.location.pathname)) {
      window.history.pushState({}, '', target);
    }
    setCurrentPath(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setCurrentPath(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    void fetch('/api/gate/status')
      .then((res) => res.json())
      .then(
        (data: {
          configured?: boolean;
          customerConfigured?: boolean;
          adminConfigured?: boolean;
        }) => {
          setGateConfigured(
            Boolean(
              data.configured ??
                (data.customerConfigured || data.adminConfigured),
            ),
          );
        },
      )
      .catch(() => {
        setGateConfigured(true);
      })
      .finally(() => {
        setGateLoading(false);
      });
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    void getPlatformSettings()
      .then((loaded) => setSettings(loaded))
      .catch(() => {
        // Fallback to defaults silently
      });
  }, [authReady, user]);

  const handleOpenAdminInbox = useCallback(() => {
    navigate('/admin/inbox');
  }, [navigate]);

  const handleOpenPreviousChats = useCallback(() => {
    navigate('/previous-chats');
  }, [navigate]);

  const handleOpenAiStudio = useCallback(() => {
    navigate('/ai-studio');
  }, [navigate]);

  const handleLockGate = useCallback(() => {
    setGateToken(null);
    setGateRole(null);
    navigate('/');
  }, [navigate]);

  const renderPage = () => {
    if (currentPath === '/about' && gateUnlocked) {
      return <AboutPage settings={settings} onNavigate={navigate} />;
    }
    if (currentPath === '/contact' && gateUnlocked) {
      return <ContactPage settings={settings} onNavigate={navigate} />;
    }
    if (currentPath === '/privacy') {
      return <PrivacyPage settings={settings} onNavigate={navigate} />;
    }
    if (currentPath === '/terms') {
      return <TermsPage settings={settings} onNavigate={navigate} />;
    }

    if (gateUnlocked && gateToken && user && currentPath === '/ai-studio') {
      const adminUser = gateRole === 'admin' && isVerifiedAdmin(user);
      return (
        <AiStudioPage
          gateToken={gateToken}
          isAdmin={adminUser}
          onBackToChat={() => navigate(adminUser ? '/admin/inbox' : '/')}
        />
      );
    }

    if (
      gateUnlocked &&
      user &&
      (currentPath === '/previous-chats' || currentPath === '/previous-chat')
    ) {
      return (
        <PreviousChatsPage
          user={user}
          settings={settings}
          onBackToLiveChat={() =>
            navigate(
              gateRole === 'admin' && isVerifiedAdmin(user)
                ? '/admin/inbox'
                : '/',
            )
          }
        />
      );
    }

    if (
      gateUnlocked &&
      gateRole === 'admin' &&
      currentPath.startsWith('/admin') &&
      isVerifiedAdmin(user)
    ) {
      return (
        <AdminWorkspace
          currentPath={currentPath}
          user={user}
          authReady={authReady}
          settings={settings}
          onSettingsSaved={(updated) => setSettings(updated)}
          onNavigate={navigate}
        />
      );
    }

    return (
      <AccessAndChatFlow
        gateConfigured={gateConfigured}
        gateUnlocked={gateUnlocked}
        gateRole={gateRole}
        gateLoading={gateLoading}
        user={user}
        authReady={authReady}
        settings={settings}
        onUnlock={(token, role) => {
          setGateToken(token);
          setGateRole(role);
        }}
        onConfiguredAndUnlock={(token, role) => {
          setGateConfigured(true);
          setGateToken(token);
          setGateRole(role);
        }}
        onLockGate={handleLockGate}
        onOpenAdminInbox={handleOpenAdminInbox}
        onOpenPreviousChats={handleOpenPreviousChats}
        onOpenAiStudio={handleOpenAiStudio}
      />
    );
  };

  return (
    <ErrorBoundary onReset={() => navigate('/')}>
      <div className="min-h-screen flex flex-col bg-[#070B14] text-slate-100">
        <Navbar
          gateUnlocked={gateUnlocked}
          gateRole={gateRole}
          user={user}
          currentPath={currentPath}
          onNavigate={navigate}
        />
        <main className="flex-1">{renderPage()}</main>
        <Footer onNavigate={navigate} />
      </div>
    </ErrorBoundary>
  );
}
