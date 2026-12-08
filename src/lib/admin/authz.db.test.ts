// Every admin domain function, called by a normal user or an unknown actor, must refuse and write nothing.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listAudit } from "@/lib/admin/audit-read";
import { loadAnalytics } from "@/lib/admin/analytics";
import { fundUser, getUserFinancials, listUserHistory, resetDemo } from "@/lib/admin/funding";
import { sendNotification, sendPasswordReset, sendUserEmail } from "@/lib/admin/notify";
import { liftRestriction, restrictUser } from "@/lib/admin/restrictions";
import { changeEmail, getUserDetail, listUsers, setVerification, updateProfile } from "@/lib/admin/users";
import { clearUserAddress, listAddressSlots } from "@/lib/admin/wallets";
import { adminSetCardFrozen, approveCard, declineCard, listCardQueue, pendingCardCount } from "@/lib/cards";
import { closePositionEarly, listEarnPositions, listEarnProducts, saveEarnProduct } from "@/lib/earn/admin";
import { recordCopyResult } from "@/lib/earn/copy";
import { approveKyc, listKycQueue, pendingKycCount, rejectKyc } from "@/lib/kyc/review";
import { NotAdminError } from "@/lib/ledger/errors";
import { listPlansAdmin, listSubscriptions, setReferralRate, updatePlan } from "@/lib/plans/admin";
import { closeIdea, listSignalPlansAdmin, publishIdea, saveSignalPlan } from "@/lib/signals/admin";
import { listConnectedWallets } from "@/lib/wallets/connected";
import { listInstrumentPrices, listPriceChanges, listStockPrices, loadMarketPrices, setInstrumentPrice, setStockPrice } from "@/lib/markets/admin-prices";
import { listBankDetails, saveBankDetail } from "@/lib/transfers/bank-details";
import { approveWithdrawal, confirmDeposit, declineDeposit, declineWithdrawal } from "@/lib/transfers/decide";
import { listQueue, pendingCounts } from "@/lib/transfers/queue";
import { closeTradeAtLivePrice, closeTradeAtPrice, closeTradeWithResult, listTradeQueue, openTradeCount } from "@/lib/trades/admin";
import { setDepositAddress } from "@/lib/wallets/deposit-address";
import { db, resetDb } from "@/test/db";
import { createFakeFeed } from "@/test/fake-feed";
import { createUser, seedTestAssets } from "@/test/fixtures";

let target: string;
let normal: string;
beforeEach(async () => {
  await resetDb();
  await seedTestAssets();
  target = (await createUser()).user.id;
  normal = (await createUser()).user.id;
});

afterEach(() => vi.unstubAllEnvs());

// The Simulation mode functions: they check the administrator before they check the mode, so they refuse a normal user in both modes.
const simulationCalls = (actorId: string): Record<string, () => Promise<unknown>> => ({
  closeTradeAtPrice: () => closeTradeAtPrice(db, { actorId, tradeId: "t", price: "1", reason: "x" }),
  setInstrumentPrice: () => setInstrumentPrice(db, { actorId, symbol: "BTC", price: "1", reason: "x" }),
  loadMarketPrices: () => loadMarketPrices(db, createFakeFeed(), { actorId, reason: "x" }),
  listInstrumentPrices: () => listInstrumentPrices(db, actorId),
  listPriceChanges: () => listPriceChanges(db, actorId),
  setStockPrice: () => setStockPrice(db, { actorId, symbol: "AAPL", price: "1", reason: "x" }),
  listStockPrices: () => listStockPrices(db, actorId),
});

