"use client";

import { ChefHat } from "lucide-react";

export function BrandLogo({
  showTagline = true,
  size = "md",
}: {
  showTagline?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const iconBox =
    size === "sm"
      ? "h-8 w-8 rounded-lg"
      : size === "lg"
        ? "h-12 w-12 rounded-2xl"
        : "h-10 w-10 rounded-xl";
  const iconSize = size === "sm" ? 18 : size === "lg" ? 26 : 22;
  const wordSize = size === "sm" ? "text-lg" : size === "lg" ? "text-2xl" : "text-xl";

  return (
    <div className="flex items-center gap-3 select-none">
      <div
        className={`${iconBox} bg-[#FF5C35] text-white flex items-center justify-center shadow-sm shadow-[#FF5C35]/25 shrink-0`}
      >
        <ChefHat size={iconSize} strokeWidth={2.2} />
      </div>
      <div className="leading-tight">
        <div className={`font-display font-bold tracking-tight text-[#111827] whitespace-nowrap ${wordSize}`}>
          twiggy genie
        </div>
        {showTagline && (
          <div className="text-xs text-[#6B7280] font-normal">
            Your cravings. One conversation.
          </div>
        )}
      </div>
    </div>
  );
}
