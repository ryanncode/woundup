import Link from "next/link";
import { Disc3, Mail, Link2, Disc } from "lucide-react";

export function Footer() {
  return (
    <footer className="bg-slate-950 border-t-2 border-slate-800 pt-16 pb-8 font-mono text-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-12 mb-12">
          <div className="col-span-1 md:col-span-2">
            <div className="flex items-center gap-2 mb-4">
              <div className="w-8 h-8 rounded bg-teal-600 flex items-center justify-center border border-teal-500 shadow-inner">
                <Disc3 className="text-white" size={18} />
              </div>
              <span className="font-black text-xl tracking-widest text-slate-100 uppercase mt-0.5">
                Wound<span className="text-teal-500">Up</span>
              </span>
            </div>
            <p className="text-slate-400 text-sm leading-relaxed mb-6 font-mono">
              The autonomous broadcasting engine for recorded DJ sets. Continuous, intelligent routing for any mood.
            </p>
          </div>
          
          <div>
            <h3 className="text-slate-100 font-bold mb-4 uppercase tracking-widest text-xs">Product</h3>
            <ul className="space-y-3">
              <li><Link href="/features" className="text-slate-400 hover:text-slate-200 transition-colors">Wound Up Platform</Link></li>
              <li><Link href="/album" className="text-slate-400 hover:text-teal-400 transition-colors">Album Rotation PWA</Link></li>
              <li><Link href="/vici" className="text-slate-400 hover:text-slate-200 transition-colors">Vici Engine Info</Link></li>
              <li><a href="https://dj.woundup.org" className="text-slate-400 hover:text-teal-400 transition-colors">Launch Vici App</a></li>
            </ul>
          </div>
          
          <div>
            <h3 className="text-slate-100 font-bold mb-4 uppercase tracking-widest text-xs">Legal</h3>
            <ul className="space-y-3">
              <li><Link href="/privacy" className="text-slate-400 hover:text-slate-200 transition-colors">Privacy Policy</Link></li>
              <li><Link href="/terms" className="text-slate-400 hover:text-slate-200 transition-colors">Terms of Service</Link></li>
              <li><Link href="/about#contact" className="text-slate-400 hover:text-slate-200 transition-colors">About &amp; Contact</Link></li>
            </ul>
          </div>
        </div>
        
        <div className="pt-8 border-t-2 border-slate-800 flex flex-col md:flex-row justify-between items-center text-slate-400 text-xs">
          <p className="mb-4 md:mb-0 uppercase tracking-wider font-bold">
            &copy; {new Date().getFullYear()} Wound Up Here. All rights reserved.
          </p>
          <div className="flex gap-4">
            <Link
              href="/about#contact"
              aria-label="Contact Wound Up Here"
              className="text-slate-400 hover:text-slate-200 transition-colors"
            >
              <Mail size={18} />
            </Link>
            <Link
              href="/features"
              aria-label="Wound Up Platform Features"
              className="text-slate-400 hover:text-slate-200 transition-colors"
            >
              <Link2 size={18} />
            </Link>
            <Link
              href="/album"
              aria-label="Album Rotation PWA"
              className="text-slate-400 hover:text-slate-200 transition-colors"
            >
              <Disc size={18} />
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
