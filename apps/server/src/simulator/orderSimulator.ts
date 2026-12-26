import { EventEmitter } from "node:events";
import { ORDER_LIFECYCLE, OrderStatus } from "@twiggy/shared";
import { prisma } from "../db.js";
import { env } from "../config/env.js";

const STATUS_MESSAGES: Record<string, string> = {
  PLACED: "Order placed and sent to the restaurant (simulated).",
  ACCEPTED: "Restaurant accepted your order (simulated).",
  PREPARING: "Chef is freshly preparing your meal (simulated).",
  OUT_FOR_DELIVERY: "Delivery partner picked up your order and is on the way (simulated).",
  DELIVERED: "Order delivered! Enjoy your meal (simulated).",
  CANCELLED: "Order was cancelled.",
};

export interface OrderUpdateEvent {
  orderId: string;
  userId: string;
  status: string;
  message: string;
  timestamp: string;
}

class OrderSimulator extends EventEmitter {
  private timer: NodeJS.Timeout | null = null;
  private isTicking = false;

  start(): void {
    if (this.timer) return;
    // Catch up immediately on restart so the simulator is restart-safe
    void this.tick();
    this.timer = setInterval(() => {
      void this.tick();
    }, Math.max(1000, env.SIMULATOR_TICK_MS));
    if (typeof this.timer.unref === "function") {
      this.timer.unref();
    }
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  emitOrderUpdate(event: OrderUpdateEvent): void {
    this.emit(`order:${event.orderId}`, event);
    this.emit(`user:${event.userId}`, event);
  }

  async tick(): Promise<void> {
    if (this.isTicking) return;
    this.isTicking = true;
    try {
      const now = new Date();
      const dueOrders = await prisma.order.findMany({
        where: {
          status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] },
          nextAdvanceAt: { lte: now },
        },
        take: 50,
      });

      for (const order of dueOrders) {
        const currentIndex = ORDER_LIFECYCLE.indexOf(order.status as OrderStatus);
        if (currentIndex === -1 || currentIndex >= ORDER_LIFECYCLE.length - 1) {
          continue;
        }
        const nextStatus = ORDER_LIFECYCLE[currentIndex + 1];
        const isTerminal = nextStatus === "DELIVERED";
        const nextAdvanceAt = isTerminal
          ? null
          : new Date(Date.now() + Math.max(2000, env.SIMULATOR_STEP_MS));
        const message = STATUS_MESSAGES[nextStatus] ?? `Order status updated to ${nextStatus}.`;

        const updated = await prisma.$transaction(async (tx) => {
          // Optimistic check to avoid duplicate transitions if concurrently cancelled or ticked
          const res = await tx.order.updateMany({
            where: { id: order.id, status: order.status },
            data: { status: nextStatus, nextAdvanceAt },
          });
          if (res.count === 0) return null;

          const evt = await tx.orderStatusEvent.create({
            data: {
              orderId: order.id,
              status: nextStatus,
              message,
            },
          });
          return evt;
        }, { maxWait: 5000, timeout: 15000 });

        if (updated) {
          this.emitOrderUpdate({
            orderId: order.id,
            userId: order.userId,
            status: nextStatus,
            message,
            timestamp: updated.createdAt.toISOString(),
          });
        }
      }
    } catch (err) {
      console.error("[simulator] tick error:", err);
    } finally {
      this.isTicking = false;
    }
  }
}

export const orderSimulator = new OrderSimulator();
