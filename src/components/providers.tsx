"use client";

import { LazyMotion, MotionConfig, domAnimation } from "motion/react";
import { ToastProvider } from "@/components/ui/toast";

/** Fournisseurs globaux : animations (respect de prefers-reduced-motion) et notifications. */
export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>
        <ToastProvider>{children}</ToastProvider>
      </LazyMotion>
    </MotionConfig>
  );
}
