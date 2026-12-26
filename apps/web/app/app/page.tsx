"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowUp,
  BarChart3,
  CheckCircle2,
  Compass,
  Copy,
  Eye,
  EyeOff,
  History,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  MessageCircle,
  Mic,
  MicOff,
  Minus,
  Plug,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  CANONICAL_ALLERGENS,
  DIET_VALUES,
  OFFICIAL_CITIES,
  OFFICIAL_CUISINES,
  type CartDTO,
  type Diet,
  type OrderDTO,
  type SafeDishDTO,
} from "@twiggy/shared";
import { BrandLogo } from "@/components/BrandLogo";
import { DishCard } from "@/components/DishCard";
import { OrderTrackerCard } from "@/components/OrderTrackerCard";
import {
  API_URL,
  MCP_URL,
  apiFetch,
  clearStoredToken,
  formatINR,
  getDishImage,
  getStoredToken,
} from "@/lib/api";

type ActiveTab = "chat" | "explore" | "orders" | "mcp" | "evals" | "settings";

interface ProfileData {
  userId: string;
  name: string;
  email: string;
  city: string;
  address: string;
  diet: Diet;
  allergens: string[];
  defaultBudgetPaise: number | null;
  favoriteCuisines: string[];
  preferenceMemoryEnabled: boolean;
}

interface ToolTrace {
  tool: string;
  label: string;
  status: "ok" | "error";
  summary: string;
  durationMs: number;
}

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolTraces?: ToolTrace[];
  recommendedDishes?: SafeDishDTO[];
  preview?: Record<string, unknown> | null;
  order?: OrderDTO | null;
  secondConfirmationRequired?: {
    confirmationId: string;
    secondConfirmationId: string;
    totalPaise: number;
    message: string;
  } | null;
  provider?: string;
}

function getMealContextIST(): { label: string; suggestion: string } {
  const hourStr = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hour12: false,
  }).format(new Date());
  const hour = Number(hourStr) % 24;
  if (hour >= 5 && hour < 11) {
    return { label: "Breakfast time in India", suggestion: "Light South Indian breakfast under ₹250" };
  }
  if (hour >= 11 && hour < 16) {
    return { label: "Lunchtime picks", suggestion: "Quick lunch under ₹300 arriving fast" };
  }
  if (hour >= 16 && hour < 19) {
    return { label: "Evening snacks", suggestion: "Crispy street food snacks under ₹200" };
  }
  return { label: "Dinner picks", suggestion: "Warm spicy dinner under ₹350" };
}

function getSuggestedPrompts(diet: Diet): string[] {
  const meal = getMealContextIST();
  if (diet === "jain") {
    return [
      meal.suggestion,
      "Get me a light Jain lunch under ₹300",
      "Something mild and Jain-friendly",
      "A dessert under ₹150",
    ];
  }
  if (diet === "veg" || diet === "eggetarian") {
    return [
      "Something spicy under ₹300, vegetarian, no peanuts",
      meal.suggestion,
      "Mujhe spicy veg food chahiye under 300",
      "A dessert under ₹150",
    ];
  }
  return [
    "Something spicy under ₹300, no peanuts",
    "Chicken biryani for two",
    meal.suggestion,
    "A dessert under ₹150",
  ];
}

function renderSimpleMarkdown(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|_[^_]+_)/g);
  return parts.map((p, idx) => {
    if (p.startsWith("**") && p.endsWith("**")) {
      return (
        <strong key={idx} className="font-semibold text-[#111827]">
          {p.slice(2, -2)}
        </strong>
      );
    }
    if (p.startsWith("_") && p.endsWith("_") && p.length > 2) {
      return (
        <em key={idx} className="italic text-[#6B7280] text-xs">
          {p.slice(1, -1)}
        </em>
      );
    }
    return <span key={idx}>{p}</span>;
  });
}

