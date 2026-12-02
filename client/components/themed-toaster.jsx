'use client';

import { useTheme } from 'next-themes';
import { Toaster } from 'sonner';

/** Toasts follow the colour theme. */
export function ThemedToaster() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      position="bottom-center"
      theme={resolvedTheme === 'light' ? 'light' : 'dark'}
      toastOptions={{
        classNames: {
          toast:
            '!rounded-2xl !border !border-edge !bg-popover !text-foreground !shadow-lg !shadow-black/20',
          description: '!text-muted-foreground',
        },
      }}
    />
  );
}
