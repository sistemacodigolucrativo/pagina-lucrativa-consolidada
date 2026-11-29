import { and, desc, eq, gte, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import {
  applications,
  applicationAccessTokens,
  applicationPaymentReceipts,
  affiliateLinkClickEvents,
  campaignLinks,
  campaignClickEvents,
  campaignAttributions,
  campaignConversions,
  courseProgress,
  courses,
  ebooks,
  InsertUser,
  managedContent,
  memberAccountDetails,
  memberNotifications,
  memberPaymentLinks,
  memberProfiles,
  receivingPreferences,
  referralLinks,
  memberContacts,
  memberInvitations,
  memberActivities,
  memberTestimonials,
  pointEntries,
  publicSalesSectionImages,
  supportTickets,
  userSecurityRecovery,
  users,
} from "../drizzle/schema";
import { OFFER_AMOUNT_CENTS, type ApplicationInput, type ApplicationPersonalizationInput, type ApplicationReceiptUpload, type MemberPaymentLinkInput, type PublicPaymentPage } from "@shared/applications";
import { ENV } from "./_core/env";
import { storagePut } from "./storage";
import { hashPassword, hashesMatch } from "./credentialHash";
import { assertReceiptReviewAllowed, assertReceiptUploadAllowed, assertSponsorImmutable } from "./integrityGuards";
import { getPublicSalesSection } from "../shared/publicSalesSections";
import { getPackagedEbook, getPackagedEbooks } from "./staticEbooks";
import { getPackagedEbookLibraryCategory } from "../shared/ebookLibraryCatalog";
import { PUBLIC_TOAST_CATEGORY, PUBLIC_TOAST_SETTINGS_TYPE, PUBLIC_TOAST_TEMPLATE_TYPE } from "@shared/publicToastSystem";

const VPS_SOCKET_PATH = "/run/mysqld/mysqld.sock";
const PAYMENT_ACCESS_TOKEN_TTL_MS = 30 * 60 * 1000;
const PUBLIC_COUNTER_CONFIG_CATEGORY = "public-counter-config";
const PUBLIC_MEMBERS_COUNTER_INCREMENT = "public_members_counter_increment";
const PUBLIC_REVIEWS_COUNTER_INCREMENT = "public_reviews_counter_increment";
const SYSTEM_CONTENT_CATEGORIES = ["public-sales-copy", "public-sales-layout", "member-admin-control", "public-toast-config", "public-counter-config"] as const;
const CLICK_DEDUPLICATION_WINDOW_MS = 5 * 60 * 1000;
let _db: ReturnType<typeof drizzle> | null = null;
type DbExecutor = Pick<ReturnType<typeof drizzle>, "select" | "insert" | "update">;

type PaymentAccessClaims = {
  purpose: "application-payment";
  applicationId: number;
  trackingCode: string;
  exp: number;
};

function paymentAccessSecret() {
  if (ENV.isProduction && !ENV.cookieSecret) throw new Error("JWT_SECRET é obrigatório para tokens de pagamento em produção.");
  return ENV.cookieSecret || "pagina-lucrativa-local-payment-access-token";
}

export function createPaymentAccessToken(applicationId: number, trackingCode: string) {
  const claims: PaymentAccessClaims = {
    purpose: "application-payment",
    applicationId,
    trackingCode: trackingCode.trim().toUpperCase(),
    exp: Math.floor((Date.now() + PAYMENT_ACCESS_TOKEN_TTL_MS) / 1000),
  };
  const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const signature = createHmac("sha256", paymentAccessSecret()).update(`v1.${payload}`).digest("base64url");
  return `v1.${payload}.${signature}`;
}

export function verifyPaymentAccessToken(token: string, trackingCode: string) {
  try {
    const [version, encodedPayload, encodedSignature] = token.trim().split(".");
    if (version !== "v1" || !encodedPayload || !encodedSignature) return null;
    const expectedSignature = createHmac("sha256", paymentAccessSecret()).update(`${version}.${encodedPayload}`).digest("base64url");
    const expectedBuffer = Buffer.from(expectedSignature);
    const receivedBuffer = Buffer.from(encodedSignature);
    if (expectedBuffer.length !== receivedBuffer.length || !timingSafeEqual(expectedBuffer, receivedBuffer)) return null;
    const claims = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8")) as Partial<PaymentAccessClaims>;
    const applicationId = claims.applicationId;
    const claimTrackingCode = claims.trackingCode;
    const exp = claims.exp;
    if (claims.purpose !== "application-payment" || typeof applicationId !== "number" || !Number.isInteger(applicationId) || typeof claimTrackingCode !== "string" || typeof exp !== "number") return null;
    if (applicationId <= 0) return null;
    if (claimTrackingCode !== trackingCode.trim().toUpperCase() || exp <= Math.floor(Date.now() / 1000)) return null;
    return { purpose: "application-payment", applicationId, trackingCode: claimTrackingCode, exp };
  } catch {
    return null;
  }
}

export async function getDb() {
  if (_db) return _db;
  if (!ENV.databaseUrl && ENV.isProduction) {
    throw new Error("DATABASE_URL é obrigatório em produção para conectar ao banco.");
  }
  try {
    if (ENV.databaseUrl) {
      _db = drizzle(ENV.databaseUrl);
    } else if (!ENV.isProduction && existsSync(VPS_SOCKET_PATH)) {
      _db = drizzle({
        connection: {
          socketPath: VPS_SOCKET_PATH,
          user: "ubuntu",
          database: "pagina_lucrativa",
          connectionLimit: 5,
        },
      });
    }
  } catch (error) {
    const errorCode = error instanceof Error && "code" in error && typeof error.code === "string"
      ? error.code
      : "UNKNOWN";
    console.warn(`[Database] Failed to initialize connection (code=${errorCode}).`);
    _db = null;
    if (ENV.isProduction) throw error;
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;
  const values: InsertUser = { openId: user.openId };
  const updateSet: Record<string, unknown> = {};
  for (const field of ["name", "email", "loginMethod"] as const) {
    if (user[field] !== undefined) {
      values[field] = user[field] ?? null;
      updateSet[field] = user[field] ?? null;
    }
  }
  if (user.lastSignedIn !== undefined) {
    values.lastSignedIn = user.lastSignedIn;
    updateSet.lastSignedIn = user.lastSignedIn;
  }
  if (user.role !== undefined) {
    values.role = user.role;
    updateSet.role = user.role;
  } else if (user.openId === ENV.ownerOpenId) {
    values.role = "admin";
    updateSet.role = "admin";
  }
  if (!values.lastSignedIn) values.lastSignedIn = new Date();
  if (!Object.keys(updateSet).length) updateSet.lastSignedIn = new Date();
  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  const result = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
  return result[0];
}

export async function getUserByEmail(email: string) {
  try {
    const db = await getDb();
    if (!db) return undefined;
    const normalized = email.trim().toLowerCase();
    const result = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
    return result[0];
  } catch {
    return undefined;
  }
}

export async function authenticateLocalUser(identifier: string, password: string) {
  try {
    const user = await getUserByEmail(identifier);
    if (!user?.passwordHash) return null;
    if (!hashesMatch(user.passwordHash, password)) return null;
    return user;
  } catch {
    return null;
  }
}

export async function getMemberOverview(userId: number) {
  const db = await getDb();
  if (!db) return null;
  const [profileRows, links, applicationRows, recentApplications, tickets] = await Promise.all([
    db.select().from(memberProfiles).where(eq(memberProfiles.userId, userId)).limit(1),
    db.select().from(campaignLinks).where(eq(campaignLinks.userId, userId)),
    db.select().from(applications).where(eq(applications.ownerUserId, userId)),
    db.select().from(applications).where(eq(applications.ownerUserId, userId)).orderBy(desc(applications.createdAt)).limit(5),
    db.select().from(supportTickets).where(and(eq(supportTickets.userId, userId), eq(supportTickets.status, "open"))),
  ]);
  const confirmedApplications = applicationRows.filter(application => application.paymentStatus === "confirmed");
  return {
    profile: profileRows[0] ?? null,
    campaignCount: links.length,
    campaignClicks: links.reduce((total, link) => total + link.clicks, 0),
    confirmedApplicationCount: confirmedApplications.length,
    confirmedApplicationValueCents: confirmedApplications.reduce((total, application) => total + application.offerAmountCents, 0),
    awaitingReviewCount: applicationRows.filter(application => application.paymentStatus === "receipt_received").length,
    openTicketCount: tickets.length,
    recentApplications,
  };
}

export async function getMemberFinance(userId: number) {
  const db = await getDb();
  if (!db) return { entries: [], confirmedCount: 0, confirmedValueCents: 0, awaitingReviewCount: 0 };
  const entries = await db.select({
    id: applications.id,
    trackingCode: applications.trackingCode,
    fullName: applications.fullName,
    email: applications.email,
    whatsapp: applications.whatsapp,
    offerAmountCents: applications.offerAmountCents,
    paymentStatus: applications.paymentStatus,
    createdAt: applications.createdAt,
    updatedAt: applications.updatedAt,
  }).from(applications).where(eq(applications.ownerUserId, userId)).orderBy(desc(applications.createdAt));
  const confirmed = entries.filter(entry => entry.paymentStatus === "confirmed");
  return {
    entries,
    confirmedCount: confirmed.length,
    confirmedValueCents: confirmed.reduce((total, entry) => total + entry.offerAmountCents, 0),
    awaitingReviewCount: entries.filter(entry => entry.paymentStatus === "receipt_received").length,
  };
}
export async function getMemberPerformance(userId: number) {
  const db = await getDb();
  if (!db) return { entries: [], postedPoints: 0 };
  const entries = await db.select().from(pointEntries).where(eq(pointEntries.userId, userId)).orderBy(desc(pointEntries.createdAt));
  return { entries, postedPoints: entries.filter(entry => entry.status === "posted").reduce((total, entry) => total + entry.amount, 0) };
}

export async function getMemberCampaigns(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(campaignLinks).where(eq(campaignLinks.userId, userId)).orderBy(desc(campaignLinks.createdAt));
}

export async function createMemberCampaign(userId: number, input: { name: string; slug: string; destinationUrl: string; source?: string | null; medium?: string | null; content?: string | null }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const result = await db.insert(campaignLinks).values({ userId, ...input });
  return { id: Number(result[0].insertId) };
}

export type CampaignAnalyticsPeriod = "7d" | "30d" | "90d" | "all";

function getAnalyticsStart(period: CampaignAnalyticsPeriod) {
  if (period === "all") return null;
  const days = period === "7d" ? 7 : period === "90d" ? 90 : 30;
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

function eligibleCampaignClickWhere(baseWhere: SQL | undefined) {
  return and(
    baseWhere,
    or(isNull(campaignClickEvents.userAgentCategory), sql`${campaignClickEvents.userAgentCategory} <> 'bot'`),
    or(isNull(campaignClickEvents.utmCampaign), sql`${campaignClickEvents.utmCampaign} <> 'demo-seed'`),
  );
}

function eligibleAffiliateClickWhere(baseWhere: SQL | undefined) {
  return and(
    baseWhere,
    or(isNull(affiliateLinkClickEvents.userAgentCategory), sql`${affiliateLinkClickEvents.userAgentCategory} <> 'bot'`),
    or(isNull(affiliateLinkClickEvents.utmCampaign), sql`${affiliateLinkClickEvents.utmCampaign} <> 'demo-seed'`),
  );
}

function directConfirmedApplicationWhere(baseWhere: SQL | undefined) {
  return and(
    baseWhere,
    sql`NOT EXISTS (SELECT 1 FROM ${campaignConversions} WHERE ${campaignConversions.userId} = ${applications.ownerUserId} AND ${campaignConversions.entityType} = 'application' AND ${campaignConversions.entityId} = ${applications.id} AND ${campaignConversions.status} = 'active')`,
  );
}

export async function getMemberOperationAnalytics(userId: number, period: CampaignAnalyticsPeriod = "30d") {
  const db = await getDb();
  if (!db) return { period, campaigns: [], totals: { campaigns: 0, clicks: 0, uniqueVisitors: 0, sessions: 0, conversions: 0, leads: 0, applications: 0 }, recentEvents: [] };
  const start = getAnalyticsStart(period);
  const baseEventWhere = start ? and(eq(campaignClickEvents.userId, userId), gte(campaignClickEvents.occurredAt, start)) : eq(campaignClickEvents.userId, userId);
  const baseAffiliateEventWhere = start ? and(eq(affiliateLinkClickEvents.userId, userId), gte(affiliateLinkClickEvents.occurredAt, start)) : eq(affiliateLinkClickEvents.userId, userId);
  const eventWhere = eligibleCampaignClickWhere(baseEventWhere);
  const affiliateEventWhere = eligibleAffiliateClickWhere(baseAffiliateEventWhere);
  const conversionWhere = start ? and(eq(campaignConversions.userId, userId), eq(campaignConversions.status, "active"), gte(campaignConversions.occurredAt, start)) : and(eq(campaignConversions.userId, userId), eq(campaignConversions.status, "active"));
  const confirmedApplicationWhere = start ? and(eq(applications.ownerUserId, userId), eq(applications.paymentStatus, "confirmed"), gte(applications.updatedAt, start)) : and(eq(applications.ownerUserId, userId), eq(applications.paymentStatus, "confirmed"));
  const directConfirmedApplicationFilter = directConfirmedApplicationWhere(confirmedApplicationWhere);
  const [campaignRows, clickTotals, affiliateClickTotals, conversionTotals, leadTotals, applicationTotals, confirmedApplicationTotals, clickByCampaign, visitorsByCampaign, sessionsByCampaign, conversionByCampaign, recentEvents, campaignVisitors, affiliateVisitors, campaignSessions, affiliateSessions] = await Promise.all([
    db.select().from(campaignLinks).where(eq(campaignLinks.userId, userId)).orderBy(desc(campaignLinks.createdAt)),
    db.select({ value: sql<number>`COUNT(*)` }).from(campaignClickEvents).where(eventWhere),
    db.select({ value: sql<number>`COUNT(*)` }).from(affiliateLinkClickEvents).where(affiliateEventWhere),
    db.select({ value: sql<number>`COUNT(*)` }).from(campaignConversions).where(conversionWhere),
    db.select({ value: sql<number>`COUNT(*)` }).from(campaignConversions).where(and(conversionWhere, eq(campaignConversions.conversionType, "lead"))),
    db.select({ value: sql<number>`COUNT(*)` }).from(campaignConversions).where(and(conversionWhere, eq(campaignConversions.conversionType, "application"))),
    db.select({ value: sql<number>`COUNT(*)` }).from(applications).where(directConfirmedApplicationFilter),
    db.select({ campaignId: campaignClickEvents.campaignId, value: sql<number>`COUNT(*)` }).from(campaignClickEvents).where(eventWhere).groupBy(campaignClickEvents.campaignId),
    db.select({ campaignId: campaignClickEvents.campaignId, value: sql<number>`COUNT(DISTINCT ${campaignClickEvents.visitorId})` }).from(campaignClickEvents).where(eventWhere).groupBy(campaignClickEvents.campaignId),
    db.select({ campaignId: campaignClickEvents.campaignId, value: sql<number>`COUNT(DISTINCT ${campaignClickEvents.sessionId})` }).from(campaignClickEvents).where(eventWhere).groupBy(campaignClickEvents.campaignId),
    db.select({ campaignId: campaignConversions.campaignId, value: sql<number>`COUNT(*)` }).from(campaignConversions).where(conversionWhere).groupBy(campaignConversions.campaignId),
    db.select({ campaignId: campaignClickEvents.campaignId, occurredAt: campaignClickEvents.occurredAt, visitorId: campaignClickEvents.visitorId, deviceType: campaignClickEvents.deviceType, referrerOrigin: campaignClickEvents.referrerOrigin }).from(campaignClickEvents).where(eventWhere).orderBy(desc(campaignClickEvents.occurredAt)).limit(50),
    db.select({ value: campaignClickEvents.visitorId }).from(campaignClickEvents).where(eventWhere).groupBy(campaignClickEvents.visitorId),
    db.select({ value: affiliateLinkClickEvents.visitorId }).from(affiliateLinkClickEvents).where(affiliateEventWhere).groupBy(affiliateLinkClickEvents.visitorId),
    db.select({ value: campaignClickEvents.sessionId }).from(campaignClickEvents).where(eventWhere).groupBy(campaignClickEvents.sessionId),
    db.select({ value: affiliateLinkClickEvents.sessionId }).from(affiliateLinkClickEvents).where(affiliateEventWhere).groupBy(affiliateLinkClickEvents.sessionId),
  ]);
  const clickMap = new Map(clickByCampaign.map(row => [row.campaignId, Number(row.value ?? 0)]));
  const visitorMap = new Map(visitorsByCampaign.map(row => [row.campaignId, Number(row.value ?? 0)]));
  const sessionMap = new Map(sessionsByCampaign.map(row => [row.campaignId, Number(row.value ?? 0)]));
  const conversionMap = new Map(conversionByCampaign.map(row => [row.campaignId, Number(row.value ?? 0)]));
  const uniqueVisitors = new Set([...campaignVisitors, ...affiliateVisitors].map(row => row.value).filter(Boolean)).size;
  const uniqueSessions = new Set([...campaignSessions, ...affiliateSessions].map(row => row.value).filter(Boolean)).size;
  const campaigns = campaignRows.map(campaign => ({
    ...campaign,
    eventClicks: clickMap.get(campaign.id) ?? 0,
    uniqueVisitors: visitorMap.get(campaign.id) ?? 0,
    sessions: sessionMap.get(campaign.id) ?? 0,
    periodConversions: conversionMap.get(campaign.id) ?? 0,
  }));
  return {
    period,
    campaigns,
    totals: {
      campaigns: campaignRows.length,
      clicks: Number(clickTotals[0]?.value ?? 0) + Number(affiliateClickTotals[0]?.value ?? 0),
      uniqueVisitors,
      sessions: uniqueSessions,
      conversions: Number(conversionTotals[0]?.value ?? 0) + Number(confirmedApplicationTotals[0]?.value ?? 0),
      leads: Number(leadTotals[0]?.value ?? 0),
      applications: Number(applicationTotals[0]?.value ?? 0) + Number(confirmedApplicationTotals[0]?.value ?? 0),
    },
    recentEvents,
  };
}

export async function getMemberOperationConversions(userId: number, period: CampaignAnalyticsPeriod = "30d") {
  const db = await getDb();
  if (!db) return [];
  const start = getAnalyticsStart(period);
  const where = start ? and(eq(campaignConversions.userId, userId), eq(campaignConversions.status, "active"), gte(campaignConversions.occurredAt, start)) : and(eq(campaignConversions.userId, userId), eq(campaignConversions.status, "active"));
  const confirmedApplicationWhere = start ? and(eq(applications.ownerUserId, userId), eq(applications.paymentStatus, "confirmed"), gte(applications.updatedAt, start)) : and(eq(applications.ownerUserId, userId), eq(applications.paymentStatus, "confirmed"));
  const [conversionRows, confirmedApplications] = await Promise.all([
    db.select({
      id: campaignConversions.id,
      campaignId: campaignConversions.campaignId,
      campaignName: campaignLinks.name,
      conversionType: campaignConversions.conversionType,
      entityType: campaignConversions.entityType,
      entityId: campaignConversions.entityId,
      valueCents: campaignConversions.valueCents,
      status: campaignConversions.status,
      captureMode: campaignConversions.captureMode,
      occurredAt: campaignConversions.occurredAt,
    }).from(campaignConversions).innerJoin(campaignLinks, eq(campaignConversions.campaignId, campaignLinks.id)).where(where).orderBy(desc(campaignConversions.occurredAt)).limit(200),
    db.select({
      id: applications.id,
      trackingCode: applications.trackingCode,
      fullName: applications.fullName,
      offerAmountCents: applications.offerAmountCents,
      updatedAt: applications.updatedAt,
    }).from(applications).where(confirmedApplicationWhere).orderBy(desc(applications.updatedAt)).limit(200),
  ]);
  const existingConfirmedApplicationIds = new Set(conversionRows.filter(row => row.entityType === "application" && row.entityId != null).map(row => row.entityId));
  const applicationRows = confirmedApplications
    .filter(application => !existingConfirmedApplicationIds.has(application.id))
    .map(application => ({
      id: -application.id,
      campaignId: null as number | null,
      campaignName: "Link principal / indicação direta",
      conversionType: "application" as const,
      entityType: "application",
      entityId: application.id,
      valueCents: application.offerAmountCents,
      status: "active" as const,
      captureMode: "automatic" as const,
      occurredAt: application.updatedAt,
    }));
  return [...conversionRows, ...applicationRows]
    .sort((a, b) => b.occurredAt.getTime() - a.occurredAt.getTime())
    .slice(0, 200);
}

type CampaignClickMetadata = {
  visitorId: string;
  sessionId: string;
  occurredAt: Date;
  referrerOrigin?: string | null;
  userAgentCategory?: string | null;
  deviceType?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  utmContent?: string | null;
  landingPath?: string | null;
};

type PublicCampaign = {
  id: number;
  userId: number;
  name: string;
  slug: string;
  destinationUrl: string;
  source: string | null;
  medium: string | null;
  content: string | null;
  status: "active" | "paused" | "archived";
};

async function recordCampaignClick(campaign: PublicCampaign, metadata: CampaignClickMetadata) {
  const db = await getDb();
  if (!db || campaign.status !== "active") return null;
  const duplicateSince = new Date(metadata.occurredAt.getTime() - CLICK_DEDUPLICATION_WINDOW_MS);
  const recentDuplicate = await db.select({ id: campaignClickEvents.id }).from(campaignClickEvents).where(and(
    eq(campaignClickEvents.campaignId, campaign.id),
    eq(campaignClickEvents.visitorId, metadata.visitorId),
    eq(campaignClickEvents.sessionId, metadata.sessionId),
    gte(campaignClickEvents.occurredAt, duplicateSince),
  )).limit(1);
  if (recentDuplicate[0]) return campaign;
  const expiresAt = new Date(metadata.occurredAt.getTime() + 30 * 24 * 60 * 60 * 1000);
  await db.transaction(async tx => {
    await tx.insert(campaignClickEvents).values({
      campaignId: campaign.id,
      userId: campaign.userId,
      visitorId: metadata.visitorId,
      sessionId: metadata.sessionId,
      occurredAt: metadata.occurredAt,
      referrerOrigin: metadata.referrerOrigin ?? null,
      userAgentCategory: metadata.userAgentCategory ?? null,
      deviceType: metadata.deviceType ?? null,
      utmSource: metadata.utmSource ?? campaign.source ?? null,
      utmMedium: metadata.utmMedium ?? campaign.medium ?? null,
      utmCampaign: metadata.utmCampaign ?? campaign.name,
      utmContent: metadata.utmContent ?? campaign.content ?? null,
      landingPath: metadata.landingPath ?? null,
    });
    await tx.insert(campaignAttributions).values({
      campaignId: campaign.id,
      userId: campaign.userId,
      visitorId: metadata.visitorId,
      sessionId: metadata.sessionId,
      firstOccurredAt: metadata.occurredAt,
      lastOccurredAt: metadata.occurredAt,
      expiresAt,
      source: metadata.utmSource ?? campaign.source ?? null,
      medium: metadata.utmMedium ?? campaign.medium ?? null,
      campaignName: metadata.utmCampaign ?? campaign.name,
      content: metadata.utmContent ?? campaign.content ?? null,
    }).onDuplicateKeyUpdate({ set: {
      campaignId: campaign.id,
      lastOccurredAt: metadata.occurredAt,
      expiresAt,
      source: metadata.utmSource ?? campaign.source ?? null,
      medium: metadata.utmMedium ?? campaign.medium ?? null,
      campaignName: metadata.utmCampaign ?? campaign.name,
      content: metadata.utmContent ?? campaign.content ?? null,
    }});
    await tx.update(campaignLinks).set({ clicks: sql`${campaignLinks.clicks} + 1` }).where(eq(campaignLinks.id, campaign.id));
  });
  return campaign;
}

async function getActiveCampaignWhere(where: SQL | undefined) {
  if (!where) return null;
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select({
    id: campaignLinks.id,
    userId: campaignLinks.userId,
    name: campaignLinks.name,
    slug: campaignLinks.slug,
    destinationUrl: campaignLinks.destinationUrl,
    source: campaignLinks.source,
    medium: campaignLinks.medium,
    content: campaignLinks.content,
    status: campaignLinks.status,
  }).from(campaignLinks).where(where).limit(1);
  return rows[0] && rows[0].status === "active" ? rows[0] as PublicCampaign : null;
}

export async function resolvePublicCampaignAndRecordClick(slug: string, metadata: CampaignClickMetadata) {
  const campaign = await getActiveCampaignWhere(eq(campaignLinks.slug, slug));
  return campaign ? recordCampaignClick(campaign, metadata) : null;
}

export async function resolvePublicMemberCampaignAndRecordClick(memberSlug: string, campaignSlug: string, metadata: CampaignClickMetadata) {
  const db = await getDb();
  if (!db) return null;
  const members = await db.select({ userId: memberProfiles.userId }).from(memberProfiles).where(eq(memberProfiles.slug, memberSlug)).limit(1);
  const member = members[0];
  if (!member) return null;
  const campaign = await getActiveCampaignWhere(and(eq(campaignLinks.userId, member.userId), eq(campaignLinks.slug, campaignSlug)));
  return campaign ? recordCampaignClick(campaign, metadata) : null;
}

export async function recordPublicAffiliateLinkClick(memberSlug: string, metadata: CampaignClickMetadata) {
  const db = await getDb();
  if (!db) return null;
  const members = await db.select({ userId: memberProfiles.userId }).from(memberProfiles).where(eq(memberProfiles.slug, memberSlug)).limit(1);
  const member = members[0];
  if (!member) return null;
  const duplicateSince = new Date(metadata.occurredAt.getTime() - CLICK_DEDUPLICATION_WINDOW_MS);
  const recentDuplicate = await db.select({ id: affiliateLinkClickEvents.id }).from(affiliateLinkClickEvents).where(and(
    eq(affiliateLinkClickEvents.userId, member.userId),
    eq(affiliateLinkClickEvents.visitorId, metadata.visitorId),
    eq(affiliateLinkClickEvents.sessionId, metadata.sessionId),
    gte(affiliateLinkClickEvents.occurredAt, duplicateSince),
  )).limit(1);
  if (recentDuplicate[0]) return { userId: member.userId };
  await db.insert(affiliateLinkClickEvents).values({
    userId: member.userId,
    visitorId: metadata.visitorId,
    sessionId: metadata.sessionId,
    occurredAt: metadata.occurredAt,
    referrerOrigin: metadata.referrerOrigin ?? null,
    userAgentCategory: metadata.userAgentCategory ?? null,
    deviceType: metadata.deviceType ?? null,
    utmSource: metadata.utmSource ?? "affiliate_link",
    utmMedium: metadata.utmMedium ?? "referral",
    utmCampaign: metadata.utmCampaign ?? "link-principal",
    utmContent: metadata.utmContent ?? null,
    landingPath: metadata.landingPath ?? null,
  });
  return { userId: member.userId };
}

type CampaignConversionInput = {
  campaignId: number;
  userId: number;
  attributionId?: number | null;
  visitorId?: string | null;
  sessionId?: string | null;
  conversionType: "lead" | "application" | "order" | "sale" | "commission";
  status?: "active" | "reversed";
  entityType: string;
  entityId?: number | null;
  valueCents?: number;
  captureMode?: "automatic" | "manual";
  occurredAt?: Date;
};

export async function getValidCampaignAttribution(userId: number, visitorId: string, sessionId: string) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(campaignAttributions).where(and(
    eq(campaignAttributions.userId, userId),
    eq(campaignAttributions.visitorId, visitorId),
    eq(campaignAttributions.sessionId, sessionId),
  )).limit(1);
  const attribution = rows[0];
  return attribution && attribution.expiresAt.getTime() >= Date.now() ? attribution : null;
}

export async function recordCampaignConversion(input: CampaignConversionInput, executor?: DbExecutor) {
  const db = executor ?? await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const valueCents = Math.max(0, input.valueCents ?? 0);
  const result = await db.insert(campaignConversions).values({
    campaignId: input.campaignId,
    userId: input.userId,
    attributionId: input.attributionId ?? null,
    visitorId: input.visitorId ?? null,
    sessionId: input.sessionId ?? null,
    conversionType: input.conversionType,
    status: input.status ?? "active",
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    valueCents,
    captureMode: input.captureMode ?? "automatic",
    occurredAt: input.occurredAt ?? new Date(),
  }).onDuplicateKeyUpdate({ set: { status: input.status ?? "active", valueCents } });
  const insertedId = Number(result[0].insertId ?? 0);
  if (insertedId > 0) return { id: insertedId, created: true } as const;
  if (input.entityId == null) throw new Error("Conversão não pôde ser identificada após reprocessamento.");
  const existing = await db.select({ id: campaignConversions.id }).from(campaignConversions).where(and(
    eq(campaignConversions.entityType, input.entityType),
    eq(campaignConversions.entityId, input.entityId),
    eq(campaignConversions.conversionType, input.conversionType),
  )).limit(1);
  if (!existing[0]) throw new Error("Conversão não pôde ser confirmada após reprocessamento.");
  return { id: existing[0].id, created: false } as const;
}

export async function deleteMemberCampaign(userId: number, campaignId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.delete(campaignLinks).where(and(eq(campaignLinks.id, campaignId), eq(campaignLinks.userId, userId)));
  return { success: true } as const;
}

export async function getPublishedCourses() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(courses).where(eq(courses.isPublished, 1)).orderBy(desc(courses.updatedAt));
}

type CourseLevel = "fundamentos" | "pratica" | "avancado";
type CourseInput = { title: string; summary?: string | null; category?: string | null; durationMinutes: number; level: CourseLevel; ebookId: number | null; isPublished: boolean };

function createCourseRouteKey(title: string) {
  const stem = title
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120) || "curso";
  return `${stem}-${randomUUID().slice(0, 8)}`;
}

