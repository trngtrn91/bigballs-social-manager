"use client";

import { LogOut, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { TechButton } from "@/components/ui/TechButton";
import { cn } from "@/lib/api/client";
import { useAuth } from "@/lib/auth/AuthContext";

const NAV_ITEMS = [
  { href: "/", label: "// DASHBOARD" },
  { href: "/players", label: "// PLAYERS" },
  { href: "/templates", label: "// TEMPLATES" },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { user, isLoading, logout } = useAuth();

  if (pathname === "/login") {
    return <>{children}</>;
  }

  if (isLoading || !user) {
    return (
      <div className="bg-tech-grid flex min-h-screen items-center justify-center">
        <div className="font-mono-tech text-xs tracking-[0.2em] text-[#5c6370] uppercase">
          // INITIALIZING BIGBALLS OS...
        </div>
      </div>
    );
  }

  return (
    <div className="bg-tech-grid min-h-screen text-[#0b0c0f]">
      <header className="sticky top-0 z-40 border-b border-[#dde1e7] bg-[#f4f5f7]/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2.5">
              <svg
                width="26"
                height="26"
                viewBox="0 0 28 28"
                fill="none"
                aria-hidden="true"
                className="text-[#0b0c0f]"
              >
                <rect
                  x="2"
                  y="2"
                  width="24"
                  height="24"
                  stroke="currentColor"
                  strokeWidth="1.5"
                />
                <circle
                  cx="14"
                  cy="14"
                  r="6.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                />
                <circle cx="14" cy="14" r="1.8" fill="#06b6d4" />
                <path
                  d="M2 14H6M22 14H26M14 2V6M14 22V26"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
              </svg>
              <div>
                <div className="font-mono-tech text-xs font-semibold tracking-[0.18em] text-[#0b0c0f] uppercase">
                  BIGBALLS.OS
                </div>
                <div className="font-mono-tech text-[9px] tracking-[0.16em] text-[#5c6370] uppercase">
                  SOCIAL MANAGER v0.2
                </div>
              </div>
            </Link>

            <nav className="flex items-center gap-1 sm:gap-2">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.href === "/"
                    ? pathname === "/" || pathname.startsWith("/sessions")
                    : pathname.startsWith(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "font-mono-tech px-2.5 py-1.5 text-[11px] tracking-[0.14em] uppercase transition",
                      active
                        ? "border-b-2 border-[#0b0c0f] font-semibold text-[#0b0c0f]"
                        : "text-[#5c6370] hover:text-[#0b0c0f]",
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden items-center gap-2 border border-[#dde1e7] bg-white/80 px-2.5 py-1 sm:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-cyan-500" />
              <span className="font-mono-tech text-[10px] tracking-[0.12em] text-[#0b0c0f] uppercase">
                {user.fullName}
              </span>
              <span className="font-mono-tech text-[10px] text-[#5c6370] uppercase">
                [{user.role}]
              </span>
            </div>

            <Link href="/sessions/new">
              <TechButton size="sm" variant="solid">
                <Plus className="h-3.5 w-3.5" />
                NEW SESSION
              </TechButton>
            </Link>

            <button
              type="button"
              onClick={() => void logout()}
              title="Sign out"
              className="font-mono-tech inline-flex cursor-pointer items-center gap-1.5 border border-[#dde1e7] bg-white/80 px-2.5 py-1.5 text-[10px] tracking-[0.12em] text-[#5c6370] uppercase transition hover:border-[#0b0c0f] hover:text-[#0b0c0f]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden md:inline">EXIT</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-8">
        {children}
      </main>
    </div>
  );
}
