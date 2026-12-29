import Link from 'next/link';
import LogoMark from '@/components/brand/logo-mark';
import SiteFooter from './site-footer';
import ThemeButtons from './theme-buttons';
import { SIGNUP_URL } from './links';

// Header and footer for /nodm and the blog, with the Light / Dark buttons.
export default function ReadingShell({ children }: { children: React.ReactNode }) {
  const link = 'text-[15px] font-semibold text-ink-soft transition-colors hover:text-ink';
  return (
    <>
      <div className="themed overflow-x-clip">
        <header className="sticky top-0 z-40 border-b border-line bg-paper/90 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1240px] items-center justify-between gap-3 px-4 sm:px-8">
            <Link href="/" className="flex items-center gap-2.5" aria-label="Influnet home">
              <LogoMark size={28} />
              <span className="font-display text-[22px] font-bold tracking-[-0.02em]">influnet</span>
            </Link>
            <div className="flex items-center gap-3 sm:gap-6">
              <Link href="/creators" className={`hidden lg:block ${link}`}>For creators</Link>
              <Link href="/business" className={`hidden lg:block ${link}`}>For brands</Link>
              <Link href="/nodm" className={`hidden md:block ${link}`}>#NoDMOnlyInflunet</Link>
              <Link href="/blog" className={link}>Blog</Link>
              <ThemeButtons />
              <a
                href={SIGNUP_URL.creator}
                className="hidden h-10 items-center whitespace-nowrap rounded-full bg-ink px-4 text-[15px] font-semibold text-paper transition-colors hover:bg-ink-soft sm:flex"
              >
                Create profile
              </a>
            </div>
          </div>
        </header>
        <main>{children}</main>
      </div>
      <SiteFooter />
    </>
  );
}
