import Link from "next/link";
import { Mail, Code2 } from "lucide-react";

export default function Contact() {
  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 lg:px-8 py-24 mt-16 font-mono flex-1 flex flex-col">
      <div className="mb-12 border-b-2 border-slate-800 pb-8 text-center">
        <h1 className="text-3xl font-black text-slate-100 tracking-tight uppercase mb-2">
          About &amp; Contact
        </h1>
        <p className="text-slate-500 text-sm uppercase tracking-widest font-bold">
          Project &amp; Studio Information
        </p>
      </div>

      <div className="bg-slate-900 border-2 border-slate-700 p-8 rounded shadow-lg space-y-6 text-slate-300">
        <p className="leading-relaxed">
          Wound Up Here is built by{" "}
          <a
            href="https://firstsynth.dev"
            target="_blank"
            rel="noreferrer"
            className="text-teal-400 hover:text-teal-300 underline underline-offset-4 font-bold transition-colors"
          >
            First Synthesis
          </a>{" "}
          (First Synthesis LLC), extending our work on deterministic computation and vector-space routing into real-time audio DSP and music discovery.{" "}
          <Link href="/about" className="text-teal-400 hover:text-teal-300 underline underline-offset-4 transition-colors">
            Read more on the About page
          </Link>
          .
        </p>

        <div className="pt-6 border-t border-slate-800 space-y-4 text-sm">
          <div className="flex items-center gap-3">
            <Mail size={16} className="text-teal-400 shrink-0" />
            <span className="text-slate-400 uppercase tracking-wider text-xs font-bold w-16">
              Email
            </span>
            <a
              href="mailto:firstsynthesis@gmail.com"
              className="text-teal-400 hover:text-teal-300 underline underline-offset-4 transition-colors break-all"
            >
              firstsynthesis@gmail.com
            </a>
          </div>

          <div className="flex items-center gap-3">
            <Code2 size={16} className="text-teal-400 shrink-0" />
            <span className="text-slate-400 uppercase tracking-wider text-xs font-bold w-16">
              GitHub
            </span>
            <a
              href="https://github.com/ryanncode"
              target="_blank"
              rel="noreferrer"
              className="text-teal-400 hover:text-teal-300 underline underline-offset-4 transition-colors"
            >
              @ryanncode
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