async function assertCourseEbook(ebookId: number | null, mustBePublished: boolean) {
  if (!ebookId) {
    if (mustBePublished) throw new Error("Vincule um e-book publicado antes de disponibilizar este curso.");
    return;
  }
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const result = await db.select({ id: ebooks.id, status: ebooks.status }).from(ebooks).where(eq(ebooks.id, ebookId)).limit(1);
  if (!result[0]) throw new Error("O e-book selecionado não existe.");
  if (mustBePublished && result[0].status !== "published") throw new Error("Selecione um e-book publicado para disponibilizar este curso.");
}

export async function getMemberCourses(userId: number) {
  return getAcademyEbookCourses(userId);
}

export async function getMemberCourseByRouteKey(userId: number, routeKey: string) {
  return getAcademyEbookCourseByRouteKey(userId, routeKey);
}

export async function updateMemberCourseProgress(userId: number, courseId: number, progressPercent: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  if (courseId >= ACADEMY_EBOOK_COURSE_ID_OFFSET) {
    const academyCourse = await getAcademyEbookCourseById(userId, courseId);
    if (!academyCourse) throw new Error("Curso não encontrado ou indisponível.");
    const normalizedAcademyProgress = Math.max(0, Math.min(100, Math.round(progressPercent)));
    const now = new Date();
    await db.insert(courseProgress).values({ userId, courseId, progressPercent: normalizedAcademyProgress, lastAccessedAt: now }).onDuplicateKeyUpdate({ set: { progressPercent: normalizedAcademyProgress, lastAccessedAt: now } });
    return { courseId, progressPercent: normalizedAcademyProgress };
  }
  throw new Error("Curso não encontrado ou indisponível.");
}

