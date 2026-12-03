import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const homeSource = readFileSync(resolve(process.cwd(), "client/src/pages/Home.tsx"), "utf8");
const cssSource = readFileSync(resolve(process.cwd(), "client/src/index.css"), "utf8");
const previewCssSource = readFileSync(resolve(process.cwd(), "client/src/pages/PreviewPublicSales.css"), "utf8");
const publicMobileCssSource = readFileSync(resolve(process.cwd(), "client/src/public-mobile-compact-header.css"), "utf8");
const appSource = readFileSync(resolve(process.cwd(), "client/src/App.tsx"), "utf8");
const socialProofSource = readFileSync(resolve(process.cwd(), "client/src/components/PublicSocialProofToast.tsx"), "utf8");
const violetaSource = readFileSync(resolve(process.cwd(), "client/src/components/VioletaNeonActivationCard.tsx"), "utf8");
const conversionCtaSource = readFileSync(resolve(process.cwd(), "client/src/components/PublicConversionCta.tsx"), "utf8");
const previewSource = readFileSync(resolve(process.cwd(), "client/src/pages/Preview.tsx"), "utf8");
const operationsSource = readFileSync(resolve(process.cwd(), "client/src/pages/MemberOperations.tsx"), "utf8");
const internalLinkSources = [
  "client/src/pages/ApplicationConfirmation.tsx",
  "client/src/pages/Home.tsx",
  "client/src/pages/MemberAccount.tsx",
  "client/src/pages/MemberAffiliateOrders.tsx",
  "client/src/pages/MemberOffice.tsx",
  "client/src/pages/MemberTraffic.tsx",
  "client/src/pages/PersonalizeAccess.tsx",
].map(file => readFileSync(resolve(process.cwd(), file), "utf8"));

