"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Disc3 } from "lucide-react";

const NAV_LINKS = [
  { href: "/features", label: "Features" },
  { href: "/album", label: "Albums" },
  { href: "/vici", label: "Vici Engine" },
  { href: "/about", label: "About" },
];

export function Navbar() {
  const pathname = usePathname() ?? "";
  const isAlbumRoute =
    pathname === "/album" || pathname.startsWith("/album/");

  if (isAlbumRoute) {
    return null;
  }

  return (
    <nav className="fixed top-0 w-full z-50 bg-slate-900 border-b-2 border-slate-700 shadow-md">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-2 h-16">
          <Link
            href="/"
            className="flex-shrink-0 flex items-center gap-2 sm:gap-3 group cursor-pointer hover:opacity-80 transition-opacity whitespace-nowrap"
          >
            <div className="w-8 h-8 shrink-0 rounded bg-teal-700 flex items-center justify-center border border-teal-500 shadow-inner group-hover:bg-teal-600 transition-colors">
              <Disc3 className="text-white" size={18} />
            </div>
            <span className="font-black text-sm sm:text-xl text-slate-100 uppercase mt-0.5 whitespace-nowrap">
              Wound Up{" "}
              <span className="text-teal-400 group-hover:text-teal-300 transition-colors">
                Here
              </span>
            </span>
          </Link>

          <div className="hidden md:block">
            <div className="ml-6 lg:ml-10 flex items-baseline gap-2 lg:gap-5">
              {NAV_LINKS.map((item) => {
                const active =
                  pathname === item.href ||
                  pathname.startsWith(`${item.href}/`);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={`px-2.5 lg:px-3 py-2 rounded text-xs font-bold uppercase tracking-wider whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                      active
                        ? "text-teal-300 border-teal-400"
                        : "text-slate-300 hover:text-white border-transparent"
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {!isAlbumRoute && (
              <Link
                href="/album"
                className="md:hidden inline-flex items-center px-2 py-1.5 rounded text-[11px] font-bold uppercase tracking-wider text-slate-200 bg-slate-800 border border-slate-700 hover:border-teal-500 whitespace-nowrap shrink-0 transition-colors"
              >
                Albums
              </Link>
            )}
            <a
              href="https://dj.woundup.org"
              className={`inline-flex items-center gap-2 px-2.5 sm:px-4 py-1.5 rounded text-[11px] sm:text-xs font-bold uppercase tracking-wider whitespace-nowrap shrink-0 transition-colors shadow-sm ${
                isAlbumRoute
                  ? "bg-slate-800 hover:bg-slate-700 text-teal-300 border border-teal-500/60"
                  : "bg-teal-700 hover:bg-teal-600 text-white border-2 border-teal-500"
              }`}
            >
              Launch DJ
            </a>
          </div>
        </div>
      </div>
    </nav>
  );
}
