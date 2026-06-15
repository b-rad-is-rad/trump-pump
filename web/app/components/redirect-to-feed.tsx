"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

export function RedirectToFeed() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/feed");
  }, [router]);
  return null;
}