describe("public responsive header and hero layout", () => {

  it("troca Entrar por acesso ao escritório quando existe sessão", () => {
    expect(homeSource).toContain("trpc.auth.me.useQuery()");
    expect(homeSource).toContain("Ir para o escritório virtual");
    expect(homeSource).toContain('withAppBase(isLoggedIn ? officeHref : "/acesso")');
    expect(homeSource).toContain('session.data?.role === "admin" ? "/admin" : "/membros"');
  });

  it("renders one header before the hero profile presentation", () => {
    expect((homeSource.match(/className=\"site-header\"/g) ?? []).length).toBe(1);
    expect(homeSource.indexOf('className="site-header"')).toBeLessThan(homeSource.indexOf('className="affiliate-banner"'));
    expect(homeSource.indexOf('className="affiliate-banner"')).toBeLessThan(homeSource.indexOf('className="sales-hero"'));
    expect(homeSource.indexOf("affiliate-profile-hero")).toBeGreaterThan(homeSource.indexOf('className="affiliate-banner"'));
    expect(homeSource.indexOf("affiliate-profile-hero")).toBeLessThan(homeSource.indexOf('className="sales-hero"'));
    expect(homeSource).toContain("affiliate-banner");
  });

  it("places the promo banner immediately after the hero headline", () => {
    const headline = 'com estrutura consolidada para ativar e operar.</h1>';
    const banner = '<TopPromoBanner />';
    expect(homeSource.indexOf(headline)).toBeGreaterThan(-1);
    expect(homeSource.indexOf(banner)).toBeGreaterThan(homeSource.indexOf(headline));
    expect(homeSource.indexOf(banner)).toBeLessThan(homeSource.indexOf('Tenha acesso ao Método VDI'));
    expect(cssSource).toContain('.sales-hero-copy > .top-promo-banner {');
  });

  it("keeps the navbar sticky and the hero presentation responsive", () => {
    expect(cssSource).toContain('.site-header { position: sticky; top: 0; z-index: 50;');
    expect(cssSource).toContain('.sales-page {');
    expect(cssSource).toContain('min-height: 100vh; overflow: clip;');
    expect(cssSource).toContain('.affiliate-banner { position: relative;');
    expect(cssSource).toContain('margin: 0; border-bottom: 1px solid rgba(var(--brand-rgb), .16);');
    expect(cssSource).toContain('.affiliate-profile-hero { max-width: none;');
    expect(cssSource).toContain('.affiliate-profile-summary { display: flex;');
    expect(cssSource).toContain('.sales-hero { position: relative;');
    expect(cssSource).toContain('.reference-page .sales-hero { min-height: 0; padding-top: clamp(18px, 3vw, 28px); }');
  });

  it("extracts the digital structure visual into one independent landing section", () => {
    const heroStart = homeSource.indexOf('<section className="sales-hero" id="inicio">');
    const showcaseStart = homeSource.indexOf('<StructureDigitalShowcase image={heroImage} imageAlt={heroSection.defaultAlt} content={content} />');
    expect(heroStart).toBeGreaterThan(-1);
    expect(showcaseStart).toBeGreaterThan(heroStart);
    expect((homeSource.match(/<StructureDigitalShowcase/g) ?? []).length).toBe(1);
    expect(homeSource).toContain('className="sales-section structure-showcase"');
    expect(homeSource).toContain('id="estrutura-digital"');
    expect(homeSource).toContain('className="structure-showcase-stage"');
    expect(homeSource).toContain("virtualOfficeSlides");
    expect(homeSource).toContain('aria-roledescription="carrossel"');
    expect(homeSource).toContain('aria-label="Demonstração visual do Escritório Virtual"');
    expect(homeSource).toContain('onKeyDown={handleCarouselKeyDown}');
    expect(homeSource).toContain('onTouchStart');
    expect(homeSource).toContain('onTouchEnd={handleTouchEnd}');
    expect(homeSource).toContain('aria-label="Ver tela anterior do Escritório Virtual"');
    expect(homeSource).toContain('aria-label="Ver próxima tela do Escritório Virtual"');
    expect(homeSource).toContain('role="tablist"');
    expect(homeSource).not.toContain("Screenshot reservado");
    expect(homeSource).toContain("Método e estrutura");
    expect(homeSource).toContain("Escritório Virtual");
    expect(homeSource).toContain("Campanhas de divulgação");
    expect(homeSource).toContain("Pedidos e acompanhamento");
    expect(homeSource).toContain("Biblioteca e Academia");
    expect(homeSource).toContain('className="sales-author-badge"');
    expect(homeSource).not.toContain('className="sprint-stamp"');
    expect(homeSource).not.toContain('className="sprint-paper-card"');
    expect(homeSource).not.toContain("currentSlide");
    expect(homeSource).not.toContain("Área para organizar os meios de recebimento usados na operação.");
    expect(homeSource).not.toContain('className="sales-hero-side');
    expect(cssSource).toContain('.structure-showcase { position: relative;');
    expect(cssSource).toContain('.structure-showcase > .shell { position: relative;');
    expect(cssSource).toContain('.structure-showcase-stage { position: relative;');
    expect(cssSource).toContain('.virtual-office-carousel { display: grid;');
    expect(cssSource).toContain('.virtual-office-carousel-dots button[aria-selected="true"]');
    expect(cssSource).not.toContain('.sprint-stamp {');
    expect(cssSource).not.toContain('.sprint-paper-card {');
  });

  it("uses natural social proof heading, copy and premium carousel", () => {
    expect(homeSource).toContain('publicCopy(content, "social_proof", "eyebrow", "Quem já faz parte")');
    expect(homeSource).not.toContain("<Eyebrow>Prova social</Eyebrow>");
    expect(homeSource).toContain('publicCopy(content, "social_proof", "title", "Veja agradecimentos de quem já utiliza o método.")');
    expect(homeSource).toContain("Conheça agradecimentos de quem aplica o Método VDI com estrutura pronta, suporte operacional e acompanhamento da própria execução.");
    expect(homeSource).toContain("activeTestimonialIndex");
    expect(homeSource).toContain("testimonial-carousel");
    expect(homeSource).toContain("testimonial-carousel-rating-bar");
    expect(homeSource).toContain("Ver agradecimento anterior");
    expect(homeSource).toContain("Ver próximo agradecimento");
    expect(cssSource).toContain(".testimonial-carousel { position: relative;");
    expect(cssSource).toContain(".testimonial-carousel-rating-bar button");
    expect(homeSource).not.toContain("Membros reais, dados reais da plataforma.");
    expect(homeSource).not.toContain("Os indicadores abaixo são carregados dos registros existentes.");
    expect(homeSource).not.toContain("Depoimentos aparecem somente depois de enviados pelo membro e aprovados pela administração.");
  });

  it("shows average rating with fractional stars and review count", () => {
    expect(homeSource).toContain("function RatingStars");
    expect(homeSource).toContain("fillPercent");
    expect(homeSource).toContain("testimonial-carousel-rating-bar");
    expect(homeSource).toContain("Avaliação média");
    expect(homeSource).toContain("formattedAverageRating");
    expect(homeSource).toContain("reviewCount === 1 ? \"avaliação\" : \"avaliações\"");
    expect(homeSource).toContain("Aguardando");
    expect(homeSource).toContain("Sem avaliações");
    expect(homeSource).not.toContain("<span>Total de avaliações</span><strong>");
    expect(cssSource).toContain(".rating-star-fill");
    expect(cssSource).toContain(".testimonial-carousel-rating-score");
  });

  it("mounts the social proof toast as a floating public element and avoids fragile portals", () => {
    expect((homeSource.match(/<PublicSocialProofToast \/>/g) ?? []).length).toBe(1);
    expect((appSource.match(/<PublicSocialProofToast \/>/g) ?? []).length).toBe(0);
    expect(appSource).not.toContain("PublicConversionCta");
    expect(appSource).toContain("<WouterRouter base={base}><AppRoutes /></WouterRouter>");
    expect(socialProofSource).toContain('isPublicSocialProofRoute(location)');
    expect(socialProofSource).toContain('if (!settings.enabled || templates.length === 0)');
    expect(socialProofSource).toContain('fetch(withAppBase("/api/public-toast-config")');
    expect(socialProofSource).toContain('setNotice(null)');
    expect(socialProofSource).toContain('scheduleNext(settings.initialDelaySeconds * 1000)');
    expect(socialProofSource).not.toContain('Math.min(settings.initialDelaySeconds * 1000, 4_000)');
    expect(socialProofSource).not.toContain('createPortal');
    expect(socialProofSource).not.toContain('document.getElementById("public-social-proof-toast-slot")');
    expect(socialProofSource).not.toContain('toastSlot');
    expect(socialProofSource).toContain('public-social-proof-toast-inline');
    expect(socialProofSource).toContain('positionToastInPageFlow');
    expect(socialProofSource).toContain('getFloatingAnchor');
    expect(socialProofSource).toContain('floatingAnchorReadyRef');
    expect(socialProofSource).toContain('scheduleNext(1000)');
    expect(socialProofSource).toContain('shuffleIndexes(templates.length)');
    expect(socialProofSource).toContain('displayedNamesRef');
    expect(socialProofSource).toContain('pickSessionName');
    expect(socialProofSource).toContain('displayedNames.clear()');
    expect(socialProofSource).toContain('randomBetween(settings.intervalMinSeconds * 1000, settings.intervalMaxSeconds * 1000)');
    expect(socialProofSource).toContain('settings.visibleSeconds * 1000');
    expect(socialProofSource).toContain('--public-toast-page-top');
    expect(socialProofSource).toContain('--public-toast-page-left');
    expect(socialProofSource).toContain('--public-toast-page-width');
    expect(socialProofSource).toContain('".mobile-menu-button"');
    expect(socialProofSource).toContain('".public-conversion-cta"');
    expect(homeSource).toContain('id="public-social-proof-toast-slot"');
    expect(cssSource).toContain('.public-social-proof-toast-slot { position: fixed;');
    expect(cssSource).toContain('top: var(--public-toast-page-top, 118px);');
    expect(cssSource).toContain('left: var(--public-toast-page-left, 50%);');
    expect(cssSource).toContain('width: min(var(--public-toast-page-width, 360px)');
    expect(cssSource).toContain('pointer-events: none;');
    expect(cssSource).toContain('.public-social-proof-toast { position: static;');
  });

  it("renders decision questions as a single-open accordion", () => {
    expect(homeSource).toContain("openObjectionIndex");
    expect(homeSource).toContain('className="objection-grid objection-accordion"');
    expect(homeSource).toContain("aria-expanded={isOpen}");
    expect(homeSource).toContain("hidden={!isOpen}");
    expect(homeSource).toContain("current === index ? null : index");
    expect(cssSource).toContain(".objection-accordion button");
    expect(cssSource).toContain(".objection-accordion article.is-open");
    expect(homeSource).toContain("Ainda quer ver tudo com calma?");
    expect(homeSource).toContain(">Ver perguntas frequentes</a>");
    expect(homeSource).not.toContain("Ver perguntas frequentes completas");
    expect(cssSource).toContain(".faq-compact-cta { display: grid;");
    expect(cssSource).toContain("border: 0;");
    expect(cssSource).toContain("background: transparent;");
    expect(cssSource).toContain("color: #ead08a;");
  });

  it("keeps the public social proof toast floating on mobile", () => {
    expect(publicMobileCssSource).toContain("O toast público permanece flutuante");
    expect(publicMobileCssSource).not.toContain("html:not(.public-mobile-scrolled) .reference-page .public-social-proof-toast-slot");
    expect(publicMobileCssSource).not.toContain("html.public-mobile-scrolled .reference-page .public-social-proof-toast-slot");
    expect(publicMobileCssSource).not.toContain("public-mobile-toast-in");
  });

  it("keeps the original Violeta Neon Preview isolated from the public copy", () => {
    expect(previewSource).toContain('<OfferPreviewCard model="Modelo 05" title="Violeta neon" tone="violet" legacyClass="preview-model-05" />');
    expect(violetaSource).toContain('Independent public adaptation of the private Preview model 05');
    expect(homeSource).toContain('<VioletaNeonActivationCard');
    expect(homeSource).not.toContain('<form className="sales-price-card application-form"');
    expect(violetaSource).toContain('className="violeta-neon-activation-card application-form"');
    expect(violetaSource).toContain('Promoção de ativação');
    expect(cssSource).toContain('.violeta-neon-border-glow');
    expect(cssSource).toContain('#b7b0a1');
    expect(cssSource).toContain('animation: violeta-border-orbit 6.8s linear infinite');
    expect(cssSource).not.toContain('radial-gradient(circle at 80% 0%, rgba(209, 140, 255');
    expect(cssSource).toContain('.violeta-neon-seal {');
    expect(cssSource).toContain('position: absolute; top: 36px; right: 18px;');
    expect(violetaSource).toContain('onSubmit={onSubmit}');
  });

  it("keeps the floating public conversion CTA removed while preserving conversion paths", () => {
    expect(appSource).not.toContain("PublicConversionCta");
    expect(homeSource).toContain('href={withAppBase("/acesso")} className="nav-cta nav-cta-login-desktop"');
    expect(homeSource).toContain('href={withAppBase(isLoggedIn ? officeHref : "/acesso")} className="nav-cta nav-cta-login-mobile"');
    expect(homeSource).toContain(
      '<div className="sales-actions" data-public-visual-key="primary-actions"><JoinButton visualKey="primary-activation" className="sales-action-button" />'
    );
    expect(homeSource).toContain('className="member-chat-fab"');
    expect(homeSource).toContain('id="f"');
    expect(conversionCtaSource).toContain('const PACKAGE_SECTION_ID = "o-que-recebe";');
    expect(conversionCtaSource).toContain('const FORM_SECTION_ID = "f";');
    expect(conversionCtaSource).toContain("hasReachedViewportTop(packageSection)");
    expect(conversionCtaSource).toContain("hasEnteredViewport(formSection)");
    expect(conversionCtaSource).toContain("pointsToActivationSection(anchor)");
    expect(conversionCtaSource).toContain("function scrollToActivationSection()");
    expect(conversionCtaSource).toContain('href="#f"');
    expect(conversionCtaSource).toContain('event.preventDefault();');
    expect(conversionCtaSource).toContain('formSection.scrollIntoView({ behavior: "smooth", block: "start" });');
    expect(conversionCtaSource).not.toContain('href={withAppBase("/#f")}');
    expect(conversionCtaSource).not.toContain('const SOCIAL_PROOF_SECTION_ID = "depoimentos";');
  });

  it("removes only the navbar CTA and keeps other section CTAs", () => {
    expect(homeSource).not.toContain('<div className="nav-actions"><JoinButton /></div>');
    expect(homeSource).toContain(
      '<div className="sales-actions" data-public-visual-key="primary-actions"><JoinButton visualKey="primary-activation" className="sales-action-button" />'
    );
    expect((homeSource.match(/<JoinButton/g) ?? []).length).toBe(2);
    expect(homeSource).toContain('className="mobile-menu-button"');
    expect(homeSource.indexOf('className="mobile-menu-button"')).toBeGreaterThan(homeSource.indexOf('aria-label="Navegação principal"'));
  });

  it("uses header-relative mobile menu positioning and keeps the hamburger at the right edge", () => {
    expect(cssSource).toContain('.nav-links { position: absolute; top: calc(100% + 8px);');
    expect(cssSource).toContain('.mobile-menu-button { display: none; flex: 0 0 auto;');
    expect(cssSource).toContain('margin-left: auto;');
    expect(cssSource).toContain('  .mobile-menu-button { display: inline-flex; }');
    expect(cssSource).toContain('  .sales-hero { min-height: auto; padding: 30px 0 70px; }');
    expect(cssSource).toContain('#como-funciona, #o-que-recebe, #depoimentos, #f, #estrutura-digital { scroll-margin-top: 96px; }');
    expect(cssSource).toContain('#como-funciona, #o-que-recebe, #depoimentos, #f, #estrutura-digital { scroll-margin-top: 82px; }');
  });

  it("loads the edited promo banner through the environment-aware app base", () => {
    expect(homeSource).toContain('import { withAppBase } from "@/lib/devPath";');
    expect(homeSource).toContain('const promoBannerImage = withAppBase("/codigo-lucrativo-banner.png");');
    expect(homeSource).toContain(
      '<img data-public-visual-key="hero-banner" src={promoBannerImage}'
    );
  });

  it("breaks and centers the hero trust statement responsively", () => {
    expect(homeSource).toContain('className="sales-trust-copy"');
    expect(homeSource).toContain('className="sales-trust-break"');
    expect(homeSource).toContain("sales-trust-featured-${placement}");
    const bannerIndex = homeSource.indexOf("<TopPromoBanner />");
    const desktopTrustIndex = homeSource.indexOf('placement="desktop"');
    const mobileTrustIndex = homeSource.indexOf('placement="mobile"');
    expect(desktopTrustIndex).toBeGreaterThan(bannerIndex);
    expect(desktopTrustIndex).toBeLessThan(homeSource.indexOf('<p>{publicCopy(content, "hero"'));
    expect(mobileTrustIndex).toBeGreaterThan(homeSource.indexOf('className="hero-photo-wrap virtual-office-carousel"'));
    expect(cssSource).toContain('justify-content: center;');
    expect(cssSource).toContain('text-align: center;');
    expect(cssSource).toContain('.sales-trust-break { display: block; }');
    expect(cssSource).toContain('.sales-trust-featured {');
    expect(cssSource).toContain('.sales-trust-featured-desktop { display: none; }');
    expect(cssSource).toContain('.sales-trust-featured-mobile { display: none; }');
    expect(previewCssSource).toContain('"actions trust";');
    expect(cssSource).toContain('@keyframes sales-trust-glow');
  });

  it("keeps the commercial mechanism copy transparent and non-guaranteed", () => {
    expect(homeSource).toContain("Você recebe uma estrutura pronta, entende o método,");
    const mechanismSource = readFileSync(resolve(process.cwd(), "shared/publicSalesSections.ts"), "utf8");
    expect(mechanismSource).toContain("A estrutura reduz a parte técnica do início.");
    expect(mechanismSource).toContain("Resultados comerciais dependem da sua utilização, divulgação e das vendas efetivamente realizadas.");
    expect(mechanismSource).not.toContain("centenas de pessoas já estão ganhando e faturando através desse sistema único e exclusivo");
    expect(mechanismSource).not.toContain("Receber dinheiro de forma automaticamente a partir de suas primeiras divulgações");
  });

  it("resolves public section images by stable IDs and keeps automatic placement", () => {
    expect(homeSource).toContain('const sectionImages = trpc.public.salesSectionImages.useQuery();');
    expect(homeSource).toContain('const resolveSectionImage = (sectionId: string, fallback: string | null) => {');
    expect(homeSource).toContain('key={block.id}');
    expect(homeSource).toContain('comparison-image-fill');
    expect(cssSource).toContain('.reference-copy-content > .comparison-image-fill { width: 100%; }');
    expect(cssSource).toContain('.comparison-image-fill img { object-fit: cover; }');
    expect(homeSource).toContain("const coreSalesSectionIds = new Set");
    expect(homeSource).toContain('"problem_start"');
    expect(homeSource).toContain('"activation_journey"');
    expect(homeSource).toContain('"comparison"');
    expect(homeSource).not.toContain('"state_desired",');
  });

  it("keeps the promo banner permanent and removes its close control", () => {
    expect(homeSource).toContain('<TopPromoBanner />');
    expect(homeSource).not.toContain('showTopPromoBanner');
    expect(homeSource).not.toContain('top-promo-close');
    expect(cssSource).not.toContain('.top-promo-close');
  });

  it("renders a circular member chat FAB without changing chat behavior", () => {
    expect(homeSource).toContain('className="member-chat-fab"');
    expect(homeSource).toContain('aria-label="Chat de membros"');
    expect(homeSource).toContain('aria-disabled="true"');
    expect(homeSource).toContain('title="Chat de membros — em breve"');
    expect(homeSource).toContain('className="member-chat-fab-wrap"');
    expect(homeSource).toContain('<MessageCircle size={30} strokeWidth={2.2} />');
    expect(homeSource).not.toContain('member-chat-fab-label');
    expect(cssSource).toContain('.member-chat-fab-wrap { position: fixed; right: calc(env(safe-area-inset-right, 0px) + 24px); bottom: calc(env(safe-area-inset-bottom, 0px) + 24px);');
    expect(cssSource).toContain('width: 64px; height: 64px; min-height: 64px;');
    expect(cssSource).toContain('border-radius: 50%;');
    expect(cssSource).not.toContain('.member-chat-fab::after');
    expect(cssSource).toContain('.member-chat-fab { width: 58px; height: 58px; min-height: 58px; }');
  });

  it("keeps Premium floating actions visible and separates them across mobile breakpoints", () => {
    expect(previewCssSource).toContain("@media (max-width: 1024px) and (max-height: 540px) and (orientation: landscape)");
    expect(previewCssSource).toContain(".real-public-sales-preview .nav-links.is-open");
    expect(previewCssSource).toContain("overflow-x: hidden;");
    expect(previewCssSource).toContain("touch-action: pan-y;");
    expect(previewCssSource).toContain("@media (max-width: 760px)");
    expect(previewCssSource).toContain("bottom: calc(env(safe-area-inset-bottom, 0px) + 12px);");
    expect(previewCssSource).toContain('html[data-public-sales-presentation="desktop-on-mobile"]');
    expect(previewCssSource).toContain("display: inline-flex;");
  });

  it("keeps the simplified commercial navigation before utility routes and the CTA", () => {
    const publicNavigationStart = homeSource.indexOf("const publicNavigation = [");
    const utilityNavigationStart = homeSource.indexOf("const utilityNavigation = [");
    expect(publicNavigationStart).toBeGreaterThan(-1);
    expect(utilityNavigationStart).toBeGreaterThan(publicNavigationStart);
    const publicItems = [
      '["Como funciona", "#como-funciona"]',
      '["O que você recebe", "#o-que-recebe"]',
      '["Resultados", "#depoimentos"]',
      '["Dúvidas", "/perguntas-frequentes"]',
    ];
    let previousIndex = publicNavigationStart;
    for (const item of publicItems) {
      const itemIndex = homeSource.indexOf(item, publicNavigationStart);
      expect(itemIndex).toBeGreaterThan(previousIndex);
      expect(itemIndex).toBeLessThan(utilityNavigationStart);
      previousIndex = itemIndex;
    }
    const utilityItems = [
      '["Acompanhar pedido", "/pedido/acompanhar"]',
    ];
    previousIndex = utilityNavigationStart;
    for (const item of utilityItems) {
      const itemIndex = homeSource.indexOf(item, utilityNavigationStart);
      expect(itemIndex).toBeGreaterThan(previousIndex);
      previousIndex = itemIndex;
    }
    const navigationDeclarations = homeSource.slice(publicNavigationStart, homeSource.indexOf("function resolveNavigationHref"));
    for (const removedItem of [
      '["Início", "#inicio"]',
      '["Conheça a estrutura", "#estrutura"]',
      '["Vídeos", "#videos"]',
      '["Para quem é", "#perfil-ideal"]',
      '["Institucional", "/institucional"]',
      '["Perguntas frequentes", "#faq"]',
      '["Depoimentos", "#depoimentos"]',
    ]) expect(navigationDeclarations).not.toContain(removedItem);
    expect(homeSource).toContain('publicNavigation.map');
    expect(homeSource).toContain('utilityNavigation.map');
    expect(homeSource).toContain('className="nav-links-divider"');
    expect(homeSource).toContain('href={withAppBase("/acesso")} className="nav-cta nav-cta-login-desktop"');
    expect(homeSource).toContain('href={withAppBase(isLoggedIn ? officeHref : "/acesso")} className="nav-cta nav-cta-login-mobile"');
    expect(homeSource).toContain('{isLoggedIn ? "Ir para o escritório virtual" : "Entrar"} <ArrowUpRight size={15} />');
    expect(cssSource).toContain('.nav-cta {');
    expect(cssSource).toContain('.nav-cta-login-mobile { display: none; }');
    expect(cssSource).toContain('.nav-links .nav-cta-login-mobile { display: flex; }');
    expect(cssSource).toContain('.nav-links .nav-cta-login-desktop { display: none; }');
    expect(homeSource).not.toContain('href={withAppBase("/preview")}');
    expect(homeSource).not.toContain('Preview</a>');
  });

  it("keeps every landing target and mobile overflow protection", () => {
    for (const id of ["inicio", "depoimentos", "o-que-recebe", "perfil-ideal", "duvidas-decisao", "f"]) {
      expect(homeSource).toContain(`id="${id}"`);
    }
    expect(homeSource).not.toContain('id="faq"');
    expect(homeSource).toContain('block.id === "problem_start" ? "como-funciona"');
    expect(homeSource).toContain('block.id === "comparison" ? "comparacao"');
    expect(homeSource).toContain('path.startsWith("#") ? path : withAppBase(path)');
    expect(homeSource).toContain('["Institucional", "/institucional"]');
    expect(homeSource).toContain('href={withAppBase(path)}');
    expect(cssSource).toContain('max-height: calc(100vh - 105px);');
    expect(cssSource).toContain('max-height: calc(100dvh - 105px);');
    expect(cssSource).toContain('overflow-y: auto;');
    expect(cssSource).toContain('scroll-padding-top: 84px;');
    expect(cssSource).toContain('.nav-links-divider {');
  });

  it("keeps native internal links inside the configured app base", () => {
    for (const source of internalLinkSources) expect(source).toContain("withAppBase");
    expect(homeSource).toContain('path.startsWith("#") ? path : withAppBase(path)');
  });

  it("shows a complete environment-aware tracking URL for each campaign", () => {
    expect(operationsSource).toContain('const referralUrl =');
    expect(operationsSource).toContain('const appHomeUrl =');
    expect(operationsSource).toContain('const campaignUrl =');
    expect(operationsSource).toContain('const path = memberSlug ? `/r/${encodeURIComponent(memberSlug)}/${encodeURIComponent(slug)}`');
    expect(operationsSource).toContain('href={campaignUrl(item.slug)}');
    expect(operationsSource).toContain('Use este link para rastrear acessos vindos de');
    expect(operationsSource).toContain('onClick={() => copyCampaignLink(item.id, item.slug)}');
    expect(operationsSource).toContain("Copiar link");
    expect(operationsSource).toContain("O link rastreável será gerado após o cadastro.");
    expect(operationsSource).toContain('readOnly type="url"');
  });
});
