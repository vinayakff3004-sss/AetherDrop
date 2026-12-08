import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { ValidationNotice } from '../types/aether';

interface NoticeBannerProps {
  notices: ValidationNotice[];
  onDismiss: (id: string) => void;
}

export function NoticeBanner({ notices, onDismiss }: NoticeBannerProps) {
  if (notices.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5 pl-8 sm:right-6 sm:bottom-6 sm:pl-0">
      <AnimatePresence initial={false}>
        {notices.map((notice) => {
          const Icon =
            notice.type === 'error'
              ? AlertCircle
              : notice.type === 'success'
                ? CheckCircle2
                : Info;

          const accentColor =
            notice.type === 'error'
              ? 'text-rose-400'
              : notice.type === 'warning'
                ? 'text-amber-300'
                : notice.type === 'success'
                  ? 'text-emerald-400'
                  : 'text-slate-300';

          return (
            <motion.div
              key={notice.id}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="liquid-glass pointer-events-auto flex items-start gap-3 rounded-2xl p-3.5"
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${accentColor}`} />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-slate-100">{notice.title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-[#94A3B8]">{notice.message}</p>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(notice.id)}
                className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-slate-200"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
