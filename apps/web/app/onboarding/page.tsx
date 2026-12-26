"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2 } from "lucide-react";
import {
  CANONICAL_ALLERGENS,
  DIET_VALUES,
  OFFICIAL_CITIES,
  OFFICIAL_CUISINES,
  type Diet,
} from "@twiggy/shared";
import { BrandLogo } from "@/components/BrandLogo";
import { apiFetch } from "@/lib/api";

const DIET_LABELS: Record<Diet, { title: string; desc: string }> = {
  veg: { title: "Vegetarian", desc: "Plant-based & dairy dishes only" },
  jain: { title: "Jain", desc: "Strictly Jain-friendly dishes only" },
  eggetarian: { title: "Eggetarian", desc: "Vegetarian + egg dishes" },
  nonveg: { title: "Non-Vegetarian", desc: "All dishes allowed" },
};

export default function OnboardingPage() {
  const router = useRouter();
  const [city, setCity] = useState<string>("Bengaluru");
  const [address, setAddress] = useState("");
  const [diet, setDiet] = useState<Diet>("veg");
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState<string>("500");
  const [favoriteCuisines, setFavoriteCuisines] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggleAllergen(item: string) {
    setAllergens((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  }

  function toggleCuisine(item: string) {
    setFavoriteCuisines((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      await apiFetch("/api/profile", {
        method: "PUT",
        body: JSON.stringify({
          city,
          address: address.trim() || `${city} City Center`,
          diet,
          allergens,
          budget: budget ? Number(budget) : null,
          favoriteCuisines,
        }),
      });
      router.push("/app");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FFF8F3] py-10 px-5">
      <div className="max-w-2xl mx-auto bg-white rounded-3xl border border-[#EFE5DE] p-7 sm:p-10 shadow-sm space-y-7">
        <div className="space-y-2">
          <BrandLogo size="sm" showTagline={false} />
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] pt-3">
            Personalize your safety profile
          </h1>
          <p className="text-sm text-[#6B7280]">
            Twiggy Genie enforces these rules on the backend for every cart and order.
          </p>
        </div>

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm px-4 py-3">
            {error}
          </div>
        )}

        <form onSubmit={handleSave} className="space-y-6">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#374151]">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-[#E5D7CD] bg-[#FFFCFA] px-3.5 py-2.5 text-sm outline-none focus:border-[#FF5C35]"
              >
                {OFFICIAL_CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[#374151]">Default budget (₹)</label>
              <input
                type="number"
                min={50}
                max={100000}
                value={budget}
                onChange={(e) => setBudget(e.target.value)}
                placeholder="500"
                className="w-full rounded-xl border border-[#E5D7CD] bg-[#FFFCFA] px-3.5 py-2.5 text-sm outline-none focus:border-[#FF5C35]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-[#374151]">Delivery address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Indiranagar, Bengaluru"
              className="w-full rounded-xl border border-[#E5D7CD] bg-[#FFFCFA] px-3.5 py-2.5 text-sm outline-none focus:border-[#FF5C35]"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#374151]">Dietary preference</label>
            <div className="grid sm:grid-cols-2 gap-3">
              {DIET_VALUES.map((d) => {
                const selected = diet === d;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDiet(d)}
                    className={`text-left rounded-2xl border p-3.5 transition-all cursor-pointer ${
                      selected
                        ? "border-[#FF5C35] bg-[#FFEFE8]"
                        : "border-[#EFE5DE] bg-[#FFFCFA] hover:border-[#E5D7CD]"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm text-[#111827]">
                        {DIET_LABELS[d].title}
                      </span>
                      {selected && <Check size={15} className="text-[#FF5C35]" />}
                    </div>
                    <p className="text-xs text-[#6B7280] mt-0.5">{DIET_LABELS[d].desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#374151]">
              Allergens to strictly block
            </label>
            <div className="flex flex-wrap gap-2">
              {CANONICAL_ALLERGENS.map((a) => {
                const selected = allergens.includes(a);
                return (
                  <button
                    key={a}
                    type="button"
                    onClick={() => toggleAllergen(a)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      selected
                        ? "bg-rose-600 text-white border-rose-600"
                        : "bg-white text-[#4B5563] border-[#E5D7CD] hover:border-[#FF5C35]"
                    }`}
                  >
                    {a.replace("_", " ")}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-semibold text-[#374151]">
              Favorite cuisines (optional)
            </label>
            <div className="flex flex-wrap gap-2">
              {OFFICIAL_CUISINES.map((c) => {
                const selected = favoriteCuisines.includes(c);
                return (
                  <button
                    key={c}
                    type="button"
                    onClick={() => toggleCuisine(c)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                      selected
                        ? "bg-[#FF5C35] text-white border-[#FF5C35]"
                        : "bg-white text-[#4B5563] border-[#E5D7CD] hover:border-[#FF5C35]"
                    }`}
                  >
                    {c}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-xl bg-[#FF5C35] hover:bg-[#E94D28] disabled:opacity-60 text-white font-semibold py-3 text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
          >
            {saving && <Loader2 size={15} className="animate-spin" />}
            Save &amp; start chatting with Genie
          </button>
        </form>
      </div>
    </div>
  );
}