export async function getAdminCourses() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(courses).orderBy(desc(courses.updatedAt));
}

export async function createAdminCourse(input: CourseInput) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await assertCourseEbook(input.ebookId, input.isPublished);
  const result = await db.insert(courses).values({ title: input.title.trim(), routeKey: createCourseRouteKey(input.title), summary: input.summary?.trim() || null, category: input.category?.trim() || null, durationMinutes: input.durationMinutes, level: input.level, ebookId: input.ebookId, isPublished: input.isPublished ? 1 : 0 });
  return { id: Number(result[0].insertId) };
}

export async function updateAdminCourse(courseId: number, input: CourseInput) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await assertCourseEbook(input.ebookId, input.isPublished);
  await db.update(courses).set({ title: input.title.trim(), summary: input.summary?.trim() || null, category: input.category?.trim() || null, durationMinutes: input.durationMinutes, level: input.level, ebookId: input.ebookId, isPublished: input.isPublished ? 1 : 0 }).where(eq(courses.id, courseId));
  return { success: true } as const;
}

export async function updateAdminCoursePublication(courseId: number, isPublished: boolean) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  if (isPublished) {
    const courseRows = await db.select({ ebookId: courses.ebookId }).from(courses).where(eq(courses.id, courseId)).limit(1);
    if (!courseRows[0]) throw new Error("Curso não encontrado.");
    await assertCourseEbook(courseRows[0].ebookId, true);
  }
  await db.update(courses).set({ isPublished: isPublished ? 1 : 0 }).where(eq(courses.id, courseId));
  return { success: true } as const;
}


export async function getMemberReferrals(userId: number) {
  const db = await getDb();
  if (!db) return { sponsor: null, referrals: [], activeCount: 0, archivedCount: 0 };
  const [links, memberRows] = await Promise.all([
    db.select().from(referralLinks),
    db.select({ id: users.id, name: users.name }).from(users),
  ]);
  const members = new Map(memberRows.map(member => [member.id, member]));
  const sponsorLink = links.find(link => link.referredUserId === userId && link.status === "active");
  const referrals = links.filter(link => link.sponsorId === userId).map(link => ({ ...link, name: members.get(link.referredUserId)?.name ?? null }));
  return {
    sponsor: sponsorLink ? { id: sponsorLink.sponsorId, name: members.get(sponsorLink.sponsorId)?.name ?? null, createdAt: sponsorLink.createdAt } : null,
    referrals,
    activeCount: referrals.filter(link => link.status === "active").length,
    archivedCount: referrals.filter(link => link.status === "archived").length,
  };
}
export async function getReferralMembers() {
  const db = await getDb();
  if (!db) return [];
  return db.select({ id: users.id, name: users.name, email: users.email }).from(users).orderBy(users.id);
}
export async function getAdminReferralLinks() {
  const db = await getDb();
  if (!db) return { links: [], activeCount: 0, archivedCount: 0, sponsorCount: 0, referredCount: 0 };
  const [links, memberRows] = await Promise.all([
    db.select().from(referralLinks).orderBy(desc(referralLinks.updatedAt)),
    db.select({ id: users.id, name: users.name, email: users.email }).from(users),
  ]);
  const members = new Map(memberRows.map(member => [member.id, member]));
  const hydratedLinks = links.map(link => {
    const sponsor = members.get(link.sponsorId);
    const referred = members.get(link.referredUserId);
    return {
      ...link,
      sponsorName: sponsor?.name ?? null,
      sponsorEmail: sponsor?.email ?? null,
      referredName: referred?.name ?? null,
      referredEmail: referred?.email ?? null,
    };
  });
  return {
    links: hydratedLinks,
    activeCount: hydratedLinks.filter(link => link.status === "active").length,
    archivedCount: hydratedLinks.filter(link => link.status === "archived").length,
    sponsorCount: new Set(hydratedLinks.map(link => link.sponsorId)).size,
    referredCount: new Set(hydratedLinks.map(link => link.referredUserId)).size,
  };
}

export async function getMemberProfile(userId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(memberProfiles).where(eq(memberProfiles.userId, userId)).limit(1);
  return rows[0] ?? null;
}

export type MemberAccount = {
  name: string | null;
  email: string | null;
  role: "admin" | "user";
  securityRecoveryConfigured: boolean;
  securityQuestion: string | null;
  updatedAt: Date;
};

export type MemberAccountUpdateInput = {
  name: string;
  email: string;
  newPassword?: string | null;
};

export async function getMemberAccount(userId: number): Promise<MemberAccount | null> {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select({ name: users.name, email: users.email, role: users.role, updatedAt: users.updatedAt }).from(users).where(eq(users.id, userId)).limit(1);
  const account = rows[0];
  if (!account) return null;
  const recoveryRows = await db.select({ securityQuestion: userSecurityRecovery.securityQuestion }).from(userSecurityRecovery).where(eq(userSecurityRecovery.userId, userId)).limit(1);
  return { ...account, securityRecoveryConfigured: Boolean(recoveryRows[0]), securityQuestion: recoveryRows[0]?.securityQuestion ?? null };
}

export async function getStoredPasswordHash(userId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId)).limit(1);
  return rows[0]?.passwordHash ?? null;
}

export async function getStoredPasswordHashByOpenId(openId: string) {
  try {
    const db = await getDb();
    if (!db) return null;
    const rows = await db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.openId, openId)).limit(1);
    return rows[0]?.passwordHash ?? null;
  } catch {
    return null;
  }
}

export async function updateMemberAccount(userId: number, input: MemberAccountUpdateInput) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const userUpdate: { name: string; email: string; passwordHash?: string } = { name: input.name.trim(), email: input.email.trim().toLowerCase() };
  if (input.newPassword?.trim()) userUpdate.passwordHash = hashPassword(input.newPassword.trim());
  await db.update(users).set(userUpdate).where(eq(users.id, userId));
  return getMemberAccount(userId);
}

function normalizeSecurityAnswer(answer: string) {
  return answer.trim().replace(/\s+/g, " ").toLowerCase();
}

function hashSecurityAnswer(answer: string) {
  return hashPassword(`security-answer:${normalizeSecurityAnswer(answer)}`);
}

export async function updateMemberSecurityRecovery(userId: number, input: { securityQuestion: string; securityAnswer: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const values = {
    userId,
    securityQuestion: input.securityQuestion.trim(),
    securityAnswerHash: hashSecurityAnswer(input.securityAnswer),
  };
  await db.insert(userSecurityRecovery).values(values).onDuplicateKeyUpdate({
    set: {
      securityQuestion: values.securityQuestion,
      securityAnswerHash: values.securityAnswerHash,
      updatedAt: new Date(),
    },
  });
  return getMemberAccount(userId);
}

export async function startSecurityPasswordRecovery(identifier: string) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const normalized = identifier.trim().toLowerCase();
  const rows = await db
    .select({ userId: users.id, email: users.email, securityQuestion: userSecurityRecovery.securityQuestion })
    .from(users)
    .innerJoin(userSecurityRecovery, eq(userSecurityRecovery.userId, users.id))
    .where(and(eq(users.email, normalized), eq(users.role, "user")))
    .limit(1);
  const row = rows[0];
  if (!row) throw new Error("Não encontramos recuperação configurada para essa conta.");
  return { email: row.email, securityQuestion: row.securityQuestion };
}

export async function resetPasswordWithSecurityAnswer(input: { identifier: string; securityAnswer: string; newPassword: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const normalized = input.identifier.trim().toLowerCase();
  const rows = await db
    .select({ userId: users.id, securityAnswerHash: userSecurityRecovery.securityAnswerHash })
    .from(users)
    .innerJoin(userSecurityRecovery, eq(userSecurityRecovery.userId, users.id))
    .where(and(eq(users.email, normalized), eq(users.role, "user")))
    .limit(1);
  const row = rows[0];
  if (!row) throw new Error("Não encontramos recuperação configurada para essa conta.");
  if (!hashesMatch(row.securityAnswerHash, `security-answer:${normalizeSecurityAnswer(input.securityAnswer)}`)) throw new Error("Resposta secreta incorreta.");
  await db.update(users).set({ passwordHash: hashPassword(input.newPassword.trim()), loginMethod: "password" }).where(eq(users.id, row.userId));
  return { success: true } as const;
}

type MemberProfileUpdateInput = {
  slug: string;
  bio?: string | null;
  whatsapp?: string | null;
  websiteUrl?: string | null;
  facebookUrl?: string | null;
  instagramUrl?: string | null;
  twitterUrl?: string | null;
  linkedinUrl?: string | null;
  youtubeUrl?: string | null;
  skype?: string | null;
  address?: string | null;
  addressNumber?: string | null;
  addressComplement?: string | null;
  postalCode?: string | null;
  district?: string | null;
  city?: string | null;
  state?: string | null;
};

const cleanOptional = (value?: string | null) => value?.trim() || null;

export function isSupportedProfilePhotoBuffer(buffer: Buffer, contentType: "image/jpeg" | "image/png" | "image/gif") {
  if (contentType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (contentType === "image/png") {
    return buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
  }
  return buffer.length >= 6 && buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38 && (buffer[4] === 0x37 || buffer[4] === 0x39) && buffer[5] === 0x61;
}

export async function updateMemberProfile(userId: number, input: MemberProfileUpdateInput) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const values = {
    userId,
    slug: input.slug.trim().toLowerCase(),
    bio: cleanOptional(input.bio),
    whatsapp: cleanOptional(input.whatsapp),
    websiteUrl: cleanOptional(input.websiteUrl),
    facebookUrl: cleanOptional(input.facebookUrl),
    instagramUrl: cleanOptional(input.instagramUrl),
    twitterUrl: cleanOptional(input.twitterUrl),
    linkedinUrl: cleanOptional(input.linkedinUrl),
    youtubeUrl: cleanOptional(input.youtubeUrl),
    skype: cleanOptional(input.skype),
    address: cleanOptional(input.address),
    addressNumber: cleanOptional(input.addressNumber),
    addressComplement: cleanOptional(input.addressComplement),
    postalCode: cleanOptional(input.postalCode),
    district: cleanOptional(input.district),
    city: cleanOptional(input.city),
    state: cleanOptional(input.state),
  };
  const { userId: _userId, ...profileValues } = values;
  await db.insert(memberProfiles).values(values).onDuplicateKeyUpdate({ set: profileValues });
  return getMemberProfile(userId);
}

export async function uploadMemberProfilePhoto(userId: number, input: { dataUrl: string; contentType: "image/jpeg" | "image/png" | "image/gif" }) {
  const match = input.dataUrl.match(/^data:(image\/(?:jpeg|png|gif));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match || match[1] !== input.contentType) throw new Error("Arquivo de imagem inválido.");
  const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  if (!buffer.length || buffer.length > 1024 * 1024) throw new Error("A foto deve ter no máximo 1 MB.");
  if (!isSupportedProfilePhotoBuffer(buffer, input.contentType)) throw new Error("Arquivo de imagem inválido.");
  const extension = input.contentType === "image/jpeg" ? "jpg" : input.contentType.slice("image/".length);
  const stored = await storagePut(`member-profiles/${userId}/profile.${extension}`, buffer, input.contentType);
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const existingProfile = await db.select({ userId: memberProfiles.userId }).from(memberProfiles).where(eq(memberProfiles.userId, userId)).limit(1);
  if (existingProfile[0]) {
    await db.update(memberProfiles).set({ photoUrl: stored.url }).where(eq(memberProfiles.userId, userId));
  } else {
    await db.insert(memberProfiles).values({ userId, slug: `membro-${userId}`, photoUrl: stored.url });
  }
  return getMemberProfile(userId);
}

export async function markMemberGettingStartedMetricsViewed(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const [campaignClickTotals, affiliateClickTotals] = await Promise.all([
    db.select({ value: sql<number>`COUNT(*)` }).from(campaignClickEvents).where(eq(campaignClickEvents.userId, userId)),
    db.select({ value: sql<number>`COUNT(*)` }).from(affiliateLinkClickEvents).where(eq(affiliateLinkClickEvents.userId, userId)),
  ]);
  if (Number(campaignClickTotals[0]?.value ?? 0) + Number(affiliateClickTotals[0]?.value ?? 0) <= 0) throw new Error("As métricas só podem ser marcadas após o primeiro clique registrado.");
  const profileRows = await db.select({ id: memberProfiles.id }).from(memberProfiles).where(eq(memberProfiles.userId, userId)).limit(1);
  if (!profileRows[0]) throw new Error("Configure seu Código Lucrativo antes de acompanhar métricas.");
  await db.update(memberProfiles).set({ metricsViewedAt: new Date() }).where(eq(memberProfiles.userId, userId));
  return getMemberProfile(userId);
}

export type MemberReceivingUpdateInput = {
  holderName?: string | null;
  method: "pix" | "bank_transfer" | "other";
  receivingKey?: string | null;
  instructions?: string | null;
  paypalEmail?: string | null;
  paypalEnabled?: boolean;
  pagseguroEmail?: string | null;
  pagseguroEnabled?: boolean;
  bank1Name?: string | null;
  bank1Agency?: string | null;
  bank1Account?: string | null;
  bank1Type?: "checking" | "savings" | null;
  bank1Holder?: string | null;
  bank2Name?: string | null;
  bank2Agency?: string | null;
  bank2Account?: string | null;
  bank2Type?: "checking" | "savings" | null;
  bank2Holder?: string | null;
  bank3Name?: string | null;
  bank3Agency?: string | null;
  bank3Account?: string | null;
  bank3Type?: "checking" | "savings" | null;
  bank3Holder?: string | null;
  bank4Name?: string | null;
  bank4Agency?: string | null;
  bank4Account?: string | null;
  bank4Type?: "checking" | "savings" | null;
  bank4Holder?: string | null;
  pixType?: string | null;
  pixKey?: string | null;
};

export async function getMemberReceivingPreference(userId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(receivingPreferences).where(eq(receivingPreferences.userId, userId)).limit(1);
  return rows[0] ?? null;
}

export async function updateMemberReceivingPreference(userId: number, input: MemberReceivingUpdateInput) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const values = {
    userId,
    holderName: input.holderName?.trim() || null,
    method: input.method,
    receivingKey: input.receivingKey?.trim() || null,
    instructions: input.instructions?.trim() || null,
    paypalEmail: input.paypalEmail?.trim().toLowerCase() || null,
    paypalEnabled: input.paypalEnabled ? 1 : 0,
    pagseguroEmail: input.pagseguroEmail?.trim().toLowerCase() || null,
    pagseguroEnabled: input.pagseguroEnabled ? 1 : 0,
    bank1Name: input.bank1Name?.trim() || null,
    bank1Agency: input.bank1Agency?.trim() || null,
    bank1Account: input.bank1Account?.trim() || null,
    bank1Type: input.bank1Type || null,
    bank1Holder: input.bank1Holder?.trim() || null,
    bank2Name: input.bank2Name?.trim() || null,
    bank2Agency: input.bank2Agency?.trim() || null,
    bank2Account: input.bank2Account?.trim() || null,
    bank2Type: input.bank2Type || null,
    bank2Holder: input.bank2Holder?.trim() || null,
    bank3Name: input.bank3Name?.trim() || null,
    bank3Agency: input.bank3Agency?.trim() || null,
    bank3Account: input.bank3Account?.trim() || null,
    bank3Type: input.bank3Type || null,
    bank3Holder: input.bank3Holder?.trim() || null,
    bank4Name: input.bank4Name?.trim() || null,
    bank4Agency: input.bank4Agency?.trim() || null,
    bank4Account: input.bank4Account?.trim() || null,
    bank4Type: input.bank4Type || null,
    bank4Holder: input.bank4Holder?.trim() || null,
    pixType: input.pixType?.trim() || null,
    pixKey: input.pixKey?.trim() || null,
  };
  await db.insert(receivingPreferences).values(values).onDuplicateKeyUpdate({ set: values });
  return getMemberReceivingPreference(userId);
}

