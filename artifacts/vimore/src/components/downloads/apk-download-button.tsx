'use client';

import { Download } from 'lucide-react';
import { useAdPortal } from '@/context/AdPortalContext';
import { saveFileToDevice } from '@/lib/utils';

interface ApkDownloadButtonProps {
  href: string;
  className?: string;
}

export function ApkDownloadButton({ href, className }: ApkDownloadButtonProps) {
  const { triggerDownloadWithAd, triggerHaptic } = useAdPortal();

  const handleClick = () => {
    triggerHaptic(20);
    triggerDownloadWithAd('apk', async () => {
      await saveFileToDevice(href, 'vimore.apk');
    });
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className={
        className ||
        'inline-flex items-center gap-2 rounded-full bg-white px-5 py-3 text-xs font-black text-[#101014] transition-transform hover:-translate-y-0.5 cursor-pointer'
      }
      aria-label="Download ViMore APK"
    >
      <Download className="h-4 w-4" />
      Download APK
    </button>
  );
}