it("refuses a normal user and an unknown actor on every admin function and writes nothing", async () => {
  const calls = (actorId: string): Record<string, () => Promise<unknown>> => ({
    listUsers: () => listUsers(db, actorId),
    getUserDetail: () => getUserDetail(db, actorId, target),
    updateProfile: () => updateProfile(db, { actorId, userId: target, firstName: "A", lastName: "B", country: "GB", phone: "+442071234567" }),
    setVerification: () => setVerification(db, { actorId, userId: target, status: "VERIFIED", reason: "x" }),
    changeEmail: () => changeEmail(db, { actorId, userId: target, email: "x@example.com" }, async () => {}),
    restrictUser: () => restrictUser(db, { actorId, userId: target, kind: "SUSPENDED", reason: "x" }),
    liftRestriction: () => liftRestriction(db, { actorId, userId: target, kind: "SUSPENDED", reason: "x" }),
    fundUser: () => fundUser(db, { actorId, userId: target, mode: "REAL", symbol: "USD", action: "ADD", amount: "1", reason: "x" }),
    resetDemo: () => resetDemo(db, { actorId, userId: target, reason: "x" }),
    getUserFinancials: () => getUserFinancials(db, actorId, target),
    listUserHistory: () => listUserHistory(db, actorId, target, "REAL"),
    listAddressSlots: () => listAddressSlots(db, actorId, { mode: "REAL" }),
    clearUserAddress: () => clearUserAddress(db, { actorId, userId: target, symbol: "ETH", network: "ERC20", mode: "REAL" }),
    setDepositAddress: () => setDepositAddress(db, { actorId, symbol: "ETH", network: "ERC20", mode: "REAL", address: "0x" + "a".repeat(40) }),
    saveBankDetail: () => saveBankDetail(db, { actorId, country: "DE", recipientName: "R", recipientAddress: "A", accountNumber: "1", routingNumber: "2", bankName: "B", enabled: true }),
    listBankDetails: () => listBankDetails(db, actorId),
    confirmDeposit: () => confirmDeposit(db, { actorId, transferId: "t", receivedAmount: "1" }),
    declineDeposit: () => declineDeposit(db, { actorId, transferId: "t", reason: "x" }),
    approveWithdrawal: () => approveWithdrawal(db, { actorId, transferId: "t" }),
    declineWithdrawal: () => declineWithdrawal(db, { actorId, transferId: "t", reason: "x" }),
    listQueue: () => listQueue(db, actorId, "DEPOSIT"),
    pendingCounts: () => pendingCounts(db, actorId),
    closeTradeAtLivePrice: () => closeTradeAtLivePrice(db, createFakeFeed(), { actorId, tradeId: "t" }),
    closeTradeWithResult: () => closeTradeWithResult(db, { actorId, tradeId: "t", pnl: "1", reason: "x" }),
    ...simulationCalls(actorId),
    listTradeQueue: () => listTradeQueue(db, actorId),
    openTradeCount: () => openTradeCount(db, actorId),
    sendNotification: () => sendNotification(db, { actorId, userId: target, title: "t", body: "b", popup: true }),
    sendUserEmail: () => sendUserEmail(db, { actorId, userId: target, subject: "s", body: "b" }, async () => {}),
    sendPasswordReset: () => sendPasswordReset(db, { actorId, userId: target }, async () => {}),
    listAudit: () => listAudit(db, actorId),
    loadAnalytics: () => loadAnalytics(db, actorId),
    listKycQueue: () => listKycQueue(db, actorId),
    pendingKycCount: () => pendingKycCount(db, actorId),
    approveKyc: () => approveKyc(db, { actorId, submissionId: "k" }),
    rejectKyc: () => rejectKyc(db, { actorId, submissionId: "k", reason: "x" }),
    listCardQueue: () => listCardQueue(db, actorId),
    pendingCardCount: () => pendingCardCount(db, actorId),
    approveCard: () => approveCard(db, { actorId, cardId: "c" }),
    declineCard: () => declineCard(db, { actorId, cardId: "c", reason: "x" }),
    adminSetCardFrozen: () => adminSetCardFrozen(db, { actorId, cardId: "c", frozen: true, reason: "x" }),
    listPlansAdmin: () => listPlansAdmin(db, actorId),
    updatePlan: () => updatePlan(db, { actorId, plan: "PRIME", name: "Prime", priceUsd: "1", durationDays: "30", features: [], enabled: true }),
    setReferralRate: () => setReferralRate(db, { actorId, pct: "1" }),
    listSubscriptions: () => listSubscriptions(db, actorId),
    listSignalPlansAdmin: () => listSignalPlansAdmin(db, actorId),
    saveSignalPlan: () => saveSignalPlan(db, { actorId, name: "S", description: "", priceUsd: "1", durationDays: "7", strength: "50", enabled: true }),
    publishIdea: () => publishIdea(db, { actorId, planId: "p", symbol: "BTC", direction: "BUY", leverage: "5", durationSeconds: "120", note: "", activeHours: "1" }),
    closeIdea: () => closeIdea(db, { actorId, ideaId: "i" }),
    listConnectedWallets: () => listConnectedWallets(db, actorId, target),
    listEarnProducts: () => listEarnProducts(db, actorId),
    saveEarnProduct: () => saveEarnProduct(db, {
      actorId, kind: "STAKE", name: "P", description: "", assetSymbol: "BTC", roiPct: "1", termDays: "7", cycle: "DAILY", minAmount: "1", maxAmount: "", enabled: true, sortOrder: "",
    }),
    saveEarnProductImage: () => saveEarnProduct(db, {
      actorId, kind: "REAL_ESTATE", name: "P", description: "", assetSymbol: "USD", roiPct: "1", termDays: "7", cycle: "DAILY", minAmount: "1", maxAmount: "", enabled: true, sortOrder: "", totalUnits: "5",
      image: { name: "p.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]) },
    }),
    listEarnPositions: () => listEarnPositions(db, actorId),
    closePositionEarly: () => closePositionEarly(db, { actorId, positionId: "p", reason: "x" }),
    recordCopyResult: () => recordCopyResult(db, { actorId, productId: "p", percent: "5", reason: "x" }),
  });
  for (const actorId of [normal, "ghost"]) {
    for (const [name, call] of Object.entries(calls(actorId))) {
      await expect(call(), `${name} as ${actorId}`).rejects.toThrow(NotAdminError);
    }
  }
  expect(await db.auditLog.count()).toBe(0);
  expect(await db.ledgerEntry.count()).toBe(0);
  expect(await db.notification.count()).toBe(0);
  expect(await db.userRestriction.count()).toBe(0);
  expect(await db.depositAddress.count()).toBe(0);
  expect(await db.bankDetail.count()).toBe(0);
  expect(await db.trade.count()).toBe(0);
  expect(await db.instrumentPriceChange.count()).toBe(0);
  expect(await db.kycSubmission.count()).toBe(0);
  expect(await db.card.count()).toBe(0);
  expect(await db.earnProduct.count()).toBe(0);
  expect(await db.earnImage.count()).toBe(0);
  expect(await db.copyResult.count()).toBe(0);
  expect(await db.signalPlan.count()).toBe(0);
  expect(await db.tradeIdea.count()).toBe(0);
  expect((await db.subscriptionPlan.findUniqueOrThrow({ where: { plan: "PRIME" } })).priceUsd.toFixed()).toBe("49");
  expect((await db.platformSetting.findUniqueOrThrow({ where: { key: "referral.commissionPct" } })).value).toBe("10");
  expect((await db.user.findUniqueOrThrow({ where: { id: target } })).email).toContain("@example.com");
});

it("refuses non-admins on the simulation functions with the switch on", async () => {
  vi.stubEnv("SIMULATION_MODE", "true");
  for (const actorId of [normal, "ghost"]) {
    for (const [name, call] of Object.entries(simulationCalls(actorId))) {
      await expect(call(), `${name} as ${actorId}`).rejects.toThrow(NotAdminError);
    }
  }
  expect(await db.auditLog.count()).toBe(0);
  expect(await db.instrumentPriceChange.count()).toBe(0);
  expect(await db.ledgerEntry.count()).toBe(0);
  expect(await db.notification.count()).toBe(0);
});