export async function markMemberReceivingResponsibleUseModalSeen(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const values = {
    userId,
    responsibleUseModalSeenAt: new Date(),
  };
  await db.insert(receivingPreferences).values(values).onDuplicateKeyUpdate({ set: values });
  return getMemberReceivingPreference(userId);
}

export async function getMemberPaymentLinks(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(memberPaymentLinks).where(eq(memberPaymentLinks.userId, userId)).orderBy(memberPaymentLinks.sortOrder, memberPaymentLinks.id);
}

export async function updateMemberPaymentLinks(userId: number, input: { links: MemberPaymentLinkInput[] }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.delete(memberPaymentLinks).where(eq(memberPaymentLinks.userId, userId));
  if (input.links.length) {
    await db.insert(memberPaymentLinks).values(input.links.map((link, index) => ({
      userId,
      label: link.label.trim(),
      paymentUrl: link.paymentUrl.trim(),
      isEnabled: link.isEnabled ? 1 : 0,
      sortOrder: link.sortOrder ?? index,
    })));
  }
  return getMemberPaymentLinks(userId);
}

const GENERIC_PUBLIC_PROFILE_NAMES = new Set([
  "administrador codigo lucrativo",
  "administrador código lucrativo",
  "membro codigo lucrativo",
  "membro código lucrativo",
]);

function normalizePublicProfileName(value: string) {
  return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function formatSlugAsPublicName(slug: string) {
  return slug
    .split("-")
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ") || slug;
}

function removePublicAdministratorLabel(value: string) {
  // Roles are internal metadata, not part of the public presenter's name.
  if (!/\badministrador(?:a)?\b/i.test(value)) return value.trim();
  return value
    .replace(/\(\s*administrador(?:a)?\s*\)|\[\s*administrador(?:a)?\s*\]|\badministrador(?:a)?\b/gi, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s:|–—-]+|[\s:|–—-]+$/g, "")
    .trim();
}

export function resolvePublicAffiliateDisplayName(name: string | null | undefined, slug: string) {
  const trimmedName = name?.trim();
  if (trimmedName && !GENERIC_PUBLIC_PROFILE_NAMES.has(normalizePublicProfileName(trimmedName))) {
    const publicName = removePublicAdministratorLabel(trimmedName);
    if (publicName) return publicName;
  }
  return removePublicAdministratorLabel(formatSlugAsPublicName(slug)) || "Perfil público";
}

export async function getPublicAffiliateProfile(slug: string) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select({
    slug: memberProfiles.slug,
    bio: memberProfiles.bio,
    userName: users.name,
    photoUrl: memberProfiles.photoUrl,
    whatsapp: memberProfiles.whatsapp,
    websiteUrl: memberProfiles.websiteUrl,
    facebookUrl: memberProfiles.facebookUrl,
    instagramUrl: memberProfiles.instagramUrl,
    twitterUrl: memberProfiles.twitterUrl,
    linkedinUrl: memberProfiles.linkedinUrl,
    youtubeUrl: memberProfiles.youtubeUrl,
    skype: memberProfiles.skype,
  }).from(memberProfiles).leftJoin(users, eq(users.id, memberProfiles.userId)).where(eq(memberProfiles.slug, slug)).limit(1);
  const profile = rows[0];
  if (!profile) return null;
  const { userName, ...publicProfile } = profile;
  return { ...publicProfile, name: resolvePublicAffiliateDisplayName(userName, publicProfile.slug) };
}

export async function resolveDefaultAffiliateProfile() {
  const db = await getDb();
  if (!db || !ENV.ownerOpenId) return null;
  const rows = await db.select({
    userId: memberProfiles.userId,
    slug: memberProfiles.slug,
  }).from(users)
    .innerJoin(memberProfiles, eq(memberProfiles.userId, users.id))
    .where(and(eq(users.openId, ENV.ownerOpenId), eq(users.role, "admin")))
    .limit(1);
  return rows[0] ?? null;
}

export async function getDefaultPublicAffiliateProfile() {
  const defaultAffiliate = await resolveDefaultAffiliateProfile();
  return defaultAffiliate ? getPublicAffiliateProfile(defaultAffiliate.slug) : null;
}

export async function getMemberTickets(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(supportTickets).where(eq(supportTickets.userId, userId)).orderBy(desc(supportTickets.updatedAt));
}

export async function createMemberTicket(userId: number, input: { subject: string; message: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const result = await db.insert(supportTickets).values({ userId, ...input, status: "open" });
  return { id: Number(result[0].insertId) };
}

export async function closeMemberTicket(userId: number, ticketId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const rows = await db.select().from(supportTickets).where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, userId))).limit(1);
  const ticket = rows[0];
  if (!ticket) throw new Error("Ticket não encontrado.");
  await db.update(supportTickets).set({ status: "closed" }).where(and(eq(supportTickets.id, ticketId), eq(supportTickets.userId, userId)));
  return { success: true } as const;
}

export async function getPublicSalesSectionImages() {
  const db = await getDb();
  if (!db) return [];
  return db.select({ sectionId: publicSalesSectionImages.sectionId, imageUrl: publicSalesSectionImages.imageUrl, contentType: publicSalesSectionImages.contentType, status: publicSalesSectionImages.status, originalName: publicSalesSectionImages.originalName, updatedAt: publicSalesSectionImages.updatedAt }).from(publicSalesSectionImages).orderBy(desc(publicSalesSectionImages.updatedAt));
}


type PublicCounterIncrementKey = typeof PUBLIC_MEMBERS_COUNTER_INCREMENT | typeof PUBLIC_REVIEWS_COUNTER_INCREMENT;

function parsePublicCounterIncrement(body: string | null | undefined) {
  if (!body) return 0;
  try {
    const parsed = JSON.parse(body) as { value?: unknown };
    const value = Number(parsed.value ?? 0);
    return Number.isInteger(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

async function getPublicCounterIncrementMap(db: NonNullable<Awaited<ReturnType<typeof getDb>>>) {
  const rows = await db.select({ resourceType: managedContent.resourceType, body: managedContent.body }).from(managedContent).where(and(
    eq(managedContent.kind, "notice"),
    eq(managedContent.resourceCategory, PUBLIC_COUNTER_CONFIG_CATEGORY),
    eq(managedContent.status, "published"),
  ));
  const values = { members: 0, reviews: 0 };
  for (const row of rows) {
    if (row.resourceType === PUBLIC_MEMBERS_COUNTER_INCREMENT) values.members = parsePublicCounterIncrement(row.body);
    if (row.resourceType === PUBLIC_REVIEWS_COUNTER_INCREMENT) values.reviews = parsePublicCounterIncrement(row.body);
  }
  return values;
}

export async function getAdminPublicCounterSettings() {
  const db = await getDb();
  if (!db) return { realMembers: 0, memberIncrement: 0, publicMembersTotal: 0, realReviews: 0, reviewIncrement: 0, publicReviewsTotal: 0 };
  const [members, reviews, increments] = await Promise.all([
    db.select({ value: sql<number>`COUNT(*)` }).from(users).where(eq(users.role, "user")),
    db.select({ value: sql<number>`COUNT(*)` }).from(memberTestimonials).where(and(eq(memberTestimonials.status, "approved"), sql`${memberTestimonials.rating} IS NOT NULL`)),
    getPublicCounterIncrementMap(db),
  ]);
  const realMembers = Number(members[0]?.value ?? 0);
  const realReviews = Number(reviews[0]?.value ?? 0);
  return {
    realMembers,
    memberIncrement: increments.members,
    publicMembersTotal: realMembers + increments.members,
    realReviews,
    reviewIncrement: increments.reviews,
    publicReviewsTotal: realReviews + increments.reviews,
  };
}

export async function updateAdminPublicCounterIncrement(adminId: number, key: PublicCounterIncrementKey, value: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const increment = Number.isInteger(value) && value > 0 ? value : 0;
  const existing = await db.select({ id: managedContent.id }).from(managedContent).where(and(
    eq(managedContent.kind, "notice"),
    eq(managedContent.resourceCategory, PUBLIC_COUNTER_CONFIG_CATEGORY),
    eq(managedContent.resourceType, key),
    eq(managedContent.status, "published"),
  )).orderBy(desc(managedContent.updatedAt)).limit(1);
  const payload = {
    kind: "notice" as const,
    title: key === PUBLIC_MEMBERS_COUNTER_INCREMENT ? "Incremento público de membros" : "Incremento público de avaliações",
    summary: String(increment),
    body: JSON.stringify({ value: increment, updatedBy: adminId, updatedAt: new Date().toISOString() }),
    resourceUrl: null,
    resourceCategory: PUBLIC_COUNTER_CONFIG_CATEGORY,
    resourceType: key,
    status: "published" as const,
    createdBy: adminId,
  };
  if (existing[0]) await db.update(managedContent).set(payload).where(eq(managedContent.id, existing[0].id));
  else await db.insert(managedContent).values(payload);
  return getAdminPublicCounterSettings();
}

export async function getPublicSalesSocialProof() {
  const db = await getDb();
  if (!db) return { memberCount: 0, realMemberCount: 0, memberCounterIncrement: 0, reviewCount: 0, realReviewCount: 0, reviewCounterIncrement: 0, averageRating: null, testimonials: [] };
  const [members, reviews, increments, testimonials] = await Promise.all([
    db.select({ value: sql<number>`COUNT(*)` }).from(users).where(eq(users.role, "user")),
    db.select({
      count: sql<number>`COUNT(*)`,
      average: sql<number>`AVG(${memberTestimonials.rating})`,
    }).from(memberTestimonials).where(and(eq(memberTestimonials.status, "approved"), sql`${memberTestimonials.rating} IS NOT NULL`)),
    getPublicCounterIncrementMap(db),
    db.select({
      id: memberTestimonials.id,
      content: memberTestimonials.content,
      rating: memberTestimonials.rating,
      adminNote: memberTestimonials.adminNote,
      updatedAt: memberTestimonials.updatedAt,
      memberName: users.name,
      photoUrl: memberProfiles.photoUrl,
      city: memberProfiles.city,
      state: memberProfiles.state,
    }).from(memberTestimonials)
      .innerJoin(users, eq(memberTestimonials.userId, users.id))
      .leftJoin(memberProfiles, eq(memberTestimonials.userId, memberProfiles.userId))
      .where(and(eq(memberTestimonials.status, "approved"), sql`${memberTestimonials.rating} IS NOT NULL`))
      .orderBy(desc(memberTestimonials.updatedAt))
      .limit(6),
  ]);
  const realMemberCount = Number(members[0]?.value ?? 0);
  const realReviewCount = Number(reviews[0]?.count ?? 0);
  const averageRating = realReviewCount > 0 ? Math.round(Number(reviews[0]?.average ?? 0) * 10) / 10 : null;
  return {
    memberCount: realMemberCount + increments.members,
    realMemberCount,
    memberCounterIncrement: increments.members,
    reviewCount: realReviewCount + increments.reviews,
    realReviewCount,
    reviewCounterIncrement: increments.reviews,
    averageRating,
    testimonials: testimonials.map(item => {
      const { meta } = parseImportedTestimonialMeta(item.adminNote);
      return {
        id: item.id,
        content: item.content,
        rating: Math.min(5, Math.max(1, Number(item.rating ?? 0))),
        updatedAt: item.updatedAt,
        memberName: meta?.name || item.memberName || "Membro do Código Lucrativo",
        photoUrl: meta ? meta.image || null : item.photoUrl,
        location: meta?.context || [item.city, item.state].filter(Boolean).join(" - ") || "Local não informado",
      };
    }),
  };
}

export async function getAdminPublicSalesSectionImages() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(publicSalesSectionImages).orderBy(desc(publicSalesSectionImages.updatedAt));
}

export async function upsertAdminPublicSalesSectionImage(adminId: number, sectionId: string, input: { dataUrl: string; contentType: "image/jpeg" | "image/png" | "image/gif"; originalName?: string | null }) {
  if (!getPublicSalesSection(sectionId)) throw new Error("Seção pública inválida.");
  const match = input.dataUrl.match(/^data:(image\/(?:jpeg|png|gif));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match || match[1] !== input.contentType) throw new Error("Arquivo de imagem inválido.");
  const buffer = Buffer.from(match[2].replace(/\s/g, ""), "base64");
  if (!buffer.length || buffer.length > 4 * 1024 * 1024) throw new Error("A imagem deve ter no máximo 4 MB.");
  const extension = input.contentType === "image/jpeg" ? "jpg" : input.contentType.slice("image/".length);
  const originalName = input.originalName?.replace(/[^a-zA-Z0-9._-]+/g, "-").slice(0, 255) || null;
  const stored = await storagePut(`public-sales/${sectionId}/${Date.now()}.${extension}`, buffer, input.contentType);
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.insert(publicSalesSectionImages).values({ sectionId, imageUrl: stored.url, storageKey: stored.key, contentType: input.contentType, status: "active", originalName, createdBy: adminId }).onDuplicateKeyUpdate({ set: { imageUrl: stored.url, storageKey: stored.key, contentType: input.contentType, status: "active", originalName, createdBy: adminId } });
  return db.select().from(publicSalesSectionImages).where(eq(publicSalesSectionImages.sectionId, sectionId)).limit(1).then(rows => rows[0] ?? null);
}

export async function removeAdminPublicSalesSectionImage(sectionId: string) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.update(publicSalesSectionImages).set({ status: "removed" }).where(eq(publicSalesSectionImages.sectionId, sectionId));
  return { success: true } as const;
}

function publicMemberContentFilter() {
  return and(
    eq(managedContent.status, "published"),
    or(
      eq(managedContent.kind, "material"),
      eq(managedContent.kind, "article"),
      eq(managedContent.kind, "faq"),
      and(
        eq(managedContent.kind, "notice"),
        or(
          isNull(managedContent.resourceCategory),
          and(...SYSTEM_CONTENT_CATEGORIES.map(category => sql`${managedContent.resourceCategory} <> ${category}`)),
        ),
      ),
    ),
  );
}

function resourceLibraryContentFilter() {
  return or(eq(managedContent.kind, "material"), eq(managedContent.kind, "article"));
}

export async function getPublishedContent() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(managedContent).where(publicMemberContentFilter()).orderBy(desc(managedContent.updatedAt));
}

const ebookListFields = {
  id: ebooks.id,
  sourceId: ebooks.sourceId,
  sourceFile: ebooks.sourceFile,
  sourcePath: ebooks.sourcePath,
  title: ebooks.title,
  summary: ebooks.summary,
  htmlContent: ebooks.htmlContent,
  status: ebooks.status,
  publishedAt: ebooks.publishedAt,
  createdAt: ebooks.createdAt,
  updatedAt: ebooks.updatedAt,
};
type EbookStatus = "draft" | "published" | "archived";
type EbookAcademyUsage = "library" | "course" | "both";
type EbookAcademyMetadata = {
  usage: EbookAcademyUsage;
  courseTitle?: string;
  courseSlug?: string;
  courseCategory?: string;
  libraryCategory?: string;
  courseOrder?: number;
  moduleTitle?: string;
  moduleOrder?: number;
  lessonOrder?: number;
  level?: CourseLevel;
};
type EbookPdfUpload = {
  dataUrl: string;
  contentType: "application/pdf";
  originalName?: string | null;
  size?: number | null;
};
type EbookInput = {
  sourceId: string;
  sourceFile: string;
  sourcePath: string;
  title: string;
  summary?: string | null;
  htmlContent: string;
  status: EbookStatus;
  createdBy: number;
  pdfUpload?: EbookPdfUpload | null;
};

