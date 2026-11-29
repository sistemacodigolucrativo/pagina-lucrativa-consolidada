import { VdiBrand } from "@/components/VdiBrand";
import { withAppBase } from "@/lib/devPath";
import { PUBLIC_SALES_FAQ } from "@shared/publicSalesFaq";
import { ArrowLeft, ArrowUpRight } from "lucide-react";

type PublicPageKey = "institutional" | "terms" | "privacy" | "commercialRules" | "faq" | "contact";

const pages: Record<PublicPageKey, { eyebrow: string; title: string; intro: string; sections: Array<[string, string]> }> = {
  institutional: {
    eyebrow: "Institucional",
    title: "Quem está por trás do Método Código Lucrativo",
    intro: "O Método Código Lucrativo é uma metodologia proprietária, consolidada e validada, entregue com estrutura digital pronta para organizar apresentação, divulgação, pedidos e acompanhamento em uma operação comercial simples e transparente.",
    sections: [
      ["História do método", "O método nasceu da necessidade de entregar uma base pronta para quem deseja entrar no digital com página, painel e jornada operacional já organizados. Após evoluções, validações, consolidação e aprovação da estrutura, ele passou a ser disponibilizado para novos usuários."],
      ["Origem da ideia", "A ideia central é reunir página pública, Escritório Virtual, campanhas, pedidos, conteúdos e recursos de apoio em uma experiência única."],
      ["Tempo de atuação", "A operação está em evolução contínua, com registros, módulos e fluxos organizados dentro da própria plataforma."],
      ["Propósito", "O propósito é entregar um método pronto acompanhado de estrutura, clareza e recursos operacionais. Resultados dependem da execução do membro, da divulgação realizada e das regras comerciais vigentes."],
      ["Transparência", "A plataforma não promete ganhos automáticos, não processa pagamentos como intermediadora financeira e não substitui o trabalho comercial de quem divulga."],
    ],
  },
  terms: {
    eyebrow: "Termos",
    title: "Termos de Uso",
    intro: "Estes termos reúnem condições gerais de uso do Método Código Lucrativo e dos recursos disponibilizados aos visitantes, compradores e membros.",
    sections: [
      ["Uso da estrutura", "O acesso ao método e à estrutura entregue deve respeitar as regras comerciais vigentes, os dados reais informados e a finalidade de divulgação e acompanhamento."],
      ["Responsabilidade do membro", "O membro é responsável por seus dados públicos, seus meios de recebimento, sua divulgação e sua comunicação com compradores."],
      ["Resultados", "O Método Código Lucrativo não garante ganhos, vendas, pedidos ou aprovação automática. Qualquer resultado depende de execução, mercado e operação real."],
      ["Alterações", "Funcionalidades, conteúdos e regras podem ser ajustados para preservar segurança, clareza operacional e evolução do projeto."],
    ],
  },
  privacy: {
    eyebrow: "Privacidade",
    title: "Política de Privacidade",
    intro: "Esta página resume como os dados são tratados dentro da operação do Método Código Lucrativo.",
    sections: [
      ["Dados coletados", "Podem ser coletados dados de cadastro, contato, pedidos, acompanhamento, perfil público e registros necessários ao funcionamento da plataforma."],
      ["Finalidade", "Os dados são utilizados para identificação, liberação de acesso, personalização da página, atribuição de pedidos, suporte e operação dos módulos contratados."],
      ["Dados públicos", "Somente informações liberadas para exibição pública aparecem na página pública do membro. Dados cadastrais internos permanecem separados."],
      ["Segurança", "Credenciais e informações sensíveis devem ser protegidas. O usuário deve manter seus dados de acesso em sigilo."],
    ],
  },
  commercialRules: {
    eyebrow: "Condições",
    title: "Regras comerciais aplicáveis",
    intro: "As regras comerciais abaixo organizam a compreensão da oferta e do fluxo de ativação.",
    sections: [
      ["Ativação", "A solicitação de ativação gera um pedido e um código de acompanhamento. A liberação depende das condições reais informadas no fluxo."],
      ["Pagamento direto", "Quando aplicável, o pagamento ocorre diretamente entre comprador e responsável pelo recebimento indicado no pedido."],
      ["Comprovação", "O comprovante pode ser solicitado para conferência manual antes da liberação de acesso."],
      ["Sem garantia de ganhos", "A adesão ao método e à estrutura entregue não representa garantia de venda, conversão, lucro ou qualquer resultado financeiro."],
    ],
  },
  faq: {
    eyebrow: "Dúvidas antes da ativação",
    title: "Respostas para decidir com segurança",
    intro: "Reunimos as perguntas mais comuns sobre a estrutura, a ativação, o pagamento, a divulgação e o que depende da sua execução.",
    sections: PUBLIC_SALES_FAQ.map(({ question, answer }) => [question, answer] as [string, string]),
  },
  contact: {
    eyebrow: "Suporte",
    title: "Contato e suporte",
    intro: "Use esta página para localizar os caminhos de contato disponíveis conforme sua situação.",
    sections: [
      ["Já fez um pedido", "Utilize a página de acompanhamento do pedido com seu código para verificar status, pagamento e liberação."],
      ["Já é membro", "Acesse o Escritório Virtual e abra uma solicitação na área de suporte para manter o histórico organizado."],
      ["Ainda está avaliando", "Consulte a página pública, as perguntas frequentes, a página institucional e as regras comerciais antes de solicitar a ativação."],
    ],
  },
};

export function InstitutionalPage() {
  return <PublicInfoPage pageKey="institutional" />;
}

export function TermsPage() {
  return <PublicInfoPage pageKey="terms" />;
}

export function PrivacyPage() {
  return <PublicInfoPage pageKey="privacy" />;
}

export function CommercialRulesPage() {
  return <PublicInfoPage pageKey="commercialRules" />;
}

export function FaqPage() {
  return <PublicInfoPage pageKey="faq" />;
}

export function ContactPage() {
  return <PublicInfoPage pageKey="contact" />;
}

function PublicInfoPage({ pageKey }: { pageKey: PublicPageKey }) {
  const page = pages[pageKey];
  const isFaqPage = pageKey === "faq";

  return <main className="sales-page public-info-page">
    <section className="public-info-hero">
      <div className="shell">
        <a className="preview-back-link" href={withAppBase("/")}><ArrowLeft size={16} /> Voltar para a página pública</a>
        <div className="my-3"><VdiBrand /></div>
        <span className="preview-portfolio-kicker">{page.eyebrow}</span>
        <h1>{page.title}</h1>
        <p>{page.intro}</p>
      </div>
    </section>
    <section className={isFaqPage ? "public-info-content public-info-faq-content" : "public-info-content"}>
      <div className={isFaqPage ? "shell public-info-faq-list" : "shell public-info-grid"}>
        {page.sections.map(([title, description]) => isFaqPage ? (
          <details className="public-info-faq-item" key={title}>
            <summary><span>{title}</span></summary>
            <p>{description}</p>
          </details>
        ) : (
          <article key={title}><h2>{title}</h2><p>{description}</p></article>
        ))}
      </div>
      {isFaqPage ? <div className="shell public-info-cta"><a className="btn btn-primary" href={withAppBase("/#f")}>Quero ativar minha estrutura <ArrowUpRight size={16} /></a><a className="btn btn-ghost" href={withAppBase("/")}>Voltar para a página pública</a></div> : null}
    </section>
  </main>;
}
