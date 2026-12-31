import { AudioWaveform, Disc3 } from "lucide-react";
import Link from "next/link";

export function Hero() {
  return (
    <div className="relative min-h-[calc(100vh-64px)] flex items-center justify-center pt-16">
      <div className="relative z-10 max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center bg-slate-900 border-2 border-slate-700 p-8 md:p-12 rounded shadow-2xl">
        <h1 className="text-4xl md:text-6xl font-black text-white tracking-tight mb-6 uppercase leading-tight">
          The next mix,<br />
          <span className="text-teal-500">Seamlessly queued.</span>
        </h1>
        
        <p className="text-sm md:text-base text-slate-300 mb-10 max-w-2xl mx-auto leading-relaxed">
          Wound Up uses semantic AI and vector search to route recorded DJ sets with Vici, and includes a local-first{" "}
          <span className="text-teal-300 font-semibold">Album Rotation</span>{" "}
          player for organizing full-album playlists, energy arcs, and uninterrupted listening sessions.
        </p>
        
        <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-4">
          <Link href="/features" className="px-8 py-4 bg-teal-600 hover:bg-teal-500 text-white font-bold uppercase tracking-wider text-xs rounded transition-all shadow-[0_0_15px_rgba(20,184,166,0.5)] border border-teal-400">
            Explore Features
          </Link>
          <Link
            href="/album"
            className="inline-flex items-center justify-center gap-3 px-8 py-4 text-xs font-bold uppercase tracking-wider text-slate-200 transition-colors bg-slate-800 border-2 border-teal-600/70 rounded hover:bg-slate-700 hover:border-teal-400 hover:text-white shadow-sm"
          >
            <Disc3 size={16} />
            Launch Album Rotation
          </Link>
          <a 
            href="https://dj.woundup.org" 
            className="inline-flex items-center justify-center gap-3 px-8 py-4 text-xs font-bold uppercase tracking-wider text-slate-300 transition-colors bg-slate-800 border-2 border-slate-700 rounded hover:bg-slate-700 hover:text-white shadow-sm"
          >
            <AudioWaveform size={16} />
            Launch Vici DJ Tool
          </a>
        </div>
      </div>
    </div>
  );
}