const MAX_EBOOK_PDF_BYTES = 25 * 1024 * 1024;
const ACADEMY_METADATA_NAME = "codigo-lucrativo-academy";
const ACADEMY_EBOOK_COURSE_ID_OFFSET = 900_000_000;

type EbookContentMetadata = {
  contentType: "application/pdf" | "text/html";
  pdfPath: string | null;
  pdfUrl: string | null;
};
const ebookContentDefaults: EbookContentMetadata = {
  contentType: "text/html",
  pdfPath: null,
  pdfUrl: null,
};
type EbookContentLookupSource = {
  sourceId?: string | null;
  sourcePath?: string | null;
};

function withEbookContentDefaults<T extends object>(ebook: T) {
  return { ...ebook, ...ebookContentDefaults };
}

function ebookContentLookupKey(ebook: EbookContentLookupSource) {
  const sourceId = ebook.sourceId?.trim();
  const sourcePath = ebook.sourcePath?.trim();
  return sourceId && sourcePath ? `${sourceId}::${sourcePath}` : null;
}

function getUploadedPdfMetadata(ebook: EbookContentLookupSource): EbookContentMetadata | null {
  const sourcePath = ebook.sourcePath?.trim();
  if (!sourcePath) return null;

  const normalizedPath = sourcePath.toLowerCase();
  const isStoredPdf =
    normalizedPath.startsWith("/manus-storage/") ||
    normalizedPath.startsWith("manus-storage/") ||
    normalizedPath.startsWith("https://") ||
    normalizedPath.startsWith("http://");

  if (!isStoredPdf || !normalizedPath.includes(".pdf")) return null;

  return {
    contentType: "application/pdf",
    pdfPath: sourcePath,
    pdfUrl: sourcePath.startsWith("manus-storage/") ? `/${sourcePath}` : sourcePath,
  };
}

function sanitizePdfFileName(value: string | null | undefined) {
  const fallback = "ebook.pdf";
  const cleaned = (value || fallback)
    .trim()
    .replace(/[/\\]/g, "-")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "");

  const filename = cleaned || fallback;
  return filename.toLowerCase().endsWith(".pdf") ? filename : `${filename}.pdf`;
}

function createPdfFallbackHtml(title: string, filename: string) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${title}</title></head><body><main><h1>${title}</h1><p>Este material foi publicado em PDF: ${filename}.</p></main></body></html>`;
}

function slugifyAcademyCourseTitle(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96) || "curso";
}

function titleFromAcademyCourseSlug(value: string) {
  return value
    .split("-")
    .filter(Boolean)
    .map(part => part.slice(0, 1).toUpperCase() + part.slice(1))
    .join(" ") || "Curso";
}

function inferEbookAcademyMetadataFromPath(ebook: { sourcePath?: string | null }): EbookAcademyMetadata | null {
  const sourcePath = ebook.sourcePath?.trim();
  if (!sourcePath) return null;

  let decodedPath = sourcePath;
  try {
    decodedPath = decodeURIComponent(sourcePath);
  } catch {
    decodedPath = sourcePath;
  }

  const courseSlug = decodedPath.match(/(?:^|\/)ebooks\/cursos\/([^\/?#]+)/i)?.[1];
  if (!courseSlug) return null;

  const normalizedSlug = slugifyAcademyCourseTitle(courseSlug);
  return {
    usage: "course",
    courseTitle: titleFromAcademyCourseSlug(normalizedSlug),
    courseSlug: normalizedSlug,
    courseCategory: "Academia",
    lessonOrder: 0,
    level: "fundamentos",
  };
}

function normalizeEbookAcademyMetadata(value: unknown): EbookAcademyMetadata | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Partial<EbookAcademyMetadata>;
  const usage: EbookAcademyUsage = data.usage === "course" || data.usage === "both" ? data.usage : "library";
  const courseTitle = typeof data.courseTitle === "string" ? data.courseTitle.trim() : "";
  const libraryCategory = typeof data.libraryCategory === "string" ? data.libraryCategory.trim() : "";
  if (usage !== "library" && !courseTitle) return { usage, libraryCategory };
  const courseCategory = typeof data.courseCategory === "string" ? data.courseCategory.trim() : "";
  const courseOrder = Number.isFinite(Number(data.courseOrder)) ? Math.max(0, Math.round(Number(data.courseOrder))) : 0;
  const moduleTitle = typeof data.moduleTitle === "string" ? data.moduleTitle.trim() : "";
  const moduleOrder = Number.isFinite(Number(data.moduleOrder)) ? Math.max(0, Math.round(Number(data.moduleOrder))) : 0;
  const lessonOrder = Number.isFinite(Number(data.lessonOrder)) ? Math.max(0, Math.round(Number(data.lessonOrder))) : 0;
  const level: CourseLevel = data.level === "pratica" || data.level === "avancado" ? data.level : "fundamentos";
  if (usage === "library") return { usage, libraryCategory };
  return {
    usage,
    courseTitle,
    courseSlug: typeof data.courseSlug === "string" && data.courseSlug.trim() ? data.courseSlug.trim() : slugifyAcademyCourseTitle(courseTitle),
    courseCategory,
    libraryCategory,
    courseOrder,
    moduleTitle,
    moduleOrder,
    lessonOrder,
    level,
  };
}

function extractEbookAcademyMetadata(ebook: { htmlContent?: string | null; sourcePath?: string | null }): EbookAcademyMetadata | null {
  const inferredFromPath = inferEbookAcademyMetadataFromPath(ebook);
  const tag = ebook.htmlContent?.match(new RegExp(`<meta\\s+[^>]*name=["']${ACADEMY_METADATA_NAME}["'][^>]*>`, "i"))?.[0];
  const encoded = tag?.match(/\scontent=["']([^"']+)["']/i)?.[1];
  if (!encoded) return inferredFromPath;
  try {
    const metadata = normalizeEbookAcademyMetadata(JSON.parse(decodeURIComponent(encoded)));
    return metadata?.usage === "course" || metadata?.usage === "both" ? metadata : inferredFromPath ?? metadata;
  } catch {
    return inferredFromPath;
  }
}

function withEbookAcademyMetadata<T extends object & { htmlContent?: string | null; sourcePath?: string | null }>(ebook: T) {
  return { ...ebook, academy: extractEbookAcademyMetadata(ebook) };
}

function withCanonicalPackagedLibraryCategory<T extends object & { sourceId?: string | null; htmlContent?: string | null; sourcePath?: string | null; academy?: EbookAcademyMetadata | null }>(ebook: T) {
  const canonicalCategory = getPackagedEbookLibraryCategory(ebook.sourceId);
  if (!canonicalCategory) return ebook;
  const metadata = ebook.academy ?? extractEbookAcademyMetadata(ebook) ?? { usage: "library" as const };
  return {
    ...ebook,
    academy: {
      ...metadata,
      usage: metadata.usage === "both" ? "both" as const : "library" as const,
      libraryCategory: canonicalCategory,
    },
  };
}

function isEbookVisibleInLibrary(ebook: { sourceId?: string | null; htmlContent?: string | null; sourcePath?: string | null }) {
  if (getPackagedEbookLibraryCategory(ebook.sourceId)) return true;
  return extractEbookAcademyMetadata(ebook)?.usage !== "course";
}

function parseEbookPdfUpload(upload: EbookPdfUpload) {
  const match = upload.dataUrl.match(/^data:application\/pdf;base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) throw new Error("Envie um arquivo PDF válido.");

  const buffer = Buffer.from(match[1].replace(/\s/g, ""), "base64");
  if (!buffer.length) throw new Error("O PDF enviado está vazio.");
  if (buffer.length > MAX_EBOOK_PDF_BYTES || (upload.size ?? 0) > MAX_EBOOK_PDF_BYTES) {
    throw new Error("O PDF deve ter no máximo 25 MB.");
  }
  if (buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("O arquivo enviado não possui assinatura de PDF válida.");
  }

  return buffer;
}

async function normalizeEbookInput(input: EbookInput) {
  const { pdfUpload, ...ebookInput } = input;

  if (!pdfUpload) return ebookInput;

  const buffer = parseEbookPdfUpload(pdfUpload);
  const sourceId = ebookInput.sourceId.trim();
  const filename = sanitizePdfFileName(pdfUpload.originalName || ebookInput.sourceFile || ebookInput.title);
  const academy = extractEbookAcademyMetadata(ebookInput);
  const storageGroup = academy?.usage === "course" || academy?.usage === "both" ? `cursos/${academy.courseSlug || slugifyAcademyCourseTitle(academy.courseTitle || "curso")}` : "avulsos";
  const stored = await storagePut(`ebooks/${storageGroup}/${sourceId}/${filename}`, buffer, "application/pdf");

  return {
    ...ebookInput,
    sourceFile: filename,
    sourcePath: stored.url,
    htmlContent: ebookInput.htmlContent.trim() || createPdfFallbackHtml(ebookInput.title.trim(), filename),
  };
}

async function getPackagedEbookContentMetadataBySource() {
  try {
    const packagedEbooks = await getPackagedEbooks();
    const metadataBySource = new Map<string, EbookContentMetadata>();
    for (const ebook of packagedEbooks) {
      const key = ebookContentLookupKey(ebook);
      if (!key) continue;
      metadataBySource.set(key, {
        contentType: ebook.contentType,
        pdfPath: ebook.pdfPath,
        pdfUrl: ebook.pdfUrl,
      });
    }
    return metadataBySource;
  } catch (error) {
    console.warn("[Ebooks] Failed to enrich database ebooks with packaged PDF metadata:", error);
    return new Map<string, EbookContentMetadata>();
  }
}

function withEbookContentMetadata<T extends object & EbookContentLookupSource>(
  ebook: T,
  packagedMetadataBySource?: Map<string, EbookContentMetadata>,
) {
  const uploadedMetadata = getUploadedPdfMetadata(ebook);
  if (uploadedMetadata) return { ...ebook, ...uploadedMetadata };

  const key = ebookContentLookupKey(ebook);
  const metadata = key ? packagedMetadataBySource?.get(key) : null;
  return metadata ? { ...ebook, ...metadata } : withEbookContentDefaults(ebook);
}

async function withPackagedEbookContentMetadata<T extends object & EbookContentLookupSource & { htmlContent?: string | null }>(ebookRows: T[]) {
  const packagedMetadataBySource = await getPackagedEbookContentMetadataBySource();
  return ebookRows.map(ebook => withCanonicalPackagedLibraryCategory(withEbookAcademyMetadata(withEbookContentMetadata(ebook, packagedMetadataBySource))));
}

function buildAcademyCourseRouteKey(courseSlug: string) {
  return `academia-${courseSlug}`;
}

function buildAcademyCourseId(firstEbookId: number) {
  return ACADEMY_EBOOK_COURSE_ID_OFFSET + firstEbookId;
}

function sortAcademyEbooks<T extends { title: string; createdAt?: Date | string | null; academy: EbookAcademyMetadata | null }>(items: T[]) {
  return [...items].sort((a, b) => {
    const moduleOrderA = a.academy?.moduleOrder ?? 0;
    const moduleOrderB = b.academy?.moduleOrder ?? 0;
    if (moduleOrderA !== moduleOrderB) return moduleOrderA - moduleOrderB;
    const orderA = a.academy?.lessonOrder ?? 0;
    const orderB = b.academy?.lessonOrder ?? 0;
    if (orderA !== orderB) return orderA - orderB;
    return a.title.localeCompare(b.title, "pt-BR");
  });
}

function buildAcademyCoursesFromEbooks(
  ebookRows: Array<typeof ebooks.$inferSelect & EbookContentMetadata & { academy: EbookAcademyMetadata | null }>,
  progressByCourse: Map<number, typeof courseProgress.$inferSelect>,
) {
  const groups = new Map<string, Array<typeof ebooks.$inferSelect & EbookContentMetadata & { academy: EbookAcademyMetadata | null }>>();
  for (const ebook of ebookRows) {
    const academy = ebook.academy;
    if (!academy || academy.usage === "library" || !academy.courseTitle) continue;
    const courseSlug = academy.courseSlug || slugifyAcademyCourseTitle(academy.courseTitle);
    const current = groups.get(courseSlug) ?? [];
    current.push(ebook);
    groups.set(courseSlug, current);
  }

  return Array.from(groups.entries()).map(([courseSlug, items]) => {
    const sorted = sortAcademyEbooks(items);
    const first = sorted[0];
    const academy = first.academy;
    const courseId = buildAcademyCourseId(first.id);
    const progress = progressByCourse.get(courseId);
    return {
      id: courseId,
      routeKey: buildAcademyCourseRouteKey(courseSlug),
      title: academy?.courseTitle || first.title,
      summary: first.summary || `${sorted.length} materiais em PDF organizados em sequência.`,
      category: academy?.courseCategory || "Academia",
      durationMinutes: sorted.length * 20,
      level: academy?.level || "fundamentos",
      ebookId: first.id,
      isPublished: 1,
      createdAt: first.createdAt,
      updatedAt: first.updatedAt,
      progressPercent: progress?.progressPercent ?? 0,
      lastAccessedAt: progress?.lastAccessedAt ?? null,
      ebookCount: sorted.length,
      ebook: first,
      ebooks: sorted,
    };
  }).sort((a, b) => {
    const orderA = a.ebook.academy?.courseOrder && a.ebook.academy.courseOrder > 0 ? a.ebook.academy.courseOrder : Number.MAX_SAFE_INTEGER;
    const orderB = b.ebook.academy?.courseOrder && b.ebook.academy.courseOrder > 0 ? b.ebook.academy.courseOrder : Number.MAX_SAFE_INTEGER;
    if (orderA !== orderB) return orderA - orderB;
    const levelOrder = { fundamentos: 0, pratica: 1, avancado: 2 } as const;
    const levelA = levelOrder[a.level as keyof typeof levelOrder] ?? 3;
    const levelB = levelOrder[b.level as keyof typeof levelOrder] ?? 3;
    if (levelA !== levelB) return levelA - levelB;
    return a.title.localeCompare(b.title, "pt-BR");
  });
}

async function getAcademyEbookCourses(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const [ebookRows, progressRows] = await Promise.all([
    db.select().from(ebooks).where(eq(ebooks.status, "published")).orderBy(desc(ebooks.publishedAt), desc(ebooks.updatedAt)),
    db.select().from(courseProgress).where(eq(courseProgress.userId, userId)),
  ]);
  const enriched = await withPackagedEbookContentMetadata(ebookRows);
  const progressByCourse = new Map(progressRows.map(row => [row.courseId, row]));
  return buildAcademyCoursesFromEbooks(enriched, progressByCourse);
}

async function getAcademyEbookCourseByRouteKey(userId: number, routeKey: string) {
  const academyCourses = await getAcademyEbookCourses(userId);
  return academyCourses.find(course => course.routeKey === routeKey) ?? null;
}

async function getAcademyEbookCourseById(userId: number, courseId: number) {
  const academyCourses = await getAcademyEbookCourses(userId);
  return academyCourses.find(course => course.id === courseId) ?? null;
}

