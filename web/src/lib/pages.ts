/** The screens a search engine may list, with the words it shows for them. Read by scripts/prerender.ts and by the open page. */
export const origin = 'https://haircut-phi.vercel.app';

export const pages: Record<string, { title: string; description: string }> = {
  '/': {
    title: 'Haircut: what a Solana token really sells for',
    description: 'Estimate how many dollars come back when you sell a Solana token into its liquidity pool, before you sell. Free, read-only, checked against executed sales.',
  },
  '/cases': {
    title: 'Solana token liquidity: what a $1,000 sale returns | Haircut',
    description: 'Real Solana tokens where a $1,000 sale lost the most in about six hours, and what the same sale returns from active and dead pools. Updated with each snapshot.',
  },
  '/wallet': {
    title: 'What would your Solana wallet really sell for? | Haircut',
    description: 'A wallet balance is a price, not what a sale returns. See an estimate for each position from the pool it has to be sold into. Only the public address is read.',
  },
  '/method': {
    title: 'How to calculate the price impact of a Solana sale | Haircut',
    description: 'The formula for what a Solana token sale returns, a worked example, why a swap pays less than the wallet shows, and how the estimate did against executed sales.',
  },
};

export const titleOf = (path: string) => pages[path]?.title ?? (path.startsWith('/case') ? 'Token Case | Haircut' : pages['/'].title);
