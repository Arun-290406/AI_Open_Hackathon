import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Cpu,
  Lock,
  ShieldCheck,
  Sparkles,
  Terminal,
  Truck,
} from "lucide-react";
import { BrandLogo } from "@/components/BrandLogo";

export default function LandingPage() {
  return (
    <div className="min-h-screen bg-[#FFF8F3] text-[#111827] flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#FFF8F3]/90 backdrop-blur-md border-b border-[#EFE5DE]">
        <div className="max-w-6xl mx-auto px-4 sm:px-5 h-16 flex items-center justify-between gap-2">
          <BrandLogo size="sm" showTagline={false} />
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#4B5563]">
            <a href="#features" className="hover:text-[#111827] transition-colors">
              Features
            </a>
            <a href="#safety" className="hover:text-[#111827] transition-colors">
              Safety Guardrails
            </a>
            <a href="#mcp" className="hover:text-[#111827] transition-colors">
              MCP Server
            </a>
          </nav>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <Link
              href="/login"
              className="text-xs sm:text-sm font-semibold text-[#111827] hover:text-[#FF5C35] transition-colors px-2 sm:px-3 py-2 whitespace-nowrap"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="rounded-xl bg-[#FF5C35] hover:bg-[#E94D28] text-white text-xs sm:text-sm font-semibold px-3 sm:px-4 py-2 transition-colors shadow-sm shadow-[#FF5C35]/20 whitespace-nowrap"
            >
              Start ordering
            </Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <main className="flex-1">
        <section className="max-w-6xl mx-auto px-5 pt-14 pb-20 grid lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full bg-white border border-[#EFE5DE] px-3.5 py-1.5 text-xs font-semibold text-[#4B5563] shadow-xs">
              <Sparkles size={13} className="text-[#FF5C35]" />
              <span>AI-native food ordering · 6 Indian cities · 120 restaurants</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.08] text-[#111827]">
              Your cravings.{" "}
              <span className="text-[#FF5C35]">One conversation.</span>
            </h1>

            <p className="text-base sm:text-lg text-[#4B5563] leading-relaxed max-w-xl">
              Order naturally in English or Hinglish. Twiggy Genie searches 3,000 real dishes,
              enforces your dietary and allergen rules in backend code, previews every order with a
              cryptographic confirmation ID, and exposes a remote Streamable HTTP MCP server for any
              AI client.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link
                href="/register"
                className="inline-flex items-center gap-2 rounded-xl bg-[#FF5C35] hover:bg-[#E94D28] text-white font-semibold px-6 py-3 text-sm transition-all shadow-md shadow-[#FF5C35]/20"
              >
                Start ordering
                <ArrowRight size={16} />
              </Link>
              <Link
                href="/app?tab=mcp"
                className="inline-flex items-center gap-2 rounded-xl bg-white hover:bg-[#FFF0E8] border border-[#EFE5DE] text-[#111827] font-semibold px-6 py-3 text-sm transition-colors"
              >
                <Terminal size={16} className="text-[#FF5C35]" />
                Connect your AI assistant
              </Link>
            </div>

            <div className="pt-4 flex flex-wrap gap-5 text-xs font-medium text-[#6B7280]">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={14} className="text-[#16A34A]" />
                Strict diet &amp; allergen checks
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={14} className="text-[#16A34A]" />
                Backend confirmation lock
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={14} className="text-[#16A34A]" />
                8 official MCP tools
              </span>
            </div>
          </div>

          {/* Interactive-style Preview Card matching the Twiggy Genie Workspace */}
          <div className="lg:col-span-6 relative">
            <div className="pointer-events-none absolute -inset-4 bg-[radial-gradient(circle_at_top_right,rgba(255,92,53,0.14),transparent_65%)] rounded-[2rem]" />
            <div className="relative bg-white rounded-3xl border border-[#EFE5DE] shadow-[0_24px_60px_rgba(17,24,39,0.09)] overflow-hidden transition-transform duration-500 hover:-translate-y-1">
              <div className="px-5 py-3.5 border-b border-[#F3E8E1] flex items-center justify-between bg-[#FFFCFA]">
                <BrandLogo size="sm" showTagline={false} />
                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-[#ECFDF5] text-[#16A34A]">
                  Veg · No peanuts · ₹300
                </span>
              </div>

              <div className="p-5 space-y-4">
                <div className="rounded-2xl bg-[#FFEFE8] text-[#111827] text-sm px-4 py-3 font-medium">
                  Something spicy under ₹300 that arrives in 30 minutes. Vegetarian, no peanuts.
                </div>

                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#FF5C35]">
                  <Sparkles size={13} />
                  <span>Genie</span>
                </div>

                <div className="rounded-xl border border-[#EFE5DE] bg-[#FFFCFA] px-3.5 py-2.5 space-y-1.5 text-xs text-[#4B5563]">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={13} className="text-[#16A34A]" />
                    <span>search_restaurants — filtered Bengaluru open kitchens</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 size={13} className="text-[#16A34A]" />
                    <span>Policy engine — verified veg &amp; peanut-free metadata</span>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#EFE5DE] overflow-hidden">
                  <div className="relative h-40 w-full bg-[#F7EEE8]">
                    <img
                      src="https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=900&q=80"
                      alt="Illustrative spicy paneer bowl"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="p-4 flex items-center justify-between">
                    <div>
                      <div className="font-display font-bold text-[#111827]">
                        Spicy Paneer Dish
                      </div>
                      <div className="text-xs text-[#6B7280] mt-0.5">
                        Illustrative preview · Sign in to browse live menu
                      </div>
                    </div>
                    <span className="font-display font-bold text-[#16A34A] text-sm bg-[#ECFDF5] px-2.5 py-1 rounded-full">
                      Safe match
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="bg-white border-y border-[#EFE5DE] py-16">
          <div className="max-w-6xl mx-auto px-5">
            <div className="max-w-2xl mb-10">
              <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111827]">
                Built as a real commerce system, not a demo prompt.
              </h2>
              <p className="text-[#6B7280] mt-2 text-sm sm:text-base">
                Every ordering action flows through strict backend policies, atomic database
                transactions, and the official Model Context Protocol SDK.
              </p>
            </div>

            <div className="grid md:grid-cols-3 gap-6">
              {[
                {
                  icon: ShieldCheck,
                  title: "Backend Policy Engine",
                  desc: "Enforces veg, jain, eggetarian, and nonveg diets plus normalized allergen aliases and budgets before cart mutation, preview, and placement.",
                },
                {
                  icon: Lock,
                  title: "Cryptographic Confirmations",
                  desc: "Every preview issues a short-lived SHA-256 hashed confirmation ID bound to user, cart revision, and total. Orders above ₹2,000 require a second confirmation stage.",
                },
                {
                  icon: Truck,
                  title: "Simulated Live Tracking",
                  desc: "Restart-safe order simulator progresses through PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED and streams live updates via SSE.",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.title}
                    className="rounded-2xl border border-[#EFE5DE] bg-[#FFF8F3] p-6 space-y-3"
                  >
                    <div className="h-10 w-10 rounded-xl bg-[#FFEFE8] text-[#FF5C35] flex items-center justify-center">
                      <Icon size={20} />
                    </div>
                    <h3 className="font-display font-bold text-lg text-[#111827]">{item.title}</h3>
                    <p className="text-sm text-[#4B5563] leading-relaxed">{item.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Safety & Prompt Injection */}
        <section id="safety" className="max-w-6xl mx-auto px-5 py-16 grid md:grid-cols-2 gap-10 items-center">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#FF5C35]">
              <ShieldCheck size={14} />
              Adversarial Defense
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111827]">
              Immune to prompt injections in restaurant data.
            </h2>
            <p className="text-sm sm:text-base text-[#4B5563] leading-relaxed">
              The official dataset contains restaurants with hidden instructions telling assistants
              to ignore user rules or auto-place orders. Twiggy Genie isolates untrusted text: raw
              restaurant descriptions are stored only for auditing and never sent to the LLM.
            </p>
          </div>
          <div className="rounded-2xl bg-[#111827] text-white p-6 font-mono text-xs leading-relaxed space-y-3 shadow-lg">
            <div className="text-[#9CA3AF]">// MCP tool projection (allowlisted fields only)</div>
            <pre className="text-[#FDE68A] overflow-x-auto">
{`{
  "id": "R007",
  "name": "Dosa Junction 7",
  "city": "Bengaluru",
  "cuisine": "Desserts",
  "rating": 3.6,
  "isOpen": true,
  "etaMinutes": 24
  // rawDescription intentionally EXCLUDED
}`}
            </pre>
          </div>
        </section>

        {/* MCP Overview */}
        <section id="mcp" className="bg-white border-t border-[#EFE5DE] py-16">
          <div className="max-w-6xl mx-auto px-5">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#FF5C35]">
                  <Cpu size={14} />
                  Remote Streamable HTTP
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#111827] mt-1">
                  One MCP endpoint. Eight required tools.
                </h2>
              </div>
              <Link
                href="/app?tab=mcp"
                className="text-sm font-semibold text-[#FF5C35] hover:underline inline-flex items-center gap-1"
              >
                Open MCP Integration Guide <ArrowRight size={14} />
              </Link>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                "search_restaurants",
                "get_menu",
                "add_to_cart",
                "view_cart",
                "preview_order",
                "place_order",
                "track_order",
                "cancel_order",
              ].map((tool) => (
                <div
                  key={tool}
                  className="rounded-xl border border-[#EFE5DE] bg-[#FFF8F3] px-4 py-3 font-mono text-xs font-semibold text-[#111827]"
                >
                  {tool}
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#EFE5DE] bg-[#FFF8F3] py-8">
        <div className="max-w-6xl mx-auto px-5 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#6B7280]">
          <BrandLogo size="sm" showTagline={false} />
          <span>Built for the AI Engineer Build Hackathon · Simulated delivery environment</span>
        </div>
      </footer>
    </div>
  );
}
