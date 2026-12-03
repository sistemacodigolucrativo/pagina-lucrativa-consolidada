import { trpc } from "@/lib/trpc";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { httpBatchLink } from "@trpc/client";
import { createRoot } from "react-dom/client";
import superjson from "superjson";
import App from "./App";
import PublicMobileCompactHeaderRuntime from "./components/PublicMobileCompactHeaderRuntime";
import PublicSalesCopyRuntime, { PublicSalesCopyProvider } from "./components/PublicSalesCopyRuntime";
import { withAppBase } from "./lib/devPath";
import "./index.css";
import "./dashboard-premium.css";
import "./c1-obsidian-emerald.css";
import "./home-spacing-fixes.css";
import "./public-mobile-compact-header.css";
import "./admin-academy-mobile.css";

// Um observador compartilhado pausa o brilho fora da área visível.
const brandSelector = ".vdi-brand-phrase, .vdi-horizontal-lockup";
const brandObserver = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
  for (const entry of entries) entry.target.classList.toggle("is-visible", entry.isIntersecting && !document.hidden);
}) : null;
function observeBrands(root: ParentNode = document) {
  root.querySelectorAll(brandSelector).forEach(element => {
    if (brandObserver) brandObserver.observe(element);
    else element.classList.toggle("is-visible", !document.hidden);
  });
}
observeBrands();
new MutationObserver(records => {
  for (const record of records) for (const node of record.addedNodes) {
    if (!(node instanceof Element)) continue;
    if (node.matches(brandSelector)) brandObserver ? brandObserver.observe(node) : node.classList.toggle("is-visible", !document.hidden);
    observeBrands(node);
  }
}).observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener("visibilitychange", () => {
  document.querySelectorAll(brandSelector).forEach(element => {
    if (document.hidden) element.classList.remove("is-visible");
    else if (brandObserver) { brandObserver.unobserve(element); brandObserver.observe(element); }
    else element.classList.add("is-visible");
  });
});

const queryClient = new QueryClient();

const trpcClient = trpc.createClient({
  links: [
    httpBatchLink({
      url: withAppBase("/api/trpc"),
      transformer: superjson,
      fetch(input, init) {
        return globalThis.fetch(input, {
          ...(init ?? {}),
          credentials: "include",
        });
      },
    }),
  ],
});

createRoot(document.getElementById("root")!).render(
  <trpc.Provider client={trpcClient} queryClient={queryClient}>
    <QueryClientProvider client={queryClient}>
        <PublicSalesCopyProvider>
          <App />
          <PublicSalesCopyRuntime />
          <PublicMobileCompactHeaderRuntime />
        </PublicSalesCopyProvider>
    </QueryClientProvider>
  </trpc.Provider>
);