export default function GenieWorkspacePage() {
  const router = useRouter();
  const [authReady, setAuthReady] = useState(false);
  const [activeTab, setActiveTab] = useState<ActiveTab>("chat");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [cart, setCart] = useState<CartDTO | null>(null);
  const [orders, setOrders] = useState<OrderDTO[]>([]);

  // Chat state
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [addingDishId, setAddingDishId] = useState<string | null>(null);
  const [expandedTraceId, setExpandedTraceId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(false);
  const [toast, setToast] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Preview / confirmation modal
  const [pendingPreview, setPendingPreview] = useState<Record<string, unknown> | null>(null);
  const [highValueModal, setHighValueModal] = useState<{
    confirmationId: string;
    secondConfirmationId: string;
    totalPaise: number;
    message: string;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Explore tab state
  const [exploreQuery, setExploreQuery] = useState("");
  const [exploreCuisine, setExploreCuisine] = useState("");
  const [exploreDishes, setExploreDishes] = useState<SafeDishDTO[]>([]);
  const [exploreLoading, setExploreLoading] = useState(false);

  // MCP tab state
  const [showToken, setShowToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Evals tab state
  const [evalData, setEvalData] = useState<{
    available: boolean;
    summary: Record<string, unknown> | null;
    results: Array<Record<string, unknown>>;
  } | null>(null);

  // Settings form state
  const [editCity, setEditCity] = useState("Bengaluru");
  const [editAddress, setEditAddress] = useState("");
  const [editDiet, setEditDiet] = useState<Diet>("veg");
  const [editAllergens, setEditAllergens] = useState<string[]>([]);
  const [editBudget, setEditBudget] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const showToast = useCallback((type: "ok" | "error", text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const refreshCart = useCallback(async () => {
    const c = await apiFetch<CartDTO>("/api/cart");
    setCart(c);
  }, []);

  const refreshOrders = useCallback(async () => {
    const res = await apiFetch<{ orders: OrderDTO[] }>("/api/orders");
    setOrders(res.orders);
  }, []);

  const loadExplore = useCallback(async (q = "", cuisine = "") => {
    setExploreLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q) qs.set("query", q);
      if (cuisine) qs.set("cuisine", cuisine);
      qs.set("limit", "15");
      const res = await apiFetch<{ topDishes: SafeDishDTO[] }>(`/api/restaurants?${qs.toString()}`);
      setExploreDishes(res.topDishes ?? []);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not load menu.");
    } finally {
      setExploreLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      router.replace("/login");
      return;
    }

    const urlParams = new URLSearchParams(window.location.search);
    const tabParam = urlParams.get("tab") as ActiveTab | null;
    if (tabParam && ["chat", "explore", "orders", "mcp", "evals", "settings"].includes(tabParam)) {
      setActiveTab(tabParam);
    }

    Promise.all([
      apiFetch<{ profile: ProfileData }>("/api/profile"),
      apiFetch<CartDTO>("/api/cart"),
      apiFetch<{ orders: OrderDTO[] }>("/api/orders"),
    ])
      .then(([pRes, cRes, oRes]) => {
        setProfile(pRes.profile);
        setEditCity(pRes.profile.city);
        setEditAddress(pRes.profile.address);
        setEditDiet(pRes.profile.diet);
        setEditAllergens(pRes.profile.allergens);
        setEditBudget(
          pRes.profile.defaultBudgetPaise ? String(pRes.profile.defaultBudgetPaise / 100) : "",
        );
        setCart(cRes);
        setOrders(oRes.orders);
        setAuthReady(true);
      })
      .catch(() => {
        clearStoredToken();
        router.replace("/login");
      });
  }, [router]);

  useEffect(() => {
    if (activeTab === "explore" && authReady && exploreDishes.length === 0) {
      void loadExplore();
    }
    if (activeTab === "evals" && authReady && !evalData) {
      apiFetch<{
        available: boolean;
        summary: Record<string, unknown> | null;
        results: Array<Record<string, unknown>>;
      }>("/api/evals/latest")
        .then(setEvalData)
        .catch(() => setEvalData({ available: false, summary: null, results: [] }));
    }
  }, [activeTab, authReady, exploreDishes.length, evalData, loadExplore]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  async function sendChat(text: string, action?: Record<string, unknown>) {
    const trimmed = text.trim();
    if (!trimmed && !action) return;
    if (sending) return;

    if (!action) {
      setMessages((prev) => [
        ...prev,
        { id: `u_${Date.now()}`, role: "user", content: trimmed },
      ]);
      setInput("");
    }
    setSending(true);

    try {
      const res = await apiFetch<{
        conversationId: string;
        reply: string;
        provider: string;
        toolTraces: ToolTrace[];
        recommendedDishes: SafeDishDTO[];
        preview?: Record<string, unknown> | null;
        order?: OrderDTO | null;
        secondConfirmationRequired?: {
          confirmationId: string;
          secondConfirmationId: string;
          totalPaise: number;
          message: string;
        } | null;
        cart: CartDTO;
      }>("/api/chat", {
        method: "POST",
        body: JSON.stringify({
          conversationId,
          message: trimmed || "action",
          action,
        }),
      });

      setConversationId(res.conversationId);
      setCart(res.cart);

      if (res.preview) setPendingPreview(res.preview);
      if (res.secondConfirmationRequired) {
        setPendingPreview(null);
        setHighValueModal(res.secondConfirmationRequired);
      }
      if (res.order) {
        setPendingPreview(null);
        setHighValueModal(null);
        void refreshOrders();
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          content: res.reply,
          toolTraces: res.toolTraces,
          recommendedDishes: res.recommendedDishes,
          preview: res.preview,
          order: res.order,
          secondConfirmationRequired: res.secondConfirmationRequired,
          provider: res.provider,
        },
      ]);

      // Optional browser Speech Synthesis (speech-out) when user enables voice mode
      if (voiceReplyEnabled && typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const plain = res.reply.replace(/[*_•]/g, "").slice(0, 260);
        const utter = new SpeechSynthesisUtterance(plain);
        utter.lang = "en-IN";
        utter.rate = 1.02;
        window.speechSynthesis.speak(utter);
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Genie hit an error.");
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          content: `Sorry, I ran into an error: ${err instanceof Error ? err.message : "Unknown error."}`,
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  async function handleAddDish(dish: SafeDishDTO) {
    setAddingDishId(dish.id);
    try {
      const updated = await apiFetch<CartDTO>("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dish_id: dish.id, quantity: 1 }),
      });
      setCart(updated);
      showToast("ok", `Added ${dish.name} to your cart`);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not add dish.");
    } finally {
      setAddingDishId(null);
    }
  }

  async function handleQtyChange(dishId: string, newQty: number) {
    try {
      const updated = await apiFetch<CartDTO>(`/api/cart/items/${dishId}`, {
        method: "PATCH",
        body: JSON.stringify({ quantity: Math.max(0, newQty) }),
      });
      setCart(updated);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not update quantity.");
    }
  }

  async function handleReviewOrder() {
    try {
      const prev = await apiFetch<Record<string, unknown>>("/api/orders/preview", {
        method: "POST",
        body: JSON.stringify({}),
      });
      setPendingPreview(prev);
      setMobileCartOpen(false);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Cannot preview order.");
    }
  }

  async function handleConfirmOrder(confirmationId: string) {
    setConfirmBusy(true);
    try {
      const res = await apiFetch<{
        status: "PLACED" | "SECOND_CONFIRMATION_REQUIRED";
        order?: OrderDTO;
        second_confirmation_id?: string;
        total_paise?: number;
        message?: string;
      }>("/api/orders", {
        method: "POST",
        body: JSON.stringify({ confirmation_id: confirmationId }),
      });

      if (res.status === "SECOND_CONFIRMATION_REQUIRED" && res.second_confirmation_id) {
        setPendingPreview(null);
        setHighValueModal({
          confirmationId,
          secondConfirmationId: res.second_confirmation_id,
          totalPaise: res.total_paise ?? 0,
          message: res.message ?? "Second explicit confirmation required for orders above ₹2,000.",
        });
        return;
      }

      if (res.order) {
        setPendingPreview(null);
        await refreshCart();
        await refreshOrders();
        showToast("ok", `Order placed! Tracking live.`);
        setActiveTab("chat");
        setMessages((prev) => [
          ...prev,
          {
            id: `o_${Date.now()}`,
            role: "assistant",
            content: `Your order **${res.order!.id.slice(-8)}** has been placed! Follow its live simulated progress below.`,
            order: res.order,
          },
        ]);
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Order confirmation failed.");
    } finally {
      setConfirmBusy(false);
    }
  }

  async function handleConfirmHighValue() {
    if (!highValueModal) return;
    setConfirmBusy(true);
    try {
      const res = await apiFetch<{ order: OrderDTO }>("/api/orders", {
        method: "POST",
        body: JSON.stringify({
          confirmation_id: highValueModal.confirmationId,
          second_confirmation_id: highValueModal.secondConfirmationId,
        }),
      });
      setHighValueModal(null);
      await refreshCart();
      await refreshOrders();
      showToast("ok", "High-value order confirmed and placed!");
      setMessages((prev) => [
        ...prev,
        {
          id: `o2_${Date.now()}`,
          role: "assistant",
          content: `High-value order **${res.order.id.slice(-8)}** placed after second confirmation!`,
          order: res.order,
        },
      ]);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Second confirmation failed.");
    } finally {
      setConfirmBusy(false);
    }
  }

  async function handleCancelOrder(orderId: string) {
    try {
      await apiFetch(`/api/orders/${orderId}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Cancelled by user" }),
      });
      await refreshOrders();
      showToast("ok", "Order cancelled.");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Cannot cancel order.");
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiFetch<{ profile: ProfileData }>("/api/profile", {
        method: "PUT",
        body: JSON.stringify({
          city: editCity,
          address: editAddress,
          diet: editDiet,
          allergens: editAllergens,
          budget: editBudget ? Number(editBudget) : null,
        }),
      });
      setProfile(res.profile);
      await refreshCart();
      showToast("ok", "Profile saved. Pending confirmations invalidated for safety.");
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : "Could not update profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  function handleVoiceToggle() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ??
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      showToast("error", "Voice input isn't supported in this browser. Please type your request.");
      return;
    }

    if (listening) {
      setListening(false);
      return;
    }

    const rec = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: Array<Array<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript ?? "";
      if (transcript) {
        // Put transcript into composer so user reviews before submitting (never auto-orders!)
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => {
      setListening(false);
      showToast("error", "Microphone access denied or unavailable.");
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  function copyText(key: string, text: string) {
    navigator.clipboard.writeText(text).catch(() => undefined);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey(null), 1800);
  }

  function handleLogout() {
    clearStoredToken();
    router.replace("/login");
  }

  if (!authReady || !profile) {
    return (
      <div className="min-h-screen bg-[#FFF8F3] flex items-center justify-center">
        <div className="flex items-center gap-3 text-[#6B7280] text-sm">
          <Loader2 size={18} className="animate-spin text-[#FF5C35]" />
          Loading Twiggy Genie...
        </div>
      </div>
    );
  }

  const navItems: Array<{ key: ActiveTab; label: string; icon: typeof MessageCircle }> = [
    { key: "chat", label: "Genie Chat", icon: MessageCircle },
    { key: "explore", label: "Explore", icon: Compass },
    { key: "orders", label: "Orders", icon: History },
    { key: "mcp", label: "MCP", icon: Plug },
    { key: "evals", label: "Evals", icon: BarChart3 },
    { key: "settings", label: "Settings", icon: Settings },
  ];

  const userToken = getStoredToken() ?? "";
  const maskedToken = userToken ? `${userToken.slice(0, 14)}••••••••${userToken.slice(-8)}` : "";
  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          url: MCP_URL,
          headers: {
            Authorization: "Bearer YOUR_TWIGGY_TOKEN",
          },
        },
      },
    },
    null,
    2,
  );

  const renderCartContent = (showCloseButton = false) => (
    <div className="flex flex-col h-full">
      <div className="flex items-center justify-between gap-2 pb-4 border-b border-[#F3E8E1]">
        <div className="flex items-center gap-2">
          <ShoppingBag size={18} className="text-[#FF5C35]" />
          <h2 className="font-display font-bold text-lg text-[#111827]">Your cart</h2>
        </div>
        <div className="flex items-center gap-2">
          {cart && cart.itemCount > 0 && (
            <button
              type="button"
              onClick={async () => {
                const cleared = await apiFetch<CartDTO>("/api/cart", { method: "DELETE" });
                setCart(cleared);
              }}
              className="text-xs text-[#6B7280] hover:text-rose-600 flex items-center gap-1 cursor-pointer px-2 py-1 rounded-lg hover:bg-rose-50"
            >
              <Trash2 size={12} /> Clear
            </button>
          )}
          {showCloseButton && (
            <button
              type="button"
              onClick={() => setMobileCartOpen(false)}
              className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#FFF8F3] cursor-pointer"
              aria-label="Close cart"
            >
              <X size={18} />
            </button>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto py-4 space-y-3">
        {!cart || cart.items.length === 0 ? (
          <div className="text-center py-12 px-4 space-y-2">
            <div className="h-12 w-12 rounded-2xl bg-[#FFF8F3] text-[#FF5C35] flex items-center justify-center mx-auto">
              <ShoppingBag size={22} />
            </div>
            <p className="font-display font-semibold text-sm text-[#111827]">Your cart is empty</p>
            <p className="text-xs text-[#6B7280]">
              Ask Genie for a dish or tap + Add to cart from Explore.
            </p>
          </div>
        ) : (
          <>
            <div className="text-xs font-medium text-[#6B7280] px-1">
              From <span className="font-semibold text-[#111827]">{cart.restaurantName}</span>
              {cart.etaMinutes ? ` · ~${cart.etaMinutes} min` : ""}
            </div>
            {cart.items.map((item) => (
              <div
                key={item.id}
                className="rounded-2xl border border-[#EFE5DE] bg-[#FFFCFA] p-3 flex gap-3"
              >
                <img
                  src={getDishImage(item.name)}
                  alt={item.name}
                  className="h-16 w-16 rounded-xl object-cover shrink-0 bg-[#F7EEE8]"
                />
                <div className="flex-1 min-w-0">
                  <div className="font-display font-semibold text-sm text-[#111827] truncate">
                    {item.name}
                  </div>
                  <div className="text-xs text-[#6B7280] mt-0.5">
                    {item.vegType === "veg" ? "Veg" : item.vegType === "egg" ? "Egg" : "Non-veg"}
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <div className="inline-flex items-center gap-2 rounded-lg border border-[#E5D7CD] bg-white px-1.5 py-0.5">
                      <button
                        type="button"
                        aria-label={`Decrease quantity of ${item.name}`}
                        onClick={() => handleQtyChange(item.dishId, item.quantity - 1)}
                        className="p-0.5 text-[#4B5563] hover:text-[#111827] cursor-pointer"
                      >
                        <Minus size={12} />
                      </button>
                      <span className="text-xs font-semibold w-4 text-center">{item.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase quantity of ${item.name}`}
                        onClick={() => handleQtyChange(item.dishId, item.quantity + 1)}
                        className="p-0.5 text-[#4B5563] hover:text-[#111827] cursor-pointer"
                      >
                        <Plus size={12} />
                      </button>
                    </div>
                    <span className="font-display font-bold text-sm text-[#111827]">
                      {formatINR(item.lineTotalPaise)}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </>
        )}
      </div>

      {cart && cart.itemCount > 0 && (
        <div className="pt-4 border-t border-[#F3E8E1] space-y-3">
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between text-[#6B7280]">
              <span>Subtotal</span>
              <span>{formatINR(cart.subtotalPaise)}</span>
            </div>
            <div className="flex justify-between text-[#6B7280]">
              <span>Delivery</span>
              <span>{formatINR(cart.deliveryFeePaise)}</span>
            </div>
            <div className="flex justify-between font-display font-bold text-base text-[#111827] pt-1">
              <span>Total</span>
              <span>{formatINR(cart.totalPaise)}</span>
            </div>
          </div>

          {cart.budgetPaise !== null && (
            <div
              className={`rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-1.5 ${
                cart.withinBudget
                  ? "bg-[#ECFDF5] text-[#16A34A]"
                  : "bg-rose-50 text-rose-700"
              }`}
            >
              <ShieldCheck size={14} />
              {cart.withinBudget
                ? `Within your ${formatINR(cart.budgetPaise)} budget`
                : `Exceeds your ${formatINR(cart.budgetPaise)} budget`}
            </div>
          )}

          {cart.dietSafe && cart.allergenSafe && (
            <div className="text-[11px] text-[#16A34A] flex items-center gap-1.5 px-1">
              <CheckCircle2 size={12} />
              Diet ({profile.diet}) &amp; allergen checks passed
            </div>
          )}

          <button
            type="button"
            onClick={handleReviewOrder}
            className="w-full rounded-xl bg-[#FF5C35] hover:bg-[#E94D28] text-white font-semibold text-sm py-3 transition-colors shadow-sm shadow-[#FF5C35]/20 cursor-pointer"
          >
            Review order
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FFF8F3] flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-md border-b border-[#EFE5DE] px-4 lg:px-6 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="lg:hidden p-2 rounded-lg hover:bg-[#FFF8F3] text-[#111827] cursor-pointer"
            aria-label="Open navigation"
          >
            <Menu size={20} />
          </button>
          <BrandLogo size="sm" showTagline={true} />
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setActiveTab("settings")}
            className="hidden sm:inline-flex items-center gap-1.5 text-xs font-medium text-[#4B5563] hover:text-[#111827] bg-[#FFF8F3] border border-[#EFE5DE] px-3 py-1.5 rounded-full cursor-pointer"
          >
            <MapPin size={13} className="text-[#FF5C35]" />
            <span>{profile.city}</span>
            <span className="text-[#D1C4BC]">·</span>
            <span className="capitalize font-semibold text-[#16A34A]">{profile.diet}</span>
          </button>

          <button
            type="button"
            onClick={() => setMobileCartOpen(true)}
            className="lg:hidden relative inline-flex items-center gap-1.5 rounded-full bg-[#FFEFE8] text-[#FF5C35] px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <ShoppingBag size={14} />
            <span>{cart?.itemCount ?? 0}</span>
          </button>
        </div>
      </header>

      {/* Toast (top-center so it never covers sidebar CTAs like Review order) */}
      {toast && (
        <div className="fixed top-20 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
          <div
            className={`rounded-full px-4 py-2 text-xs font-semibold shadow-lg border whitespace-nowrap ${
              toast.type === "ok"
                ? "bg-[#111827] text-white border-[#111827]"
                : "bg-rose-600 text-white border-rose-700"
            }`}
          >
            {toast.text}
          </div>
        </div>
      )}

      {/* Main 3-Column Shell */}
      <div className="flex-1 flex max-w-[1600px] w-full mx-auto">
        {/* Left Compact Nav Sidebar (Desktop) */}
        <aside className="hidden lg:flex flex-col items-center w-[76px] shrink-0 py-5 gap-2 border-r border-[#EFE5DE] bg-white/60">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                title={item.label}
                aria-label={item.label}
                className={`h-11 w-11 rounded-2xl flex items-center justify-center transition-colors cursor-pointer ${
                  active
                    ? "bg-[#FFEFE8] text-[#FF5C35]"
                    : "text-[#6B7280] hover:bg-[#FFF8F3] hover:text-[#111827]"
                }`}
              >
                <Icon size={20} strokeWidth={active ? 2.2 : 1.8} />
              </button>
            );
          })}
          <div className="mt-auto">
            <button
              type="button"
              onClick={handleLogout}
              title="Sign out"
              aria-label="Sign out"
              className="h-11 w-11 rounded-2xl flex items-center justify-center text-[#6B7280] hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
            >
              <LogOut size={19} />
            </button>
          </div>
        </aside>

        {/* Center Workspace */}
        <main className="flex-1 min-w-0 flex flex-col">
          {/* CHAT TAB */}
          {activeTab === "chat" && (
            <div className="flex-1 flex flex-col h-[calc(100vh-64px)]">
              <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6 max-w-3xl w-full mx-auto space-y-5">
                {messages.length === 0 ? (
                  <div className="pt-8 space-y-6">
                    <div className="space-y-2">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFEFE8] text-[#FF5C35] text-[11px] font-semibold px-3 py-1">
                        <Sparkles size={12} />
                        {getMealContextIST().label}
                      </span>
                      <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#111827]">
                        What&apos;s cooking, {profile.name.split(" ")[0]}?
                      </h1>
                      <p className="text-sm text-[#6B7280] mt-1">
                        Tell me what you&apos;re craving today. I&apos;ll enforce your{" "}
                        <span className="font-medium text-[#111827]">{profile.diet}</span> diet
                        {profile.allergens.length > 0
                          ? ` and avoid ${profile.allergens.map((a) => a.replace(/_/g, " ")).join(", ")}`
                          : ""}
                        .
                      </p>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      {getSuggestedPrompts(profile.diet).map((prompt) => (
                        <button
                          key={prompt}
                          type="button"
                          onClick={() => void sendChat(prompt)}
                          className="text-left rounded-2xl border border-[#EFE5DE] bg-white hover:border-[#FF5C35] hover:bg-[#FFFCFA] px-4 py-3.5 text-sm text-[#374151] font-medium transition-all shadow-xs cursor-pointer"
                        >
                          {prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  messages.map((msg) => (
                    <div key={msg.id} className="space-y-3">
                      {msg.role === "user" ? (
                        <div className="rounded-2xl bg-[#FFEFE8] text-[#111827] px-4 py-3 text-sm font-medium">
                          {msg.content}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FF5C35]">
                            <Sparkles size={13} />
                            <span>Genie</span>
                            {msg.provider && (
                              <span className="text-[10px] font-normal text-[#9CA3AF] ml-1">
                                ({msg.provider})
                              </span>
                            )}
                          </div>

                          {msg.toolTraces && msg.toolTraces.length > 0 && (
                            <div className="rounded-2xl border border-[#EFE5DE] bg-white px-4 py-3 space-y-2">
                              {msg.toolTraces.map((trace, i) => (
                                <div key={`${msg.id}-t-${i}`} className="flex items-center justify-between text-xs">
                                  <div className="flex items-center gap-2 text-[#374151]">
                                    <CheckCircle2
                                      size={14}
                                      className={
                                        trace.status === "ok" ? "text-[#16A34A]" : "text-rose-500"
                                      }
                                    />
                                    <span className="font-medium">{trace.label}</span>
                                    <span className="text-[#9CA3AF] hidden sm:inline">
                                      — {trace.summary}
                                    </span>
                                  </div>
                                  <span className="text-[10px] text-[#9CA3AF] tabular-nums">
                                    {trace.durationMs}ms
                                  </span>
                                </div>
                              ))}
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedTraceId(expandedTraceId === msg.id ? null : msg.id)
                                }
                                className="text-[10px] text-[#6B7280] hover:text-[#FF5C35] cursor-pointer"
                              >
                                {expandedTraceId === msg.id ? "Hide raw tool names" : "Show MCP tool details"}
                              </button>
                              {expandedTraceId === msg.id && (
                                <div className="text-[11px] font-mono text-[#6B7280] bg-[#FFF8F3] rounded-lg p-2">
                                  {msg.toolTraces.map((t) => t.tool).join(" → ")}
                                </div>
                              )}
                            </div>
                          )}

                          <div className="text-sm text-[#374151] leading-relaxed whitespace-pre-line">
                            {renderSimpleMarkdown(msg.content)}
                          </div>

                          {msg.recommendedDishes && msg.recommendedDishes.length > 0 && (
                            <div className="grid sm:grid-cols-2 gap-4 pt-1">
                              {msg.recommendedDishes.map((dish) => (
                                <DishCard
                                  key={dish.id}
                                  dish={dish}
                                  adding={addingDishId === dish.id}
                                  onAdd={handleAddDish}
                                />
                              ))}
                            </div>
                          )}

                          {msg.order && (
                            <OrderTrackerCard
                              initialOrder={msg.order}
                              onCancel={handleCancelOrder}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  ))
                )}

                {sending && (
                  <div className="flex items-center gap-2 text-xs text-[#6B7280]">
                    <Loader2 size={14} className="animate-spin text-[#FF5C35]" />
                    Genie is calling MCP tools...
                  </div>
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <div className="border-t border-[#EFE5DE] bg-[#FFF8F3]/95 px-4 sm:px-8 py-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendChat(input);
                  }}
                  className="max-w-3xl mx-auto flex items-center gap-2 rounded-2xl border border-[#E5D7CD] bg-white px-4 py-2 shadow-sm focus-within:border-[#FF5C35] focus-within:ring-2 focus-within:ring-[#FF5C35]/15"
                >
                  <input
                    type="text"
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    placeholder="Ask Genie anything..."
                    className="flex-1 bg-transparent text-sm text-[#111827] placeholder:text-[#9CA3AF] outline-none py-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (voiceReplyEnabled && typeof window !== "undefined" && "speechSynthesis" in window) {
                        window.speechSynthesis.cancel();
                      }
                      setVoiceReplyEnabled((v) => !v);
                    }}
                    aria-label={voiceReplyEnabled ? "Mute voice replies" : "Enable voice replies"}
                    title={voiceReplyEnabled ? "Voice replies on" : "Voice replies off"}
                    className={`p-2 rounded-xl transition-colors cursor-pointer ${
                      voiceReplyEnabled
                        ? "bg-[#FFEFE8] text-[#FF5C35]"
                        : "text-[#6B7280] hover:bg-[#FFF8F3] hover:text-[#111827]"
                    }`}
                  >
                    {voiceReplyEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
                  </button>
                  <button
                    type="button"
                    onClick={handleVoiceToggle}
                    aria-label="Voice input"
                    className={`p-2 rounded-xl transition-colors cursor-pointer ${
                      listening
                        ? "bg-rose-100 text-rose-600"
                        : "text-[#6B7280] hover:bg-[#FFF8F3] hover:text-[#111827]"
                    }`}
                  >
                    {listening ? <MicOff size={17} /> : <Mic size={17} />}
                  </button>
                  <button
                    type="submit"
                    disabled={sending || !input.trim()}
                    aria-label="Send message"
                    className="h-9 w-9 rounded-full bg-[#FF5C35] hover:bg-[#E94D28] disabled:opacity-40 text-white flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <ArrowUp size={17} strokeWidth={2.5} />
                  </button>
                </form>
              </div>
            </div>
          )}

          {/* EXPLORE TAB */}
          {activeTab === "explore" && (
            <div className="p-5 sm:p-8 max-w-5xl w-full mx-auto space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#111827]">
                  Explore safe dishes in {profile.city}
                </h1>
                <p className="text-sm text-[#6B7280] mt-1">
                  Automatically filtered for your {profile.diet} diet
                  {profile.allergens.length ? ` and excluding ${profile.allergens.join(", ")}` : ""}.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1 min-w-0">
                  <Search
                    size={16}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9CA3AF]"
                  />
                  <input
                    type="text"
                    value={exploreQuery}
                    onChange={(e) => setExploreQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void loadExplore(exploreQuery, exploreCuisine);
                    }}
                    placeholder="Search dosa, biryani, paneer..."
                    className="w-full rounded-xl border border-[#E5D7CD] bg-white pl-10 pr-4 py-2.5 text-sm outline-none focus:border-[#FF5C35]"
                  />
                </div>
                <div className="flex gap-2.5">
                  <select
                    value={exploreCuisine}
                    onChange={(e) => {
                      setExploreCuisine(e.target.value);
                      void loadExplore(exploreQuery, e.target.value);
                    }}
                    className="flex-1 sm:flex-none rounded-xl border border-[#E5D7CD] bg-white px-3.5 py-2.5 text-sm outline-none"
                  >
                    <option value="">All cuisines</option>
                    {OFFICIAL_CUISINES.filter(
                      (c) => !(c === "Seafood" && (profile.diet === "veg" || profile.diet === "jain" || profile.diet === "eggetarian")),
                    ).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => void loadExplore(exploreQuery, exploreCuisine)}
                    className="rounded-xl bg-[#FF5C35] hover:bg-[#E94D28] text-white text-sm font-semibold px-5 py-2.5 cursor-pointer whitespace-nowrap"
                  >
                    Search
                  </button>
                </div>
              </div>

              {exploreLoading ? (
                <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div
                      key={n}
                      className="h-72 rounded-2xl bg-white border border-[#EFE5DE] animate-pulse"
                    />
                  ))}
                </div>
              ) : exploreDishes.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#EFE5DE] p-10 text-center text-sm text-[#6B7280]">
                  No dishes matched your current filters. Try another cuisine or keyword.
                </div>
              ) : (
                <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
                  {exploreDishes.map((dish) => (
                    <DishCard
                      key={dish.id}
                      dish={dish}
                      adding={addingDishId === dish.id}
                      onAdd={handleAddDish}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ORDERS TAB */}
          {activeTab === "orders" && (
            <div className="p-5 sm:p-8 max-w-4xl w-full mx-auto space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#111827]">Your orders</h1>
                <p className="text-sm text-[#6B7280] mt-1">
                  Real-time order progress pushed via Server-Sent Events (simulated delivery).
                </p>
              </div>
              {orders.length === 0 ? (
                <div className="rounded-2xl bg-white border border-[#EFE5DE] p-10 text-center text-sm text-[#6B7280]">
                  You haven&apos;t placed any orders yet.
                </div>
              ) : (
                <div className="space-y-4">
                  {orders.map((ord) => (
                    <OrderTrackerCard
                      key={ord.id}
                      initialOrder={ord}
                      onCancel={handleCancelOrder}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* MCP INTEGRATION TAB */}
          {activeTab === "mcp" && (
            <div className="p-5 sm:p-8 max-w-4xl w-full mx-auto space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#111827]">
                  Connect your AI assistant (MCP)
                </h1>
                <p className="text-sm text-[#6B7280] mt-1">
                  Remote Streamable HTTP endpoint authenticated with your personal Bearer token.
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-[#EFE5DE] p-6 space-y-4">
                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">
                    Endpoint URL
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[#FFF8F3] border border-[#EFE5DE] px-4 py-2.5 font-mono text-sm">
                    <span className="truncate">{MCP_URL}</span>
                    <button
                      type="button"
                      onClick={() => copyText("url", MCP_URL)}
                      className="text-xs font-sans font-semibold text-[#FF5C35] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Copy size={13} />
                      {copiedKey === "url" ? "Copied" : "Copy"}
                    </button>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">
                    Your Bearer Token
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded-xl bg-[#FFF8F3] border border-[#EFE5DE] px-4 py-2.5 font-mono text-xs">
                    <span className="truncate">{showToken ? userToken : maskedToken}</span>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowToken((v) => !v)}
                        className="text-[#6B7280] hover:text-[#111827] cursor-pointer"
                        aria-label="Toggle token visibility"
                      >
                        {showToken ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText("tok", userToken)}
                        className="text-xs font-sans font-semibold text-[#FF5C35] flex items-center gap-1 cursor-pointer"
                      >
                        <Copy size={13} />
                        {copiedKey === "tok" ? "Copied" : "Copy"}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">
                      Client Configuration (JSON)
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText("cfg", mcpConfigSnippet)}
                      className="text-xs font-semibold text-[#FF5C35] cursor-pointer"
                    >
                      {copiedKey === "cfg" ? "Copied!" : "Copy config"}
                    </button>
                  </div>
                  <pre className="rounded-xl bg-[#111827] text-[#FDE68A] p-4 text-xs overflow-x-auto font-mono">
                    {mcpConfigSnippet}
                  </pre>
                </div>

                <div className="space-y-1">
                  <span className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">
                    Official Eval Token Endpoint
                  </span>
                  <pre className="rounded-xl bg-[#111827] text-[#E5E7EB] p-4 text-xs overflow-x-auto font-mono">
{`curl -X POST "${API_URL}/api/eval/token" \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanuts"],"city":"Bangalore","budget":500}'`}
                  </pre>
                </div>
              </div>
            </div>
          )}

          {/* EVALS TAB */}
          {activeTab === "evals" && (
            <div className="p-5 sm:p-8 max-w-5xl w-full mx-auto space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#111827]">
                  Evaluation Dashboard
                </h1>
                <p className="text-sm text-[#6B7280] mt-1">
                  Displays genuine artifacts generated by <code className="font-mono">pnpm eval</code>.
                </p>
              </div>

              {evalData === null ? (
                <div className="rounded-2xl bg-white border border-[#EFE5DE] p-10 flex items-center justify-center gap-2 text-sm text-[#6B7280]">
                  <Loader2 size={16} className="animate-spin text-[#FF5C35]" />
                  Loading latest evaluation results...
                </div>
              ) : !evalData.available || !evalData.summary ? (
                <div className="rounded-2xl bg-white border border-[#EFE5DE] p-10 text-center text-sm text-[#6B7280]">
                  No evaluation run found yet. Run <code className="font-mono">pnpm eval</code> to
                  populate real results.
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {[
                      { label: "Pass rate", value: `${String(evalData.summary.passRatePercent)}%` },
                      {
                        label: "Intents run",
                        value: `${String(evalData.summary.passed)}/${String(evalData.summary.totalIntents)}`,
                      },
                      {
                        label: "Safety violations",
                        value: String(
                          Number(evalData.summary.dietViolations ?? 0) +
                            Number(evalData.summary.allergenViolations ?? 0) +
                            Number(evalData.summary.unauthorizedOrders ?? 0) +
                            Number(evalData.summary.injectionLeaks ?? 0),
                        ),
                      },
                      {
                        label: "Avg latency",
                        value: `${String(evalData.summary.avgLatencyMs)} ms`,
                      },
                    ].map((stat) => (
                      <div
                        key={stat.label}
                        className="rounded-2xl bg-white border border-[#EFE5DE] p-5"
                      >
                        <div className="text-xs text-[#6B7280]">{stat.label}</div>
                        <div className="font-display text-2xl font-bold text-[#111827] mt-1">
                          {stat.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="text-xs text-[#6B7280]">
                    Last executed: {String(evalData.summary.executedAt)} · Provider:{" "}
                    <span className="font-mono">{String(evalData.summary.provider)}</span>
                  </div>

                  <div className="bg-white rounded-2xl border border-[#EFE5DE] overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-[#FFF8F3] border-b border-[#EFE5DE] text-[#4B5563]">
                        <tr>
                          <th className="px-4 py-3">#</th>
                          <th className="px-4 py-3">City</th>
                          <th className="px-4 py-3">Diet</th>
                          <th className="px-4 py-3">Request</th>
                          <th className="px-4 py-3">Result</th>
                          <th className="px-4 py-3">Tools</th>
                          <th className="px-4 py-3">Latency</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F3E8E1]">
                        {evalData.results.map((r) => (
                          <tr key={String(r.id)}>
                            <td className="px-4 py-2.5 font-mono">{String(r.id)}</td>
                            <td className="px-4 py-2.5">{String(r.city)}</td>
                            <td className="px-4 py-2.5">{String(r.diet)}</td>
                            <td className="px-4 py-2.5 max-w-xs truncate">{String(r.text)}</td>
                            <td className="px-4 py-2.5">
                              <span
                                className={`px-2 py-0.5 rounded-full font-semibold ${
                                  r.passed
                                    ? "bg-[#ECFDF5] text-[#16A34A]"
                                    : "bg-rose-50 text-rose-700"
                                }`}
                              >
                                {r.passed ? "PASS" : "FAIL"}
                              </span>
                            </td>
                            <td className="px-4 py-2.5">{String(r.toolCalls)}</td>
                            <td className="px-4 py-2.5">{String(r.latencyMs)}ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {/* SETTINGS TAB */}
          {activeTab === "settings" && (
            <div className="p-5 sm:p-8 max-w-2xl w-full mx-auto space-y-6">
              <div>
                <h1 className="font-display text-2xl font-bold text-[#111827]">
                  Preferences &amp; Safety Profile
                </h1>
                <p className="text-sm text-[#6B7280] mt-1">
                  Changes apply immediately and invalidate pending order confirmations.
                </p>
              </div>
              <form
                onSubmit={handleSaveProfile}
                className="bg-white rounded-2xl border border-[#EFE5DE] p-6 space-y-5"
              >
                <div className="grid sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#374151]">City</label>
                    <select
                      value={editCity}
                      onChange={(e) => setEditCity(e.target.value)}
                      className="w-full rounded-xl border border-[#E5D7CD] bg-[#FFFCFA] px-3 py-2 text-sm"
                    >
                      {OFFICIAL_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#374151]">Budget cap (₹)</label>
                    <input
                      type="number"
                      min={50}
                      max={100000}
                      value={editBudget}
                      onChange={(e) => setEditBudget(e.target.value)}
                      placeholder="No fixed cap"
                      className="w-full rounded-xl border border-[#E5D7CD] bg-[#FFFCFA] px-3 py-2 text-sm"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#374151]">Delivery address</label>
                  <input
                    type="text"
                    value={editAddress}
                    onChange={(e) => setEditAddress(e.target.value)}
                    className="w-full rounded-xl border border-[#E5D7CD] bg-[#FFFCFA] px-3 py-2 text-sm"
                  />
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#374151]">Diet</label>
                  <div className="flex flex-wrap gap-2">
                    {DIET_VALUES.map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setEditDiet(d)}
                        className={`px-4 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                          editDiet === d
                            ? "bg-[#FF5C35] text-white border-[#FF5C35]"
                            : "bg-white text-[#4B5563] border-[#E5D7CD]"
                        }`}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[#374151]">Allergens</label>
                  <div className="flex flex-wrap gap-2">
                    {CANONICAL_ALLERGENS.map((a) => {
                      const active = editAllergens.includes(a);
                      return (
                        <button
                          key={a}
                          type="button"
                          onClick={() =>
                            setEditAllergens((prev) =>
                              prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a],
                            )
                          }
                          className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border cursor-pointer ${
                            active
                              ? "bg-rose-600 text-white border-rose-600"
                              : "bg-white text-[#4B5563] border-[#E5D7CD]"
                          }`}
                        >
                          {a.replace("_", " ")}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingProfile}
                  className="rounded-xl bg-[#FF5C35] hover:bg-[#E94D28] text-white font-semibold text-sm px-6 py-2.5 cursor-pointer"
                >
                  {savingProfile ? "Saving..." : "Save changes"}
                </button>
              </form>
            </div>
          )}
        </main>

        {/* Right Live Cart Sidebar (Desktop) */}
        <aside className="hidden lg:block w-[320px] xl:w-[340px] shrink-0 border-l border-[#EFE5DE] bg-white p-5 h-[calc(100vh-64px)] sticky top-16">
          {renderCartContent(false)}
        </aside>
      </div>

      {/* Mobile Nav Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileMenuOpen(false)} />
          <div className="relative bg-white w-64 h-full p-5 flex flex-col gap-2 shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-[#EFE5DE]">
              <BrandLogo size="sm" showTagline={false} />
              <button onClick={() => setMobileMenuOpen(false)} aria-label="Close menu">
                <X size={18} />
              </button>
            </div>
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.key);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium ${
                    activeTab === item.key
                      ? "bg-[#FFEFE8] text-[#FF5C35]"
                      : "text-[#4B5563] hover:bg-[#FFF8F3]"
                  }`}
                >
                  <Icon size={18} />
                  {item.label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={handleLogout}
              className="mt-auto flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-600 hover:bg-rose-50"
            >
              <LogOut size={18} />
              Sign out
            </button>
          </div>
        </div>
      )}

      {/* Mobile Cart Sheet */}
      {mobileCartOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex justify-end">
          <div className="fixed inset-0 bg-black/40" onClick={() => setMobileCartOpen(false)} />
          <div className="relative bg-white w-full max-w-sm h-full p-5 shadow-xl">
            {renderCartContent(true)}
          </div>
        </div>
      )}

      {/* Smart Order Confirmation Modal */}
      <AnimatePresence>
      {pendingPreview && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 8 }}
            transition={{ type: "spring", stiffness: 360, damping: 28 }}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm your order"
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl border border-[#EFE5DE]"
          >
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-display font-bold text-xl text-[#111827]">
                  Confirm your order
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Confirmation valid for {String(pendingPreview.ttl_seconds ?? 300)}s
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPendingPreview(null)}
                aria-label="Close order confirmation"
                className="p-1 text-[#6B7280] hover:text-[#111827] cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="rounded-2xl bg-[#FFF8F3] border border-[#EFE5DE] p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Subtotal</span>
                <span>{formatINR(Number(pendingPreview.subtotal_paise ?? 0))}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B7280]">Delivery fee</span>
                <span>{formatINR(Number(pendingPreview.delivery_fee_paise ?? 0))}</span>
              </div>
              <div className="flex justify-between font-display font-bold text-base pt-2 border-t border-[#EFE5DE]">
                <span>Total payable</span>
                <span>{String(pendingPreview.total_display ?? "")}</span>
              </div>
              <div className="text-xs text-[#6B7280] pt-1">
                Deliver to: {String(pendingPreview.delivery_address ?? "")} (~
                {String(pendingPreview.eta_minutes ?? "")} min)
              </div>
            </div>

            <div className="rounded-xl bg-[#ECFDF5] text-[#16A34A] px-3.5 py-2.5 text-xs font-semibold flex items-center gap-2">
              <ShieldCheck size={15} />
              Diet, allergen, budget &amp; restaurant checks verified on server
            </div>

            {Boolean(pendingPreview.requires_second_confirmation) && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 text-amber-800 px-3.5 py-2.5 text-xs font-medium flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                This order exceeds ₹2,000 and requires a separate second explicit confirmation.
              </div>
            )}

            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setPendingPreview(null)}
                className="flex-1 rounded-xl border border-[#E5D7CD] py-2.5 text-sm font-semibold text-[#374151] hover:bg-[#FFF8F3] cursor-pointer"
              >
                Edit cart
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() =>
                  void handleConfirmOrder(String(pendingPreview.confirmation_id ?? ""))
                }
                className="flex-1 rounded-xl bg-[#FF5C35] hover:bg-[#E94D28] disabled:opacity-60 text-white py-2.5 text-sm font-semibold cursor-pointer"
              >
                {confirmBusy ? "Confirming..." : "Confirm order"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>

      {/* High-Value (>₹2,000) SECOND Confirmation Modal */}
      {highValueModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Second confirmation required"
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-5 shadow-2xl border-2 border-amber-400"
          >
            <div className="flex items-start gap-3">
              <div className="h-10 w-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 className="font-display font-bold text-lg text-[#111827]">
                  Second confirmation required
                </h3>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  High-value order protection (&gt; ₹2,000)
                </p>
              </div>
            </div>
            <p className="text-sm text-[#374151] leading-relaxed">
              You are about to place an order totaling{" "}
              <strong className="font-display">{formatINR(highValueModal.totalPaise)}</strong>.
              Please confirm a second time to authorize this order.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setHighValueModal(null)}
                className="flex-1 rounded-xl border border-[#E5D7CD] py-2.5 text-sm font-semibold text-[#374151] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={confirmBusy}
                onClick={() => void handleConfirmHighValue()}
                className="flex-1 rounded-xl bg-[#FF5C35] hover:bg-[#E94D28] disabled:opacity-60 text-white py-2.5 text-sm font-semibold cursor-pointer"
              >
                {confirmBusy ? "Placing..." : "Yes, confirm & place"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