export async function getPublishedEbooks() {
  const db = await getDb();
  if (!db) return getPackagedEbooks();
  const result = await db.select(ebookListFields).from(ebooks).where(eq(ebooks.status, "published")).orderBy(desc(ebooks.publishedAt), desc(ebooks.updatedAt));
  if (!result.length) return getPackagedEbooks();
  const enriched = await withPackagedEbookContentMetadata(result);
  return enriched.filter(isEbookVisibleInLibrary);
}
export async function getPublishedEbook(ebookId: number) {
  const db = await getDb();
  if (!db) return getPackagedEbook(ebookId);
  const result = await db.select().from(ebooks).where(and(eq(ebooks.id, ebookId), eq(ebooks.status, "published"))).limit(1);
  if (!result[0]) return getPackagedEbook(ebookId);
  const [ebook] = await withPackagedEbookContentMetadata([result[0]]);
  return isEbookVisibleInLibrary(ebook) ? ebook : null;
}

export async function getAdminEbooks() {
  const db = await getDb();
  if (!db) return [];
  const result = await db.select(ebookListFields).from(ebooks).orderBy(desc(ebooks.updatedAt));
  return withPackagedEbookContentMetadata(result);
}
export async function getAdminEbook(ebookId: number) {
  const db = await getDb();
  if (!db) return null;
  const result = await db.select().from(ebooks).where(eq(ebooks.id, ebookId)).limit(1);
  if (!result[0]) return null;
  const [ebook] = await withPackagedEbookContentMetadata([result[0]]);
  return ebook;
}
export async function createAdminEbook(input: EbookInput) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const ebookInput = await normalizeEbookInput(input);
  const result = await db.insert(ebooks).values({ ...ebookInput, publishedAt: ebookInput.status === "published" ? new Date() : null });
  return { id: Number(result[0].insertId) };
}
export async function updateAdminEbook(ebookId: number, input: Omit<EbookInput, "createdBy">) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const current = await db.select({ id: ebooks.id }).from(ebooks).where(eq(ebooks.id, ebookId)).limit(1);
  if (!current[0]) throw new Error("E-book não encontrado.");
  const ebookInput = await normalizeEbookInput({ ...input, createdBy: 0 });
  const { createdBy: _createdBy, ...values } = ebookInput;
  await db.update(ebooks).set({ ...values, publishedAt: values.status === "published" ? new Date() : null }).where(eq(ebooks.id, ebookId));
  return { success: true } as const;
}
type CampaignRequestLike = { headers?: { cookie?: string | string[] } };

function readCampaignCookie(request: CampaignRequestLike | undefined, name: string) {
  const raw = request?.headers?.cookie;
  const cookieHeader = Array.isArray(raw) ? raw.join(";") : raw ?? "";
  const entry = cookieHeader.split(";").map(value => value.trim()).find(value => value.startsWith(`${name}=`));
  return entry ? decodeURIComponent(entry.slice(name.length + 1)) : null;
}

export async function createApplication(input: ApplicationInput, request?: CampaignRequestLike) {
  const db = await getDb();
  if (!db) throw new Error("O banco de dados não está disponível no momento.");
  const trackingCode = `PL-${randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase()}`;
  const affiliateSlug = input.affiliateSlug ?? null;
  const hasExplicitAffiliateSlug = input.affiliateSlugProvided === true || Boolean(affiliateSlug);
  let owner = affiliateSlug
    ? await db.select({ userId: memberProfiles.userId, slug: memberProfiles.slug }).from(memberProfiles).where(eq(memberProfiles.slug, affiliateSlug)).limit(1)
    : [];
  if (!owner[0] && !hasExplicitAffiliateSlug) {
    const defaultAffiliate = await resolveDefaultAffiliateProfile();
    if (defaultAffiliate) owner = [defaultAffiliate];
  }
  const visitorId = readCampaignCookie(request, "pl_visitor");
  const sessionId = readCampaignCookie(request, "pl_session");
  const attribution = owner[0] && visitorId && sessionId
    ? await getValidCampaignAttribution(owner[0].userId, visitorId, sessionId)
    : null;
  const result = await db.transaction(async tx => {
    const applicationResult = await tx.insert(applications).values({
      fullName: input.fullName,
      email: input.email,
      whatsapp: input.whatsapp,
      trackingCode,
      affiliateSlug: owner[0]?.slug ?? null,
      ownerUserId: owner[0]?.userId ?? null,
      paymentStatus: "awaiting_payment",
      activationStatus: "not_started",
      offerAmountCents: OFFER_AMOUNT_CENTS,
    });
    const id = Number(applicationResult[0].insertId);
    if (owner[0] && attribution) {
      await recordCampaignConversion({
        campaignId: attribution.campaignId,
        userId: owner[0].userId,
        attributionId: attribution.id,
        visitorId,
        sessionId,
        conversionType: "application",
        entityType: "application",
        entityId: id,
      }, tx);
    }
    return { id };
  });
  return { ...result, trackingCode, paymentAccessToken: createPaymentAccessToken(result.id, trackingCode) };
}

export async function getMemberAffiliateApplications(userId: number) {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select().from(applications).where(eq(applications.ownerUserId, userId)).orderBy(desc(applications.createdAt));
  const receipts = await db.select().from(applicationPaymentReceipts).where(eq(applicationPaymentReceipts.ownerUserId, userId));
  const tokens = await db.select().from(applicationAccessTokens).where(eq(applicationAccessTokens.ownerUserId, userId));
  return rows.map(application => {
    const applicationReceipts = receipts.filter(receipt => receipt.applicationId === application.id).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    const latestReceipt = applicationReceipts[0] ?? null;
    return {
      ...application,
      receiptCount: applicationReceipts.length,
      latestReceiptStatus: latestReceipt?.status ?? null,
      latestReceiptReviewedAt: latestReceipt?.reviewedAt ?? null,
      accessStatus: tokens.filter(token => token.applicationId === application.id).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0]?.status ?? null,
    };
  }).filter(application => application.paymentStatus !== "confirmed" && !shouldHideRejectedApplication(application.paymentStatus, application.latestReceiptStatus, application.latestReceiptReviewedAt));
}

function shouldHideRejectedApplication(paymentStatus: string, latestReceiptStatus: string | null, reviewedAt: Date | null) {
  if (paymentStatus !== "rejected" || latestReceiptStatus !== "rejected" || !reviewedAt) return false;
  return Date.now() - reviewedAt.getTime() >= 48 * 60 * 60 * 1000;
}

export async function getMemberAffiliateApplication(userId: number, applicationId: number) {
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select().from(applications).where(and(eq(applications.id, applicationId), eq(applications.ownerUserId, userId))).limit(1);
  const application = rows[0];
  if (!application) return null;
  const [receipts, tokens] = await Promise.all([
    db.select().from(applicationPaymentReceipts).where(and(eq(applicationPaymentReceipts.applicationId, application.id), eq(applicationPaymentReceipts.ownerUserId, userId))).orderBy(desc(applicationPaymentReceipts.createdAt)),
    db.select().from(applicationAccessTokens).where(and(eq(applicationAccessTokens.applicationId, application.id), eq(applicationAccessTokens.ownerUserId, userId))).orderBy(desc(applicationAccessTokens.createdAt)),
  ]);
  const latestReceipt = receipts[0] ?? null;
  if (shouldHideRejectedApplication(application.paymentStatus, latestReceipt?.status ?? null, latestReceipt?.reviewedAt ?? null)) return null;
  return { application, receipts, activeAccess: tokens.find(token => token.status === "active") ?? null, accessHistory: tokens };
}

export async function getApplicationTracking(inputTrackingCode: string, email: string) {
  const db = await getDb();
  if (!db) return null;
  const trackingCode = inputTrackingCode.trim().toUpperCase();
  const rows = await db.select().from(applications).where(and(eq(applications.trackingCode, trackingCode), eq(applications.email, email.trim().toLowerCase()))).limit(1);
  const application = rows[0];
  if (!application) return null;
  const receiptRows = await db.select().from(applicationPaymentReceipts).where(eq(applicationPaymentReceipts.applicationId, application.id)).orderBy(desc(applicationPaymentReceipts.createdAt)).limit(1);
  const sponsorRows = application.ownerUserId
    ? await db.select({
      name: users.name,
      email: users.email,
      whatsapp: memberProfiles.whatsapp,
    }).from(users).leftJoin(memberProfiles, eq(memberProfiles.userId, users.id)).where(eq(users.id, application.ownerUserId)).limit(1)
    : [];
  const activeTokens = application.paymentStatus === "confirmed"
    ? await db.select().from(applicationAccessTokens).where(and(eq(applicationAccessTokens.applicationId, application.id), eq(applicationAccessTokens.status, "active"))).orderBy(desc(applicationAccessTokens.createdAt)).limit(1)
    : [];
  const activeToken = activeTokens[0] ?? null;
  const contactReferenceDate = receiptRows[0]?.createdAt ?? application.createdAt;
  const canShowSponsorContact = application.paymentStatus !== "confirmed" && hasBusinessHoursElapsed(contactReferenceDate, new Date(), 4);
  const sponsor = sponsorRows[0] ?? null;
  return {
    trackingCode: application.trackingCode,
    paymentAccessToken: createPaymentAccessToken(application.id, application.trackingCode ?? trackingCode),
    createdAt: application.createdAt,
    updatedAt: application.updatedAt,
    offerAmountCents: application.offerAmountCents,
    status: application.status,
    paymentStatus: application.paymentStatus,
    activationStatus: application.activationStatus,
    latestReceiptStatus: receiptRows[0]?.status ?? null,
    sponsorContact: canShowSponsorContact && sponsor ? {
      name: sponsor.name,
      email: sponsor.email,
      whatsapp: sponsor.whatsapp,
    } : null,
    nextAction: application.paymentStatus === "confirmed" ? "personalize" : application.paymentStatus === "rejected" ? "retry_receipt" : application.paymentStatus === "receipt_received" ? "wait_review" : "pay",
    access: activeToken ? {
      publicCode: activeToken.publicCode,
      personalizationUrl: `/personalizar?codigo=${activeToken.publicCode}`,
    } : null,
  };
}

function hasBusinessHoursElapsed(start: Date, end: Date, requiredHours: number) {
  if (end <= start) return false;
  let elapsedMs = 0;
  let cursor = new Date(start);
  while (cursor < end && elapsedMs < requiredHours * 60 * 60 * 1000) {
    const next = new Date(Math.min(cursor.getTime() + 60 * 60 * 1000, end.getTime()));
    const day = cursor.getUTCDay();
    if (day >= 1 && day <= 5) elapsedMs += next.getTime() - cursor.getTime();
    cursor = next;
  }
  return elapsedMs >= requiredHours * 60 * 60 * 1000;
}

export async function getApplicationPaymentPage(trackingCode: string, paymentAccessToken: string): Promise<PublicPaymentPage | null> {
  const normalizedTrackingCode = trackingCode.trim().toUpperCase();
  const claims = verifyPaymentAccessToken(paymentAccessToken, normalizedTrackingCode);
  if (!claims) return null;
  const db = await getDb();
  if (!db) return null;
  const rows = await db.select({
    id: applications.id,
    trackingCode: applications.trackingCode,
    fullName: applications.fullName,
    offerAmountCents: applications.offerAmountCents,
    paymentStatus: applications.paymentStatus,
    activationStatus: applications.activationStatus,
    ownerUserId: applications.ownerUserId,
  }).from(applications).where(and(eq(applications.id, claims.applicationId), eq(applications.trackingCode, normalizedTrackingCode))).limit(1);
  const application = rows[0];
  if (!application) return null;
  const ownerId = application.ownerUserId;
  const [sponsorRows, receivingRows, checkoutLinks, receiptRows] = ownerId ? await Promise.all([
    db.select({ name: users.name }).from(users).where(eq(users.id, ownerId)).limit(1),
    db.select({ holderName: receivingPreferences.holderName, method: receivingPreferences.method, receivingKey: receivingPreferences.receivingKey, instructions: receivingPreferences.instructions, pixType: receivingPreferences.pixType, pixKey: receivingPreferences.pixKey }).from(receivingPreferences).where(eq(receivingPreferences.userId, ownerId)).limit(1),
    db.select({ label: memberPaymentLinks.label, paymentUrl: memberPaymentLinks.paymentUrl }).from(memberPaymentLinks).where(and(eq(memberPaymentLinks.userId, ownerId), eq(memberPaymentLinks.isEnabled, 1))).orderBy(memberPaymentLinks.sortOrder, memberPaymentLinks.id),
    db.select({ status: applicationPaymentReceipts.status }).from(applicationPaymentReceipts).where(eq(applicationPaymentReceipts.applicationId, application.id)).orderBy(desc(applicationPaymentReceipts.createdAt)).limit(1),
  ]) : [[], [], [], []];
  const receiving = receivingRows[0];
  const pixKey = receiving?.pixKey || (receiving?.method === "pix" ? receiving.receivingKey : null);
  return {
    trackingCode: application.trackingCode ?? normalizedTrackingCode,
    buyerName: application.fullName,
    offerAmountCents: application.offerAmountCents,
    paymentStatus: application.paymentStatus,
    activationStatus: application.activationStatus,
    latestReceiptStatus: receiptRows[0]?.status ?? null,
    sponsor: sponsorRows[0]?.name ? { name: sponsorRows[0].name } : null,
    pix: pixKey ? { holderName: receiving?.holderName ?? null, type: receiving?.pixType ?? (receiving?.method === "pix" ? "PIX" : null), key: pixKey, instructions: receiving?.instructions ?? null } : null,
    paymentLinks: checkoutLinks,
  };
}

function parseReceiptDataUrl(input: ApplicationReceiptUpload) {
  const escaped = input.contentType.replace("/", "\\/");
  const match = input.dataUrl.match(new RegExp(`^data:${escaped};base64,([A-Za-z0-9+/=\\s]+)$`));
  if (!match) throw new Error("Arquivo inválido.");
  const buffer = Buffer.from(match[1].replace(/\s/g, ""), "base64");
  if (!buffer.length || buffer.length > 5 * 1024 * 1024) throw new Error("O comprovante deve ter no máximo 5 MB.");
  if (!isSupportedReceiptBuffer(buffer, input.contentType)) throw new Error("Arquivo inválido.");
  return buffer;
}

