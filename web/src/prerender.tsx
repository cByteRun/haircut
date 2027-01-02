import { renderToString } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import type { CasesView } from '@shared/types';
import { Shell } from '@/components/shell';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Cases } from '@/screens/Cases';
import { Landing } from '@/screens/Landing';
import { Method } from '@/screens/Method';
import { Wallet } from '@/screens/Wallet';

/** A screen as HTML, the same components and numbers a reader sees. Used at build time by scripts/prerender.ts. */
export function render(path: string, cases: CasesView): string {
  const client = new QueryClient();
  client.setQueryData(['cases'], cases);
  return renderToString(
    <QueryClientProvider client={client}><TooltipProvider><MemoryRouter initialEntries={[path]}><Routes><Route element={<Shell />}>
      <Route index element={<Landing />} /><Route path="cases" element={<Cases />} /><Route path="wallet" element={<Wallet />} /><Route path="method" element={<Method />} />
    </Route></Routes></MemoryRouter></TooltipProvider></QueryClientProvider>,
  );
}
