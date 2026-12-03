import { ArrowRight, BadgeCheck, CheckCircle2, ChevronLeft, Clipboard, Loader2 } from "lucide-react";
import { useEffect } from "react";
import { useLocation } from "wouter";
import { withAppBase } from "@/lib/devPath";
import { VdiBrandText } from "@/components/VdiBrand";
import { copyTextToClipboard } from "@/lib/clipboard";
import { readPaymentAccessToken } from "@/lib/applicationPaymentAccess";
import ApplicationPayment from "./ApplicationPayment";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

function formatCurrency(cents: number) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(cents / 100);
}

export default function ApplicationConfirmation() {
  const [location] = useLocation();
  const params = new URLSearchParams(location.split("?")[1] ?? "");
  const code = params.get("codigo");
  const receiptSent = params.get("comprovante") === "1";
  const paymentAccessToken = readPaymentAccessToken(code ?? "");
  const payment = trpc.applications.paymentPage.useMutation();

  useEffect(() => {
    if (code && receiptSent && paymentAccessToken) payment.mutate({ trackingCode: code, paymentAccessToken });
  }, [code, receiptSent, paymentAccessToken]);

  async function copyCode() {
    if (!code) return;
    const copied = await copyTextToClipboard(code);
    if (copied) toast.success("Código de acompanhamento copiado.");
    else toast.error("Não foi possível copiar o código.");
  }

  if (code && receiptSent) {
    const sponsorName = payment.data?.sponsor?.name || "responsável pelo Método VDI";
    return <VdiBrandText><main className="access-page"><div className="access-card">
      <a href={withAppBase("/")} className="access-back"><ChevronLeft size={15} /> Voltar para o Método VDI</a>
      <div className="access-seal"><CheckCircle2 size={25} /></div>
      <span className="office-eyebrow">Comprovante recebido</span>
      <h1>Seu comprovante foi enviado.</h1>
      <p>Recebemos seu comprovante. Ele será conferido pelo responsável para dar continuidade à análise e liberação da ativação.</p>
      {payment.isPending ? <p className="access-loading"><Loader2 className="inline size-4 animate-spin" /> Carregando dados do pedido...</p> : <section className="mt-5 rounded-2xl border border-emerald-300/25 bg-emerald-300/10 p-4 text-left">
        <span className="text-xs uppercase tracking-[0.16em] text-emerald-200">Código de acompanhamento</span>
        <strong className="mt-2 block break-all text-xl text-white">{code}</strong>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div className="rounded-xl border border-white/10 bg-black/25 p-3"><dt className="text-zinc-500">Valor</dt><dd className="mt-1 font-semibold text-white">{formatCurrency(payment.data?.offerAmountCents ?? 5000)}</dd></div>
          <div className="rounded-xl border border-white/10 bg-black/25 p-3"><dt className="text-zinc-500">Pago para</dt><dd className="mt-1 font-semibold text-white">{sponsorName}</dd></div>
        </dl>
        <div className="mt-4 flex flex-col gap-3 sm:flex-row">
          <button type="button" onClick={copyCode} className="btn btn-ghost"><Clipboard size={16} /> Copiar código</button>
          <a className="btn btn-primary" href={withAppBase(`/pedido/acompanhar?codigo=${encodeURIComponent(code)}`)}>Acompanhar meu pedido <ArrowRight size={16} /></a>
        </div>
      </section>}
    </div></main></VdiBrandText>;
  }

  if (code) return <ApplicationPayment />;
  return <VdiBrandText><main className="access-page"><div className="access-card"><a href={withAppBase("/")} className="access-back"><ChevronLeft size={15} /> Voltar para o Método VDI</a><div className="access-seal"><BadgeCheck size={25} /></div><span className="office-eyebrow">Solicitação registrada</span><h1>Seu pedido de ativação foi registrado.</h1><p>O próximo passo é realizar o pagamento indicado, enviar o comprovante quando solicitado e acompanhar a análise até a liberação do acesso.</p>{code && <p className="access-note">Código para acompanhamento: <strong>{code}</strong></p>}<div className="access-steps"><div><b>01</b><span>Solicitação registrada para acompanhamento.</span></div><div><b>02</b><span>Pagamento e envio do comprovante pelo fluxo indicado.</span></div><div><b>03</b><span>Análise e liberação das instruções de acesso e personalização.</span></div></div><div className="access-actions"><a className="btn btn-primary" href={withAppBase(`/pedido/acompanhar?codigo=${encodeURIComponent(code ?? "")}`)}>Acompanhar solicitação <ArrowRight size={16} /></a></div></div></main></VdiBrandText>;
}
