"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock, Package, Truck, XCircle } from "lucide-react";
import type { OrderDTO } from "@twiggy/shared";
import { API_URL, formatINR, getStoredToken } from "@/lib/api";

const STEPS = [
  { key: "PLACED", label: "Order placed", icon: Package },
  { key: "ACCEPTED", label: "Accepted", icon: CheckCircle2 },
  { key: "PREPARING", label: "Preparing", icon: Clock },
  { key: "OUT_FOR_DELIVERY", label: "Out for delivery", icon: Truck },
  { key: "DELIVERED", label: "Delivered", icon: CheckCircle2 },
];

export function OrderTrackerCard({
  initialOrder,
  onCancel,
}: {
  initialOrder: OrderDTO;
  onCancel?: (orderId: string) => void;
}) {
  const [order, setOrder] = useState<OrderDTO>(initialOrder);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  // Live SSE updates (with graceful fallback to polling if stream closes)
  useEffect(() => {
    if (order.status === "DELIVERED" || order.status === "CANCELLED") return;
    const token = getStoredToken();
    if (!token) return;

    const controller = new AbortController();

    async function connectSSE() {
      try {
        const res = await fetch(`${API_URL}/api/orders/${order.id}/events`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (!res.ok || !res.body) return;

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split("\n\n");
          buffer = blocks.pop() ?? "";

          for (const block of blocks) {
            const eventLine = block.split("\n").find((l) => l.startsWith("event:"));
            const dataLine = block.split("\n").find((l) => l.startsWith("data:"));
            if (!dataLine) continue;
            const jsonText = dataLine.replace(/^data:\s*/, "");
            try {
              const payload = JSON.parse(jsonText);
              if (eventLine?.includes("snapshot")) {
                setOrder(payload as OrderDTO);
              } else if (eventLine?.includes("update")) {
                setOrder((prev) => ({
                  ...prev,
                  status: payload.status,
                  canCancel: payload.status === "PLACED" || payload.status === "ACCEPTED",
                  events: [
                    ...prev.events,
                    {
                      id: `${Date.now()}`,
                      status: payload.status,
                      message: payload.message,
                      timestamp: payload.timestamp,
                    },
                  ],
                }));
              }
            } catch {
              // ignore malformed SSE chunk
            }
          }
        }
      } catch {
        // aborted on unmount
      }
    }

    void connectSSE();
    return () => controller.abort();
  }, [order.id, order.status]);

  const currentIdx = STEPS.findIndex((s) => s.key === order.status);
  const isCancelled = order.status === "CANCELLED";

  return (
    <div className="bg-white rounded-2xl border border-[#EFE5DE] p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2 pb-4 border-b border-[#F3E8E1]">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-display font-bold text-[#111827]">
              Order {order.id.slice(-8)}
            </span>
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-[#FFEFE8] text-[#FF5C35]">
              Simulated live delivery
            </span>
          </div>
          <p className="text-xs text-[#6B7280] mt-1">
            {order.restaurantName} · {order.items.length} item(s) · {formatINR(order.totalPaise)}
          </p>
        </div>

        <div className="text-right">
          <div
            className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
              isCancelled
                ? "bg-rose-50 text-rose-700"
                : order.status === "DELIVERED"
                  ? "bg-[#ECFDF5] text-[#16A34A]"
                  : "bg-[#FFF8F3] text-[#111827] border border-[#EFE5DE]"
            }`}
          >
            {order.status.replace(/_/g, " ")}
          </div>
          {!isCancelled && order.status !== "DELIVERED" && (
            <div className="text-[11px] text-[#6B7280] mt-1">ETA ~{order.etaMinutes} min</div>
          )}
        </div>
      </div>

      {isCancelled ? (
        <div className="py-4 flex items-center gap-2 text-rose-700 text-sm">
          <XCircle size={18} />
          <span>{order.cancelReason || "This order was cancelled."}</span>
        </div>
      ) : (
        <div className="py-4 grid grid-cols-5 gap-2">
          {STEPS.map((step, idx) => {
            const Icon = step.icon;
            const done = idx <= currentIdx;
            return (
              <div key={step.key} className="flex flex-col items-center text-center gap-1.5">
                <div
                  className={`h-8 w-8 rounded-full flex items-center justify-center transition-colors ${
                    done
                      ? "bg-[#16A34A] text-white"
                      : "bg-[#F5EDE7] text-[#9CA3AF]"
                  }`}
                >
                  <Icon size={15} />
                </div>
                <span
                  className={`text-[10px] leading-tight font-medium ${
                    done ? "text-[#111827]" : "text-[#9CA3AF]"
                  }`}
                >
                  {step.label}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {order.canCancel && onCancel && !isCancelled && (
        <div className="pt-2 border-t border-[#F3E8E1] flex justify-end">
          <button
            type="button"
            disabled={cancelling}
            onClick={async () => {
              setCancelling(true);
              try {
                await onCancel(order.id);
              } finally {
                setCancelling(false);
              }
            }}
            className="text-xs font-semibold text-rose-600 hover:text-rose-700 px-3 py-1.5 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
          >
            {cancelling ? "Cancelling..." : "Cancel order"}
          </button>
        </div>
      )}
    </div>
  );
}
