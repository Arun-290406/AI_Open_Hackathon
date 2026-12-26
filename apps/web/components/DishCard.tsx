"use client";

import { motion } from "framer-motion";
import { Clock, Flame, ShieldCheck, Star } from "lucide-react";
import type { SafeDishDTO } from "@twiggy/shared";
import { formatINR, getDishImage } from "@/lib/api";

export function DishCard({
  dish,
  onAdd,
  adding = false,
}: {
  dish: SafeDishDTO;
  onAdd: (dish: SafeDishDTO) => void;
  adding?: boolean;
}) {
  const imgSrc = getDishImage(dish.name, dish.restaurantCuisine);
  const dietLabel = dish.jainFriendly
    ? "Jain"
    : dish.vegType === "veg"
      ? "Vegetarian"
      : dish.vegType === "egg"
        ? "Eggetarian"
        : "Non-Veg";
  const dietColor =
    dish.vegType === "veg"
      ? "text-[#16A34A] bg-[#ECFDF5]"
      : dish.vegType === "egg"
        ? "text-amber-700 bg-amber-50"
        : "text-rose-700 bg-rose-50";

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      whileHover={{ y: -3 }}
      className="group bg-white rounded-2xl border border-[#EFE5DE] overflow-hidden shadow-[0_2px_10px_rgba(17,24,39,0.04)] hover:shadow-[0_12px_28px_rgba(255,92,53,0.10)] hover:border-[#F5CFC0] transition-all flex flex-col"
    >
      <div className="relative h-44 w-full bg-[#F7EEE8] overflow-hidden">
        <img
          src={imgSrc}
          alt={dish.name}
          className="h-full w-full object-cover group-hover:scale-105 transition-transform duration-500 ease-out"
          loading="lazy"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-black/25 via-transparent to-transparent pointer-events-none" />
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold shadow-xs ${dietColor}`}>
            {dietLabel}
          </span>
          {dish.spiceLevel >= 4 && (
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-black/65 text-white flex items-center gap-1 backdrop-blur-sm">
              <Flame size={11} className="text-[#FF8A65]" />
              Spicy
            </span>
          )}
        </div>
        <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-full bg-white/95 text-[#111827] text-xs font-semibold flex items-center gap-1 shadow-sm">
          <Star size={11} className="fill-amber-400 text-amber-400" />
          {dish.rating.toFixed(1)}
        </div>
      </div>

      <div className="p-4 flex flex-col flex-1 gap-2">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h4 className="font-display font-bold text-[#111827] text-base leading-snug">
              {dish.name}
            </h4>
            <p className="text-xs text-[#6B7280] flex items-center gap-1.5 mt-0.5">
              <span>{dish.restaurantName}</span>
              <span>·</span>
              <span className="inline-flex items-center gap-0.5">
                <Clock size={11} />
                {dish.etaMinutes} min
              </span>
            </p>
          </div>
          <div className="font-display font-bold text-[#111827] text-base shrink-0">
            {formatINR(dish.pricePaise)}
          </div>
        </div>

        {dish.whyRecommended && (
          <div className="text-[11px] text-[#4B5563] bg-[#FFF8F3] border border-[#F3E8E1] rounded-lg px-2.5 py-1.5 flex items-center gap-1.5">
            <ShieldCheck size={12} className="text-[#16A34A] shrink-0" />
            <span className="truncate">{dish.whyRecommended}</span>
          </div>
        )}

        <div className="text-[11px] text-[#6B7280]">
          {dish.allergens.length > 0
            ? `Declared allergens: ${dish.allergens.map((a) => a.replace(/_/g, " ")).join(", ")}`
            : "No listed allergens in dataset"}
        </div>

        <motion.button
          whileTap={{ scale: 0.97 }}
          type="button"
          onClick={() => onAdd(dish)}
          disabled={adding || !dish.restaurantIsOpen}
          className="mt-auto w-full rounded-xl bg-[#FF5C35] hover:bg-[#E94D28] disabled:opacity-50 text-white font-semibold text-sm py-2.5 transition-colors shadow-sm shadow-[#FF5C35]/20 cursor-pointer"
        >
          {adding ? "Adding..." : dish.restaurantIsOpen ? "+ Add to cart" : "Closed"}
        </motion.button>
      </div>
    </motion.div>
  );
}
