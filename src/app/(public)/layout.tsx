import type { ReactNode } from "react";
import { PublicFooter, PublicHeader } from "@/components/public-chrome";

export default function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PublicHeader />
      <main id="main" tabIndex={-1} className="serif-headings flex flex-1 flex-col outline-none">{children}</main>
      <PublicFooter />
    </>
  );
}
