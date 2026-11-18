"use client";

import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

export function GoBackButton() {
  const router = useRouter();

  return (
    <button
      className="button small secondary"
      type="button"
      onClick={() => {
        if (window.history.length > 1) router.back();
        else router.push("/dashboard");
      }}
    >
      <ArrowLeft size={15} aria-hidden="true" /> Go back
    </button>
  );
}