export function isSupportedReceiptBuffer(buffer: Buffer, contentType: ApplicationReceiptUpload["contentType"]) {
  if (contentType === "image/jpeg") {
    return buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (contentType === "image/png") {
    return buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 && buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
  }
  if (contentType === "image/webp") {
    return buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF" && buffer.subarray(8, 12).toString("ascii") === "WEBP";
  }
  return buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
}

function receiptExtension(contentType: ApplicationReceiptUpload["contentType"]) {
  if (contentType === "image/jpeg") return "jpg";
  if (contentType === "image/png") return "png";
  if (contentType === "image/webp") return "webp";
  return "pdf";
}

function sanitizeOriginalName(name: string | null | undefined) {
  return name?.replace(/[^A-Za-z0-9_. -]/g, "").replace(/\s+/g, " ").trim().slice(0, 255) || null;
}

export async function uploadApplicationPaymentReceipt(input: ApplicationReceiptUpload) {
  const normalizedTrackingCode = input.trackingCode.trim().toUpperCase();
  const claims = verifyPaymentAccessToken(input.paymentAccessToken, normalizedTrackingCode);
  if (!claims) throw new Error("Acesso inválido ou expirado. Abra novamente o acompanhamento do pedido.");
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const rows = await db.select().from(applications).where(and(eq(applications.id, claims.applicationId), eq(applications.trackingCode, normalizedTrackingCode))).limit(1);
  const application = rows[0];
  const ownerUserId = application?.ownerUserId;
  if (!application || !ownerUserId) throw new Error("Pedido não encontrado ou sem responsável definido.");
  assertReceiptUploadAllowed(application.paymentStatus, application.activationStatus);
  const buffer = parseReceiptDataUrl(input);
  const extension = receiptExtension(input.contentType);

  const receipt = await db.transaction(async tx => {
    const recentHour = new Date(Date.now() - 60 * 60 * 1000);
    const recentDay = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [hourRows, dayRows, pendingRows] = await Promise.all([
      tx.select({ count: sql<number>`COUNT(*)` }).from(applicationPaymentReceipts).where(and(eq(applicationPaymentReceipts.applicationId, application.id), gte(applicationPaymentReceipts.createdAt, recentHour))),
      tx.select({ count: sql<number>`COUNT(*)` }).from(applicationPaymentReceipts).where(and(eq(applicationPaymentReceipts.applicationId, application.id), gte(applicationPaymentReceipts.createdAt, recentDay))),
      tx.select({ id: applicationPaymentReceipts.id }).from(applicationPaymentReceipts).where(and(eq(applicationPaymentReceipts.applicationId, application.id), eq(applicationPaymentReceipts.status, "pending"))).limit(1),
    ]);
    if (Number(hourRows[0]?.count ?? 0) >= 3) throw new Error("Limite de comprovantes atingido. Tente novamente mais tarde.");
    if (Number(dayRows[0]?.count ?? 0) >= 10) throw new Error("Limite diário de comprovantes atingido. Tente novamente amanhã.");
    if (pendingRows[0]) throw new Error("Já existe um comprovante aguardando análise.");

    const transition = await tx.update(applications).set({ paymentStatus: "receipt_received", selectedPaymentMethod: "PIX" }).where(and(
      eq(applications.id, application.id),
      or(eq(applications.paymentStatus, "awaiting_payment"), eq(applications.paymentStatus, "rejected")),
      eq(applications.activationStatus, "not_started"),
    ));
    if (Number(transition[0]?.affectedRows ?? 0) !== 1) {
      throw new Error("O estado do pedido mudou; atualize a página antes de enviar outro comprovante.");
    }

    const stored = await storagePut(`payment-receipts/${ownerUserId}/${application.id}/${randomUUID()}.${extension}`, buffer, input.contentType);
    const receiptResult = await tx.insert(applicationPaymentReceipts).values({
      applicationId: application.id,
      ownerUserId,
      storageKey: stored.key,
      fileUrl: stored.url,
      contentType: input.contentType,
      originalName: sanitizeOriginalName(input.originalName),
      fileSize: buffer.length,
      status: "pending",
    });
    await tx.insert(memberNotifications).values({
      userId: ownerUserId,
      type: "payment_receipt_received",
      title: "Novo comprovante recebido",
      message: `Nome: ${application.fullName}\nE-mail: ${application.email}\nWhatsApp: ${application.whatsapp}`,
      entityType: "application",
      entityId: application.id,
    });
    return { id: Number(receiptResult[0].insertId), status: "pending" as const };
  });

  return receipt;
}

export async function getMemberNotifications(userId: number) {
  const db = await getDb();
  if (!db) return { unreadCount: 0, items: [] };
  const items = await db.select().from(memberNotifications).where(eq(memberNotifications.userId, userId)).orderBy(desc(memberNotifications.createdAt)).limit(20);
  return { unreadCount: items.filter(item => !item.readAt).length, items };
}

export async function markMemberNotificationRead(userId: number, notificationId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const rows = await db.select().from(memberNotifications).where(and(eq(memberNotifications.id, notificationId), eq(memberNotifications.userId, userId))).limit(1);
  if (!rows[0]) throw new Error("Notificação não encontrada.");
  await db.update(memberNotifications).set({ readAt: new Date() }).where(eq(memberNotifications.id, notificationId));
  return rows[0];
}

export async function reviewPaymentReceipt(userId: number, input: { applicationId: number; receiptId: number; status: "approved" | "rejected" }, reviewedByUserId = userId) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");

  return db.transaction(async tx => {
    const rows = await tx.select().from(applications).where(and(eq(applications.id, input.applicationId), eq(applications.ownerUserId, userId))).limit(1);
    const application = rows[0];
    if (!application) throw new Error("Pedido não encontrado.");

    const receiptRows = await tx.select().from(applicationPaymentReceipts).where(and(
      eq(applicationPaymentReceipts.id, input.receiptId),
      eq(applicationPaymentReceipts.applicationId, input.applicationId),
      eq(applicationPaymentReceipts.ownerUserId, userId),
      eq(applicationPaymentReceipts.status, "pending"),
    )).limit(1);
    const receipt = receiptRows[0];
    if (!receipt) throw new Error("Comprovante não encontrado ou já analisado.");
    assertReceiptReviewAllowed(receipt.status, application.paymentStatus);

    const receiptUpdate = await tx.update(applicationPaymentReceipts).set({ status: input.status, reviewedAt: new Date(), reviewedBy: reviewedByUserId }).where(and(
      eq(applicationPaymentReceipts.id, input.receiptId),
      eq(applicationPaymentReceipts.status, "pending"),
    ));
    if (Number(receiptUpdate[0]?.affectedRows ?? 0) !== 1) {
      throw new Error("Este comprovante já foi analisado por outra operação.");
    }

    if (input.status === "approved") {
      if (!application.ownerUserId) throw new Error("Pedido sem responsável.");
      const existingTokens = await tx.select().from(applicationAccessTokens).where(and(
        eq(applicationAccessTokens.applicationId, application.id),
        eq(applicationAccessTokens.status, "active"),
      )).orderBy(desc(applicationAccessTokens.createdAt)).limit(1);
      if (!existingTokens[0]) {
        const plainToken = generateReadableAccessToken();
        const publicCode = randomUUID().replace(/-/g, "").slice(0, 16);
        await tx.insert(applicationAccessTokens).values({
          applicationId: application.id,
          ownerUserId: application.ownerUserId,
          publicCode,
          tokenHash: hashAccessToken(plainToken),
          encryptedToken: encryptAccessToken(plainToken),
          status: "active",
          createdBy: reviewedByUserId,
        });
      }
    }

    const applicationUpdate = await tx.update(applications).set({
      paymentStatus: input.status === "approved" ? "confirmed" : "rejected",
      activationStatus: input.status === "approved" ? "access_issued" : "not_started",
      status: input.status === "approved" ? "approved" : "contacted",
    }).where(and(
      eq(applications.id, input.applicationId),
      eq(applications.paymentStatus, "receipt_received"),
    ));
    if (Number(applicationUpdate[0]?.affectedRows ?? 0) !== 1) {
      throw new Error("O estado do pedido mudou; atualize a página antes de concluir a análise.");
    }

    return { success: true } as const;
  });
}
export async function getAdminOverview() {
  const db = await getDb();
  if (!db) return null;
  const [memberRows, academyCourses, resourceRows] = await Promise.all([
    db.select().from(users),
    getAcademyEbookCourses(0),
    db.select({ id: managedContent.id, status: managedContent.status }).from(managedContent).where(resourceLibraryContentFilter()),
  ]);
  const totalResourceCount = resourceRows.length;
  const publishedResourceCount = resourceRows.filter(item => item.status === "published").length;
  return {
    memberCount: memberRows.filter(user => user.role === "user").length,
    publishedCourseCount: academyCourses.length,
    totalResourceCount,
    publishedResourceCount,
  };
}

export async function getAdminContent() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(managedContent).orderBy(desc(managedContent.updatedAt));
}

/** Narrow public Toast reads to their technical records instead of loading every publication. */
export async function getPublicToastContent() {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  return db.select({
    id: managedContent.id,
    kind: managedContent.kind,
    resourceCategory: managedContent.resourceCategory,
    resourceType: managedContent.resourceType,
    status: managedContent.status,
    title: managedContent.title,
    summary: managedContent.summary,
    body: managedContent.body,
  }).from(managedContent).where(and(
    eq(managedContent.kind, "notice"),
    eq(managedContent.resourceCategory, PUBLIC_TOAST_CATEGORY),
    or(eq(managedContent.resourceType, PUBLIC_TOAST_SETTINGS_TYPE), eq(managedContent.resourceType, PUBLIC_TOAST_TEMPLATE_TYPE)),
  )).orderBy(desc(managedContent.updatedAt), desc(managedContent.id));
}

type AdminContentInput = {
  kind: "material" | "article" | "faq" | "notice";
  title: string;
  summary?: string | null;
  body?: string | null;
  resourceUrl?: string | null;
  resourceCategory?: string | null;
  resourceType?: string | null;
  status: "draft" | "published" | "archived";
};

export async function createAdminContent(input: AdminContentInput & { createdBy: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const result = await db.insert(managedContent).values(input);
  return { id: Number(result[0].insertId) };
}

export async function updateAdminContent(contentId: number, input: AdminContentInput) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.update(managedContent).set(input).where(eq(managedContent.id, contentId));
  return { success: true } as const;
}

export async function updateAdminContentStatus(contentId: number, status: "draft" | "published" | "archived") {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  await db.update(managedContent).set({ status }).where(eq(managedContent.id, contentId));
  return { success: true } as const;
}

export async function getAdminTickets() {
  const db = await getDb();
  if (!db) return [];
  const retentionLimit = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  await db.delete(supportTickets).where(and(eq(supportTickets.status, "closed"), lte(supportTickets.updatedAt, retentionLimit)));
  return db.select().from(supportTickets).orderBy(desc(supportTickets.updatedAt));
}

export async function updateAdminTicket(ticketId: number, input: { status?: "open" | "answered" | "closed" | "auto"; adminResponse?: string | null }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const response = input.adminResponse?.trim() || null;
  const rows = await db.select().from(supportTickets).where(eq(supportTickets.id, ticketId)).limit(1);
  const ticket = rows[0];
  if (!ticket) throw new Error("Ticket não encontrado.");
  const nextStatus = input.status === "closed" || ticket.status === "closed" ? "closed" : response ? "answered" : "open";
  await db.update(supportTickets).set({ status: nextStatus, adminResponse: response }).where(eq(supportTickets.id, ticketId));
  const shouldNotifyMember = Boolean(response) && (ticket.status !== "answered" || ticket.adminResponse !== response);
  if (shouldNotifyMember) {
    await db.insert(memberNotifications).values({
      userId: ticket.userId,
      type: "support_ticket_answered",
      title: "Resposta da administração",
      message: `A administração respondeu seu ticket: ${ticket.subject}`,
      entityType: "support_ticket",
      entityId: ticket.id,
    });
  }
  return { success: true } as const;
}

export async function deleteAdminTicket(ticketId: number) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const rows = await db.select({ id: supportTickets.id }).from(supportTickets).where(eq(supportTickets.id, ticketId)).limit(1);
  if (!rows[0]) throw new Error("Ticket não encontrado.");
  await db.delete(supportTickets).where(eq(supportTickets.id, ticketId));
  return { success: true } as const;
}

const contactStatuses = ["new", "contacted", "qualified", "archived"] as const;
type ContactStatus = typeof contactStatuses[number];

async function recordMemberActivity(userId: number, type: "contact_created" | "contact_updated" | "invitation_prepared" | "invitation_cancelled", entityType: string, entityId: number | null, description: string, executor?: DbExecutor) {
  const db = executor ?? await getDb();
  if (!db) return;
  await db.insert(memberActivities).values({ userId, type, entityType, entityId, description });
}

export async function getMemberContacts(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(memberContacts).where(eq(memberContacts.userId, userId)).orderBy(desc(memberContacts.updatedAt));
}

export async function createMemberContact(userId: number, input: { campaignId?: number | null; name: string; email: string; whatsapp?: string | null; source: string; consentNote?: string | null }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const campaignId = input.campaignId ?? null;
  const normalizedEmail = input.email.trim().toLowerCase();
  return db.transaction(async tx => {
    if (campaignId !== null) {
      const campaign = await tx.select({ id: campaignLinks.id }).from(campaignLinks).where(and(eq(campaignLinks.id, campaignId), eq(campaignLinks.userId, userId))).limit(1);
      if (!campaign[0]) throw new Error("Campanha não encontrada para esta conta.");
    }
    const duplicateWhere = campaignId === null
      ? and(eq(memberContacts.userId, userId), isNull(memberContacts.campaignId), eq(memberContacts.email, normalizedEmail))
      : and(eq(memberContacts.userId, userId), eq(memberContacts.campaignId, campaignId), eq(memberContacts.email, normalizedEmail));
    const existing = await tx.select({ id: memberContacts.id }).from(memberContacts).where(duplicateWhere).limit(1);
    if (existing[0]) return { id: existing[0].id, created: false } as const;

    const result = await tx.insert(memberContacts).values({ userId, campaignId, name: input.name, email: normalizedEmail, whatsapp: input.whatsapp ?? null, source: input.source, consentNote: input.consentNote ?? null, captureType: campaignId !== null ? "campaign" : "manual" });
    const id = Number(result[0].insertId);
    if (campaignId !== null) {
      await tx.update(campaignLinks).set({ leads: sql`${campaignLinks.leads} + 1` }).where(eq(campaignLinks.id, campaignId));
      await recordCampaignConversion({ campaignId, userId, conversionType: "lead", entityType: "memberContact", entityId: id, captureMode: "manual" }, tx);
    }
    await recordMemberActivity(userId, "contact_created", "contact", id, `Contato consentido registrado: ${input.name}.`, tx);
    return { id, created: true } as const;
  });
}

export async function updateMemberContact(userId: number, contactId: number, input: { status: ContactStatus; source?: string }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const owned = await db.select({ id: memberContacts.id }).from(memberContacts).where(and(eq(memberContacts.id, contactId), eq(memberContacts.userId, userId))).limit(1);
  if (!owned[0]) throw new Error("Contato não encontrado para esta conta.");
  await db.update(memberContacts).set({ status: input.status, ...(input.source ? { source: input.source } : {}) }).where(eq(memberContacts.id, contactId));
  await recordMemberActivity(userId, "contact_updated", "contact", contactId, `Contato atualizado para o status ${input.status}.`);
  return { success: true } as const;
}

export async function getMemberInvitations(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(memberInvitations).where(eq(memberInvitations.userId, userId)).orderBy(desc(memberInvitations.createdAt));
}

export async function createMemberInvitation(userId: number, input: { contactId?: number | null; channel: "link" | "email" | "whatsapp"; message?: string | null }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  if (input.contactId) {
    const contact = await db.select({ id: memberContacts.id }).from(memberContacts).where(and(eq(memberContacts.id, input.contactId), eq(memberContacts.userId, userId))).limit(1);
    if (!contact[0]) throw new Error("Contato não encontrado para esta conta.");
  }
  const result = await db.insert(memberInvitations).values({ userId, contactId: input.contactId ?? null, channel: input.channel, message: input.message ?? null });
  const id = Number(result[0].insertId);
  await recordMemberActivity(userId, "invitation_prepared", "invitation", id, "Convite preparado manualmente; nenhum envio externo foi realizado.");
  return { id };
}

export async function getMemberActivities(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(memberActivities).where(eq(memberActivities.userId, userId)).orderBy(desc(memberActivities.createdAt)).limit(30);
}

export async function getAdminActivities() {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(memberActivities).orderBy(desc(memberActivities.createdAt)).limit(80);
}


export async function getAdminInvitations() {
  const db = await getDb();
  if (!db) return [];
  return db.select({
    id: memberInvitations.id,
    userId: memberInvitations.userId,
    contactId: memberInvitations.contactId,
    channel: memberInvitations.channel,
    message: memberInvitations.message,
    status: memberInvitations.status,
    createdAt: memberInvitations.createdAt,
    memberName: users.name,
    memberEmail: users.email,
    contactName: memberContacts.name,
    contactEmail: memberContacts.email,
  }).from(memberInvitations)
    .leftJoin(users, eq(memberInvitations.userId, users.id))
    .leftJoin(memberContacts, eq(memberInvitations.contactId, memberContacts.id))
    .orderBy(desc(memberInvitations.createdAt));
}

