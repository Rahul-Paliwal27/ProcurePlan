'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ReactNode, useEffect, useState } from 'react';
import { useAuth } from './auth';
import { useRecords } from './data';
import { Brand, ErrorNotice, Icon, Loading } from './ui';
import { label } from '../lib/api';

export function Shell({ children }: { children: ReactNode }) {
  const { identity, loading, switchWorkspace, logout } = useAuth();
  const router = useRouter();
  const path = usePathname();
  const [error, setError] = useState<unknown>(null);
  const [switching, setSwitching] = useState(false);
  const active = identity?.active_membership;
  const role = active?.role;
  const observer = role === 'observer';
  const notifications = useRecords(active && !observer && role !== 'admin' ? '/notifications?unread_only=true&offset=0' : null, active?.id);
  const unread = Number(notifications.meta?.unread || 0);
  useEffect(() => { if (!loading && !identity) router.replace('/login'); }, [identity, loading, router]);
  if (loading || !identity) return <Loading />;
  const nav = role === 'customer' ? [
    { href: '/marketplace/new', title: 'New Project', icon: 'project' },
    { href: '/marketplace', title: 'My Projects', icon: 'grid' },
    { href: '/profile', title: 'Profile', icon: 'user' },
    { href: '/inbox', title: 'Inbox', icon: 'inbox' },
  ] : role === 'contractor' || role === 'supplier' ? [
    { href: '/marketplace', title: 'Marketplace', icon: 'project' },
    { href: '/marketplace/overview', title: 'Overview', icon: 'grid' },
    { href: '/profile', title: 'Profile', icon: 'user' },
    { href: '/inbox', title: 'Inbox', icon: 'inbox' },
  ] : observer ? [
    { href: '/admin', title: 'Platform Traffic', icon: 'grid' },
    { href: '/admin/feedback', title: 'Feedback', icon: 'inbox' },
    { href: '/admin/suggestions', title: 'Improvement Suggestions', icon: 'project' },
  ] : [{ href: '/workspace', title: 'Archived workspace', icon: 'shield' }];
  async function change(id: string) {
    setSwitching(true); setError(null);
    try {
      await switchWorkspace(id);
      const chosen = identity?.memberships.find(m => m.id === id);
      window.location.assign(chosen?.role === 'observer' ? '/admin' : chosen?.role === 'admin' ? '/workspace' : '/marketplace');
    } catch (value) { setError(value); setSwitching(false); }
  }
  return <div className="app-shell">
    <aside className="sidebar">
      <Brand light />
      <div className="workspace-picker">
        <span className="eyebrow">Current workspace</span>
        <select aria-label="Choose assigned workspace" disabled={switching} value={active?.id || ''} onChange={event => void change(event.target.value)}>
          {!active && <option value="">Choose workspace</option>}
          {identity.memberships.map(m => <option key={m.id} value={m.id}>{m.role === 'observer' ? 'Admin' : label(m.role)} · {m.org_name}</option>)}
        </select>
        <small>{active?.org_name || 'Select an assigned membership'}</small>
      </div>
      <nav aria-label="Primary navigation">{nav.map(item => <Link key={item.href}
        className={path === item.href || (item.href === '/marketplace' && role === 'customer' && path.startsWith('/marketplace/projects')) ? 'nav-link active' : 'nav-link'}
        href={item.href}><Icon name={item.icon} size={18} />{item.title}{item.href === '/inbox' && unread > 0 && <span className="nav-count">{unread}</span>}</Link>)}</nav>
      <div className="sidebar-bottom">
        <div className="academic-note"><span className="tiny-dot" />Academic workspace<small>Simulated procurement</small></div>
        <div className="user-block"><span className="avatar">{identity.user.name.slice(0, 2).toUpperCase()}</span>
          <div><strong>{identity.user.name}</strong><small>{observer ? 'Admin' : label(role || 'Choose workspace')}</small></div>
          <button className="logout" onClick={() => void logout()} aria-label="Sign out">↗</button>
        </div>
      </div>
    </aside>
    <div className="main-frame">
      <header className="topbar"><div className="breadcrumb">ProcurePlan <span>/</span> {nav.find(item => item.href === path)?.title || (path.startsWith('/marketplace/projects') ? 'Project' : label(path.split('/')[1]))}</div>
        <div className="topbar-right"><span className="timezone">Asia / Kolkata</span>
          {!observer && role !== 'admin' && <Link href="/inbox" aria-label={`Open inbox${unread ? `, ${unread} unread` : ''}`} className="icon-button"><Icon name="inbox" /></Link>}
        </div>
      </header>
      <main id="main-content"><ErrorNotice error={error} />{!active ? <div className="workspace-required"><h1>Choose your workspace.</h1></div> : switching ? <Loading /> : children}</main>
      <footer className="app-footer"><span>ProcurePlan Solar</span><span>Simulated procurement · INR</span></footer>
    </div>
  </div>;
}
