import React from 'react';
import {
  LayoutDashboard,
  Inbox,
  FolderArchive,
  Activity,
  Settings,
  LogOut,
  Sparkles,
} from 'lucide-react';

interface AdminSidebarProps {
  currentPath: string;
  unreadCount: number;
  pendingActivityCount?: number;
  adminEmail: string;
  onNavigate: (path: string) => void;
  onSignOut: () => void;
}

export const AdminSidebar: React.FC<AdminSidebarProps> = ({
  currentPath,
  unreadCount,
  pendingActivityCount = 0,
  adminEmail,
  onNavigate,
  onSignOut,
}) => {
  const navItems = [
    { label: 'Overview', path: '/admin/dashboard', icon: LayoutDashboard },
    {
      label: 'Inbox',
      path: '/admin/inbox',
      icon: Inbox,
      count: unreadCount > 0 ? unreadCount : undefined,
    },
    { label: 'Conversations', path: '/admin/conversations', icon: FolderArchive },
    {
      label: 'Activity & Alerts',
      path: '/admin/activity',
      icon: Activity,
      count: pendingActivityCount > 0 ? pendingActivityCount : undefined,
    },
    { label: 'AI Studio', path: '/ai-studio', icon: Sparkles },
    { label: 'Settings', path: '/admin/settings', icon: Settings },
  ];

  return (
    <aside className="no-print w-full lg:w-64 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-800/80 bg-[#090E1A] p-4 flex flex-col justify-between">
      <div className="space-y-6">
        <div className="px-2 pt-1">
          <div className="text-xs font-medium text-slate-400">
            Owner Workspace
          </div>
          <div className="text-sm font-semibold text-white truncate mt-0.5">
            {adminEmail}
          </div>
        </div>

        <nav className="flex lg:flex-col gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = currentPath === item.path;
            return (
              <button
                key={item.path}
                type="button"
                onClick={() => onNavigate(item.path)}
                className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-slate-800/90 text-white border border-slate-700/80'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/70'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && (
                  <span className="font-mono tabular-nums text-xs text-blue-400 font-semibold">
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

      <div className="hidden lg:block pt-6 border-t border-slate-800/80">
        <button
          type="button"
          onClick={onSignOut}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-400 hover:text-red-300 hover:bg-slate-900/70 transition-colors cursor-pointer"
        >
          <LogOut className="w-4 h-4 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </aside>
  );
};