export async function updateAdminInvitation(invitationId: number, status: "prepared" | "cancelled") {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const invitation = await db.select().from(memberInvitations).where(eq(memberInvitations.id, invitationId)).limit(1);
  if (!invitation[0]) throw new Error("Preparação de comunicação não encontrada.");
  await db.update(memberInvitations).set({ status }).where(eq(memberInvitations.id, invitationId));
  await recordMemberActivity(invitation[0].userId, status === "cancelled" ? "invitation_cancelled" : "invitation_prepared", "invitation", invitationId, "Administração atualizou o preparo de comunicação para " + status + ".");
  return { success: true };
}

export async function getMemberTestimonials(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(memberTestimonials).where(eq(memberTestimonials.userId, userId)).orderBy(desc(memberTestimonials.updatedAt));
}

export type AdminTestimonialImportItem = {
  nome: string;
  texto: string;
  avaliacao?: number | null;
  cargo_ou_contexto?: string | null;
  imagem?: string | null;
  status?: "ativo" | "rascunho" | "arquivado" | "approved" | "pending" | "archived" | null;
  ordem?: number | null;
};

type AdminTestimonialExportItem = {
  nome: string;
  texto: string;
  avaliacao: number;
  cargo_ou_contexto: string;
  imagem: string;
  status: "ativo" | "rascunho" | "arquivado";
  ordem: number;
};

function normalizeImportedTestimonialStatus(status: AdminTestimonialImportItem["status"]): "approved" | "pending" | "archived" {
  if (status === "rascunho" || status === "pending") return "pending";
  if (status === "arquivado" || status === "archived") return "archived";
  return "approved";
}

function exportStatus(status: string): "ativo" | "rascunho" | "arquivado" {
  if (status === "pending" || status === "rejected") return "rascunho";
  if (status === "archived") return "arquivado";
  return "ativo";
}

const IMPORTED_TESTIMONIAL_META_PREFIX = "[[codigo-lucrativo-imported-testimonial:";
const IMPORTED_TESTIMONIAL_META_SUFFIX = "]]";

type ImportedTestimonialMeta = {
  hash: string;
  name: string;
  context: string;
  image: string;
};

function testimonialImportHash(name: string, content: string) {
  return createHash("sha256").update(`${name.trim().toLowerCase()}|${content.trim().toLowerCase()}`).digest("hex").slice(0, 16);
}

function encodeImportedTestimonialMeta(meta: ImportedTestimonialMeta, note = "") {
  const payload = Buffer.from(JSON.stringify(meta), "utf8").toString("base64url");
  return `${IMPORTED_TESTIMONIAL_META_PREFIX}${payload}${IMPORTED_TESTIMONIAL_META_SUFFIX}${note ? `\n${note}` : ""}`;
}

function parseImportedTestimonialMeta(adminNote: string | null | undefined) {
  const value = adminNote ?? "";
  if (!value.startsWith(IMPORTED_TESTIMONIAL_META_PREFIX)) return { meta: null as ImportedTestimonialMeta | null, note: value };
  const end = value.indexOf(IMPORTED_TESTIMONIAL_META_SUFFIX, IMPORTED_TESTIMONIAL_META_PREFIX.length);
  if (end < 0) return { meta: null as ImportedTestimonialMeta | null, note: value };
  const encoded = value.slice(IMPORTED_TESTIMONIAL_META_PREFIX.length, end);
  const note = value.slice(end + IMPORTED_TESTIMONIAL_META_SUFFIX.length).replace(/^\n/, "");
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<ImportedTestimonialMeta>;
    if (!parsed.hash || !parsed.name) return { meta: null as ImportedTestimonialMeta | null, note };
    return { meta: { hash: String(parsed.hash), name: String(parsed.name), context: String(parsed.context ?? ""), image: String(parsed.image ?? "") }, note };
  } catch {
    return { meta: null as ImportedTestimonialMeta | null, note };
  }
}

function createImportedTestimonialAdminNote(adminUserId: number, item: AdminTestimonialImportItem) {
  const name = item.nome.trim();
  const content = item.texto.trim();
  const meta: ImportedTestimonialMeta = {
    hash: testimonialImportHash(name, content),
    name,
    context: item.cargo_ou_contexto?.trim() || "",
    image: item.imagem?.trim() || "",
  };
  return encodeImportedTestimonialMeta(meta, `Importado por JSON no painel administrativo. Admin ID: ${adminUserId}.`);
}

function mergeImportedTestimonialAdminNote(currentNote: string | null | undefined, nextNote: string | null | undefined) {
  const { meta } = parseImportedTestimonialMeta(currentNote);
  if (!meta) return nextNote ?? null;
  const { meta: nextMeta } = parseImportedTestimonialMeta(nextNote);
  if (nextMeta) return nextNote ?? null;
  return encodeImportedTestimonialMeta(meta, nextNote ?? "");
}

export async function createMemberTestimonial(userId: number, input: { content: string; rating: number }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const result = await db.insert(memberTestimonials).values({ userId, content: input.content, rating: input.rating, authorConfirmed: 1, status: "pending" });
  return { id: Number(result[0].insertId) };
}

export async function getAdminTestimonials() {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.select({
    id: memberTestimonials.id,
    userId: memberTestimonials.userId,
    content: memberTestimonials.content,
    rating: memberTestimonials.rating,
    authorConfirmed: memberTestimonials.authorConfirmed,
    status: memberTestimonials.status,
    adminNote: memberTestimonials.adminNote,
    createdAt: memberTestimonials.createdAt,
    updatedAt: memberTestimonials.updatedAt,
    memberName: users.name,
    memberEmail: users.email,
    photoUrl: memberProfiles.photoUrl,
    context: memberProfiles.city,
  }).from(memberTestimonials)
    .leftJoin(users, eq(memberTestimonials.userId, users.id))
    .leftJoin(memberProfiles, eq(memberTestimonials.userId, memberProfiles.userId))
    .orderBy(desc(memberTestimonials.updatedAt));
  return rows.map(item => {
    const { meta, note } = parseImportedTestimonialMeta(item.adminNote);
    return {
      ...item,
      adminNote: note || null,
      memberName: meta?.name || item.memberName,
      memberEmail: meta ? null : item.memberEmail,
      photoUrl: meta?.image || item.photoUrl,
      context: meta?.context || item.context,
    };
  });
}

export async function updateAdminTestimonial(testimonialId: number, input: { status: "pending" | "approved" | "rejected" | "archived"; adminNote?: string | null }) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const testimonial = await db.select({ id: memberTestimonials.id, adminNote: memberTestimonials.adminNote }).from(memberTestimonials).where(eq(memberTestimonials.id, testimonialId)).limit(1);
  if (!testimonial[0]) throw new Error("Relato não encontrado.");
  await db.update(memberTestimonials).set({ status: input.status, adminNote: mergeImportedTestimonialAdminNote(testimonial[0].adminNote, input.adminNote ?? null) }).where(eq(memberTestimonials.id, testimonialId));
  return { success: true } as const;
}

export async function exportAdminTestimonialsJson(adminUserId: number) {
  const rows = await getAdminTestimonials();
  const depoimentos: AdminTestimonialExportItem[] = rows.map((item, index) => ({
    nome: item.memberName || "Membro do Código Lucrativo",
    texto: item.content,
    avaliacao: Math.min(5, Math.max(1, Number(item.rating ?? 5))),
    cargo_ou_contexto: item.context ?? "",
    imagem: item.photoUrl ?? "",
    status: exportStatus(item.status),
    ordem: index + 1,
  }));
  console.info("[AdminTestimonials] export", { adminUserId, count: depoimentos.length });
  return { depoimentos };
}

export async function importAdminTestimonialsJson(adminUserId: number, items: AdminTestimonialImportItem[], replaceAll: boolean) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  if (!items.length) throw new Error("Nenhum agradecimento válido foi informado.");
  const normalized = items.map((item, index) => ({ ...item, nome: item.nome.trim(), texto: item.texto.trim(), ordem: item.ordem ?? index + 1 })).filter(item => item.nome && item.texto);
  if (!normalized.length) throw new Error("Nenhum agradecimento válido foi informado.");
  normalized.sort((a, b) => Number(a.ordem ?? 0) - Number(b.ordem ?? 0));
  if (replaceAll) await db.delete(memberTestimonials);
  let imported = 0;
  let skipped = 0;
  for (const item of normalized) {
    const hash = testimonialImportHash(item.nome, item.texto);
    const duplicateRows = await db.select({ id: memberTestimonials.id, adminNote: memberTestimonials.adminNote, memberName: users.name }).from(memberTestimonials)
      .leftJoin(users, eq(memberTestimonials.userId, users.id))
      .where(eq(memberTestimonials.content, item.texto))
      .limit(50);
    const hasDuplicate = duplicateRows.some(row => {
      const { meta } = parseImportedTestimonialMeta(row.adminNote);
      return meta?.hash === hash || (row.memberName?.trim().toLowerCase() === item.nome.trim().toLowerCase());
    });
    if (hasDuplicate) { skipped += 1; continue; }
    await db.insert(memberTestimonials).values({
      userId: adminUserId,
      content: item.texto,
      rating: Math.min(5, Math.max(1, Number(item.avaliacao ?? 5) || 5)),
      authorConfirmed: 1,
      status: normalizeImportedTestimonialStatus(item.status),
      adminNote: createImportedTestimonialAdminNote(adminUserId, item),
    });
    imported += 1;
  }
  console.info("[AdminTestimonials] import", { adminUserId, received: items.length, imported, skipped, replaceAll });
  return { created: imported, skippedDuplicates: skipped, total: items.length };
}

export async function deleteAllAdminTestimonials(adminUserId: number, confirmation: string) {
  if (confirmation !== "DELETAR AGRADECIMENTOS") throw new Error("Confirmação inválida para excluir agradecimentos.");
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const backup = await exportAdminTestimonialsJson(adminUserId);
  const deleted = backup.depoimentos.length;
  await db.delete(memberTestimonials);
  console.info("[AdminTestimonials] delete_all", { adminUserId, deleted });
  return { deleted, backup };
}


function hashAccessToken(token: string) {
  const salt = randomUUID();
  const digest = scryptSync(token, salt, 64).toString("hex");
  return `scrypt$${salt}$${digest}`;
}

function accessTokenEncryptionKey() {
  const secret = ENV.cookieSecret || process.env.JWT_SECRET || "pagina-lucrativa-local-access-token-key";
  return createHash("sha256").update(secret).digest();
}

function encryptAccessToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", accessTokenEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

function generateReadableAccessToken() {
  return randomBytes(6).toString("base64url").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

function slugFromName(name: string, userId: number) {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 72) || "membro";
  return `${base}-${userId}`.slice(0, 96);
}

export async function getApplicationPersonalizationAccess(publicCode: string) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");
  const tokenRows = await db.select().from(applicationAccessTokens).where(and(eq(applicationAccessTokens.publicCode, publicCode), eq(applicationAccessTokens.status, "active"))).limit(1);
  const token = tokenRows[0];
  if (!token) return null;
  const applicationRows = await db.select({
    id: applications.id,
    fullName: applications.fullName,
    email: applications.email,
    paymentStatus: applications.paymentStatus,
    activationStatus: applications.activationStatus,
  }).from(applications).where(and(eq(applications.id, token.applicationId), eq(applications.paymentStatus, "confirmed"))).limit(1);
  const application = applicationRows[0];
  if (!application) return null;
  return {
    publicCode,
    fullName: application.fullName,
    email: application.email,
    activationStatus: application.activationStatus,
  };
}

export async function completeApplicationPersonalization(input: ApplicationPersonalizationInput) {
  const db = await getDb();
  if (!db) throw new Error("Banco de dados indisponível.");

  return db.transaction(async tx => {
    const tokenRows = await tx.select().from(applicationAccessTokens).where(and(
      eq(applicationAccessTokens.publicCode, input.publicCode),
      eq(applicationAccessTokens.status, "active"),
    )).limit(1);
    const token = tokenRows[0];
    if (!token) throw new Error("Acesso inválido ou expirado.");

    const applicationRows = await tx.select().from(applications).where(and(
      eq(applications.id, token.applicationId),
      eq(applications.paymentStatus, "confirmed"),
      or(eq(applications.activationStatus, "access_issued"), eq(applications.activationStatus, "personalization_started")),
    )).limit(1);
    const application = applicationRows[0];
    if (!application?.ownerUserId) throw new Error("Pedido não encontrado ou ainda não aprovado.");

    const normalizedEmail = application.email.trim().toLowerCase();
    const openId = `application:${token.publicCode}`;
    const existingUsers = await tx.select({ id: users.id, openId: users.openId, email: users.email }).from(users).where(eq(users.email, normalizedEmail)).limit(1);
    const existingUser = existingUsers[0] ?? null;
    if (existingUser && existingUser.openId !== openId) throw new Error("Já existe uma conta com este e-mail. Use outro e-mail ou solicite suporte.");
    let userId = existingUser?.id ?? 0;
    const normalizedName = input.name.trim();
    if (userId) {
      await tx.update(users).set({ name: normalizedName, email: normalizedEmail, passwordHash: hashPassword(input.password), loginMethod: "password", lastSignedIn: new Date() }).where(eq(users.id, userId));
    } else {
      const result = await tx.insert(users).values({ openId, name: normalizedName, email: normalizedEmail, passwordHash: hashPassword(input.password), loginMethod: "password", role: "user" });
      userId = Number(result[0].insertId);
    }

    const existingReferralRows = await tx.select().from(referralLinks).where(eq(referralLinks.referredUserId, userId)).limit(1);
    const existingReferral = existingReferralRows[0] ?? null;
    assertSponsorImmutable(existingReferral?.sponsorId, application.ownerUserId);

    const slug = slugFromName(normalizedName, userId);
    await tx.insert(memberProfiles).values({
      userId,
      slug,
      whatsapp: input.whatsapp,
      facebookUrl: cleanOptional(input.facebookUrl),
      instagramUrl: cleanOptional(input.instagramUrl),
    }).onDuplicateKeyUpdate({ set: {
      slug,
      whatsapp: input.whatsapp,
      facebookUrl: cleanOptional(input.facebookUrl),
      instagramUrl: cleanOptional(input.instagramUrl),
    } });
    await tx.insert(userSecurityRecovery).values({
      userId,
      securityQuestion: input.securityQuestion.trim(),
      securityAnswerHash: hashSecurityAnswer(input.securityAnswer),
    }).onDuplicateKeyUpdate({ set: {
      securityQuestion: input.securityQuestion.trim(),
      securityAnswerHash: hashSecurityAnswer(input.securityAnswer),
      updatedAt: new Date(),
    } });

    if (existingReferral) {
      await tx.update(referralLinks).set({ status: "active" }).where(eq(referralLinks.id, existingReferral.id));
    } else {
      await tx.insert(referralLinks).values({ sponsorId: application.ownerUserId, referredUserId: userId, status: "active" });
    }

    const tokenUpdate = await tx.update(applicationAccessTokens).set({ status: "used", usedAt: new Date() }).where(and(
      eq(applicationAccessTokens.id, token.id),
      eq(applicationAccessTokens.status, "active"),
    ));
    if (Number(tokenUpdate[0]?.affectedRows ?? 0) !== 1) {
      throw new Error("Este acesso já foi utilizado; solicite um novo acesso se necessário.");
    }

    const applicationUpdate = await tx.update(applications).set({ activationStatus: "member_activated", status: "approved" }).where(and(
      eq(applications.id, application.id),
      eq(applications.paymentStatus, "confirmed"),
      or(eq(applications.activationStatus, "access_issued"), eq(applications.activationStatus, "personalization_started")),
    ));
    if (Number(applicationUpdate[0]?.affectedRows ?? 0) !== 1) {
      throw new Error("O estado do pedido mudou; atualize a página antes de concluir a ativação.");
    }

    return { success: true, email: normalizedEmail, slug } as const;
  });
}
