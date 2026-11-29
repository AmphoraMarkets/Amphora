"use client";
import { motion } from "framer-motion";

/** Soft rise between app pages. No opacity fade: server HTML stays visible before hydration (better LCP). */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ y: 10 }} animate={{ y: 0 }} transition={{ duration: 0.3, ease: [0.2, 0.7, 0.2, 1] }}>
      {children}
    </motion.div>
  );
}
