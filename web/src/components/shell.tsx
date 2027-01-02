import { useEffect, useRef, useState } from 'react';
import { Moon, Search, Sun } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { CoinGeckoAttribution } from '@/components/coingecko-attribution';
import { SolanaMark } from '@/components/common';
import { TokenSearch } from '@/components/search';
import { useCases, useSnapshotSync } from '@/lib/api';
import { ago, dateTime } from '@/lib/format';
import { scrollToHash } from '@/lib/scroll';
import { titleOf } from '@/lib/pages';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

const screens = [
  { label: 'Explore Cases', to: '/cases' },
  { label: 'Token Case', to: '/case' },
  { label: 'Wallet Exposure', to: '/wallet' },
];

function Tabs({ className }: { className?: string }) {
  return (
    <nav aria-label="Screens" className={cn('flex items-stretch', className)}>
      {screens.map(({ label, to }) => (
        <NavLink key={to} to={to} className={({ isActive }) => cn('my-auto flex min-h-9 flex-1 items-center justify-center rounded-full px-2 text-center text-[13px] font-medium whitespace-nowrap transition-colors pointer-coarse:min-h-11 sm:flex-none sm:px-4 sm:text-[15px]', isActive ? 'bg-plate font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground')}>{label}</NavLink>
      ))}
    </nav>
  );
}

function ThemeToggle() {
  const { dark, toggle } = useTheme();
  const label = dark ? 'Use the light theme' : 'Use the dark theme';
  return <Button variant="outline" size="icon" onClick={toggle} aria-label={label} title={label} className="text-muted-foreground">{dark ? <Sun /> : <Moon />}</Button>;
}

export function Shell() {
  const [search, setSearch] = useState(false);
  const { hash, key, pathname } = useLocation();
  const { data } = useCases();
  useSnapshotSync(data?.meta.snapshotId);
  const asOf = data?.meta.asOf ?? null;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearch(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { document.title = titleOf(pathname); }, [pathname]);
  const lastPath = useRef(pathname);
  useEffect(() => {
    const samePage = lastPath.current === pathname;
    lastPath.current = pathname;
    if (!hash) { window.scrollTo({ top: 0 }); return; }
    return scrollToHash(hash.slice(1), samePage);
  }, [hash, pathname, hash ? key : '']); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:bg-popover focus:px-3 focus:py-2">Skip to content</a>
      <header className="sticky top-0 z-40 bg-background">
        <div className="mx-auto flex h-16 max-w-[1168px] items-center gap-4 px-4 sm:px-6">
          <Link to="/" className="flex min-h-11 shrink-0 items-center gap-2.5" aria-label="Haircut home">
            <img src="/assets/haircut-mark.svg" width="30" height="30" alt="" />
            <span className="font-display text-[20px] font-extrabold tracking-[-0.03em]">Haircut</span>
          </Link>
          <Tabs className="ml-4 hidden h-full gap-1 lg:flex" />
          {/* Apart from the tabs: it explains the number on all three screens and is not a screen of its own. */}
          <NavLink to="/method" className={({ isActive }) => cn('ml-auto inline-flex min-h-11 items-center text-[13px] font-medium whitespace-nowrap underline-offset-4 transition-colors hover:text-foreground hover:underline sm:text-[14px]', isActive ? 'text-foreground underline' : 'text-muted-foreground')}>How it works</NavLink>
          <Button variant="outline" onClick={() => setSearch(true)} className="-mr-2 text-muted-foreground" aria-label="Search tokens"><Search /><span className="hidden md:inline">Search</span><kbd className="hidden font-mono text-[12px] lg:inline">Ctrl K</kbd></Button>
          <ThemeToggle />
        </div>
        <Tabs className="mx-auto h-12 max-w-[1168px] px-2 pb-1 sm:px-4 lg:hidden" />
      </header>
      <main id="main" className="mx-auto w-full max-w-[1168px] flex-1 px-4 pt-4 pb-20 sm:px-6 sm:pt-6 sm:pb-28"><Outlet /></main>
      <footer className="border-t">
        <div className="mx-auto flex max-w-[1168px] flex-wrap items-center gap-x-6 gap-y-3 px-4 py-5 text-[13px] text-muted-foreground sm:px-6">
          <CoinGeckoAttribution labelClassName="" />
          <span className="inline-flex items-center gap-2"><SolanaMark className="h-3 w-4" /> Solana, read-only</span>
          <span className="num">{asOf ? <>Snapshot {dateTime(asOf)} UTC{typeof window !== 'undefined' && `, ${ago(asOf)}`}</> : 'Waiting for a snapshot'}</span>
          <Link to="/method" className="inline-flex min-h-11 items-center font-medium text-foreground hover:underline sm:ml-auto">How it works</Link>
        </div>
      </footer>
      <Dialog open={search} onOpenChange={setSearch}>
        <DialogContent className="top-[12vh] translate-y-0 sm:max-w-xl">
          <DialogHeader><DialogTitle>Open a token case</DialogTitle><DialogDescription>Search the snapshot, or paste any Solana mint to read it live.</DialogDescription></DialogHeader>
          <TokenSearch autoFocus onDone={() => setSearch(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
