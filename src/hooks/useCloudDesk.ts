import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  DEFAULT_RISK_SETTINGS,
  DEMO_POSITIONS,
  DEMO_TRADES,
  DEMO_WATCHLIST,
  DEMO_WEALTH_ASSETS,
} from '../data/vnMarketData';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isFirestoreUnavailableError,
  signInWithGoogle,
  signOutAccount,
} from '../firebase';
import type {
  PortfolioPosition,
  TradeJournalEntry,
  UserRiskSettings,
  WatchlistBucket,
  WatchlistItem,
  WealthAsset,
} from '../types';

export interface CloudDeskState {
  user: User | null;
  authReady: boolean;
  loadingCloud: boolean;
  syncNotice: string | null;
  settings: UserRiskSettings;
  positions: PortfolioPosition[];
  trades: TradeJournalEntry[];
  watchlist: WatchlistItem[];
  assets: WealthAsset[];
  login: () => Promise<void>;
  logout: () => Promise<void>;
  seedDemoToCloud: () => Promise<void>;
  saveSettings: (next: Omit<UserRiskSettings, 'ownerId'>) => Promise<void>;
  addPosition: (pos: Omit<PortfolioPosition, 'id' | 'ownerId'>) => Promise<void>;
  updatePosition: (id: string, patch: Partial<Omit<PortfolioPosition, 'id' | 'ownerId' | 'ticker'>>) => Promise<void>;
  deletePosition: (id: string) => Promise<void>;
  addTrade: (trade: Omit<TradeJournalEntry, 'id' | 'ownerId'>) => Promise<void>;
  deleteTrade: (id: string) => Promise<void>;
  upsertWatchlist: (item: {
    ticker: string;
    bucket: WatchlistBucket;
    pivotPrice: number;
    stopLossPrice: number;
    note: string;
  }) => Promise<void>;
  removeWatchlist: (ticker: string) => Promise<void>;
  addAsset: (asset: Omit<WealthAsset, 'id' | 'ownerId'>) => Promise<void>;
  updateAsset: (id: string, patch: Partial<Omit<WealthAsset, 'id' | 'ownerId'>>) => Promise<void>;
  deleteAsset: (id: string) => Promise<void>;
  importAssetsBatch: (
    rows: Omit<WealthAsset, 'id' | 'ownerId'>[],
    options?: { mergeExisting?: boolean }
  ) => Promise<{ added: number; updated: number }>;
  clearNotice: () => void;
}

function makeDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now()}-${rand}`;
}

function clampString(val: string, maxLen: number): string {
  return val.trim().slice(0, maxLen);
}

export function useCloudDesk(): CloudDeskState {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [settings, setSettings] = useState<UserRiskSettings>(DEFAULT_RISK_SETTINGS);
  const [positions, setPositions] = useState<PortfolioPosition[]>(DEMO_POSITIONS);
  const [trades, setTrades] = useState<TradeJournalEntry[]>(DEMO_TRADES);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>(DEMO_WATCHLIST);
  const [assets, setAssets] = useState<WealthAsset[]>(DEMO_WEALTH_ASSETS);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      if (!firebaseUser) {
        setSettings(DEFAULT_RISK_SETTINGS);
        setPositions(DEMO_POSITIONS);
        setTrades(DEMO_TRADES);
        setWatchlist(DEMO_WATCHLIST);
        setAssets(DEMO_WEALTH_ASSETS);
        setLoadingCloud(false);
      }
    });
    return unsub;
  }, []);

  const uid = user?.uid ?? null;

  useEffect(() => {
    if (!authReady || !uid) return;

    setLoadingCloud(true);
    let active = true;

    // 1. Load risk settings once via getDoc (quota-efficient)
    const settingsRef = doc(db, 'users', uid, 'settings', 'profile');
    getDoc(settingsRef)
      .then((snap) => {
        if (!active) return;
        if (snap.exists()) {
          const data = snap.data();
          setSettings({
            ownerId: uid,
            cashNav: Number(data.cashNav ?? DEFAULT_RISK_SETTINGS.cashNav),
            marginLimit: Number(data.marginLimit ?? DEFAULT_RISK_SETTINGS.marginLimit),
            marginInterestRate: Number(
              data.marginInterestRate ?? DEFAULT_RISK_SETTINGS.marginInterestRate
            ),
            buyFeeRate: Number(data.buyFeeRate ?? DEFAULT_RISK_SETTINGS.buyFeeRate),
            sellFeeRate: Number(data.sellFeeRate ?? DEFAULT_RISK_SETTINGS.sellFeeRate),
            sellTaxRate: Number(data.sellTaxRate ?? DEFAULT_RISK_SETTINGS.sellTaxRate),
            callMarginThreshold: Number(
              data.callMarginThreshold ?? DEFAULT_RISK_SETTINGS.callMarginThreshold
            ),
            forceSellThreshold: Number(
              data.forceSellThreshold ?? DEFAULT_RISK_SETTINGS.forceSellThreshold
            ),
            maxSingleStockPct: Number(
              data.maxSingleStockPct ?? DEFAULT_RISK_SETTINGS.maxSingleStockPct
            ),
            maxSectorPct: Number(data.maxSectorPct ?? DEFAULT_RISK_SETTINGS.maxSectorPct),
            weightMacro: Number(data.weightMacro ?? DEFAULT_RISK_SETTINGS.weightMacro),
            weightSector: Number(data.weightSector ?? DEFAULT_RISK_SETTINGS.weightSector),
            weightFundamental: Number(
              data.weightFundamental ?? DEFAULT_RISK_SETTINGS.weightFundamental
            ),
            weightTechnical: Number(data.weightTechnical ?? DEFAULT_RISK_SETTINGS.weightTechnical),
          });
        } else {
          setSettings({ ...DEFAULT_RISK_SETTINGS, ownerId: uid });
        }
      })
      .catch((err) => {
        if (!active) return;
        if (isFirestoreUnavailableError(err)) {
          setSyncNotice(
            'Kết nối Cloud Firestore tạm gián đoạn — đang dùng dữ liệu bộ nhớ đệm cục bộ và sẽ tự đồng bộ lại khi ổn định.'
          );
          return;
        }
        handleFirestoreError(err, OperationType.GET, `users/${uid}/settings/profile`);
      });

    // 2. Live listeners strictly scoped with ownerId == uid and bounded with limit
    const posPath = `users/${uid}/positions`;
    const posQ = query(collection(db, posPath), where('ownerId', '==', uid), limit(50));
    const unsubPos = onSnapshot(
      posQ,
      (snap) => {
        if (!active) return;
        const rows: PortfolioPosition[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: d.id,
            ownerId: String(v.ownerId),
            ticker: String(v.ticker),
            exchange: v.exchange,
            sector: String(v.sector),
            shares: Number(v.shares),
            avgPrice: Number(v.avgPrice),
            buyDate: String(v.buyDate),
            stopLoss: Number(v.stopLoss),
            targetPrice: Number(v.targetPrice),
            marginRatio: Number(v.marginRatio),
            thesis: String(v.thesis ?? ''),
          };
        });
        setPositions(rows);
        setLoadingCloud(false);
      },
      (err) => {
        setLoadingCloud(false);
        handleFirestoreError(err, OperationType.LIST, posPath);
      }
    );

    const tradesPath = `users/${uid}/trades`;
    const tradesQ = query(collection(db, tradesPath), where('ownerId', '==', uid), limit(100));
    const unsubTrades = onSnapshot(
      tradesQ,
      (snap) => {
        if (!active) return;
        const rows: TradeJournalEntry[] = snap.docs
          .map((d) => {
            const v = d.data();
            return {
              id: d.id,
              ownerId: String(v.ownerId),
              ticker: String(v.ticker),
              exchange: v.exchange,
              sector: String(v.sector),
              side: v.side,
              tradeDate: String(v.tradeDate),
              price: Number(v.price),
              shares: Number(v.shares),
              feeVnd: Number(v.feeVnd),
              taxVnd: Number(v.taxVnd),
              marginInterestVnd: Number(v.marginInterestVnd),
              realizedPnlVnd: Number(v.realizedPnlVnd),
              rMultiple: Number(v.rMultiple),
              marketRegime: v.marketRegime,
              reason: String(v.reason ?? ''),
              lesson: String(v.lesson ?? ''),
            };
          })
          .sort((a, b) => b.tradeDate.localeCompare(a.tradeDate));
        setTrades(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, tradesPath);
      }
    );

    const watchPath = `users/${uid}/watchlist`;
    const watchQ = query(collection(db, watchPath), where('ownerId', '==', uid), limit(60));
    const unsubWatch = onSnapshot(
      watchQ,
      (snap) => {
        if (!active) return;
        const rows: WatchlistItem[] = snap.docs.map((d) => {
          const v = d.data();
          return {
            id: d.id,
            ownerId: String(v.ownerId),
            ticker: String(v.ticker),
            bucket: v.bucket,
            pivotPrice: Number(v.pivotPrice),
            stopLossPrice: Number(v.stopLossPrice),
            note: String(v.note ?? ''),
          };
        });
        setWatchlist(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, watchPath);
      }
    );

    const assetsPath = `users/${uid}/assets`;
    const assetsQ = query(collection(db, assetsPath), where('ownerId', '==', uid), limit(100));
    const unsubAssets = onSnapshot(
      assetsQ,
      (snap) => {
        if (!active) return;
        const rows: WealthAsset[] = snap.docs
          .map((d) => {
            const v = d.data();
            return {
              id: d.id,
              ownerId: String(v.ownerId),
              transactionType: v.transactionType === 'SELL' ? ('SELL' as const) : ('BUY' as const),
              assetClass: v.assetClass,
              platform: v.platform,
              code: String(v.code),
              name: String(v.name),
              unit: v.unit,
              quantity: Number(v.quantity),
              avgBuyPrice: Number(v.avgBuyPrice),
              buyDate: String(v.buyDate),
              manualPrice: Number(v.manualPrice ?? 0),
              note: String(v.note ?? ''),
            };
          })
          .sort((a, b) => b.buyDate.localeCompare(a.buyDate));
        setAssets(rows);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, assetsPath);
      }
    );

    return () => {
      active = false;
      unsubPos();
      unsubTrades();
      unsubWatch();
      unsubAssets();
    };
  }, [authReady, uid]);

  const login = useCallback(async () => {
    try {
      await signInWithGoogle();
      setSyncNotice('Đã đăng nhập và bật đồng bộ đám mây theo tài khoản Google.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Đăng nhập không thành công.';
      setSyncNotice(`Không thể đăng nhập: ${msg}`);
    }
  }, []);

  const logout = useCallback(async () => {
    await signOutAccount();
    setSyncNotice('Đã đăng xuất. Đang hiển thị chế độ dữ liệu mẫu cục bộ.');
  }, []);

  // Explicit user-triggered demo seeding (never runs automatically on mount)
  const seedDemoToCloud = useCallback(async () => {
    if (!uid) return;
    try {
      const batch = writeBatch(db);
      const settingsRef = doc(db, 'users', uid, 'settings', 'profile');
      batch.set(settingsRef, {
        ownerId: uid,
        cashNav: DEFAULT_RISK_SETTINGS.cashNav,
        marginLimit: DEFAULT_RISK_SETTINGS.marginLimit,
        marginInterestRate: DEFAULT_RISK_SETTINGS.marginInterestRate,
        buyFeeRate: DEFAULT_RISK_SETTINGS.buyFeeRate,
        sellFeeRate: DEFAULT_RISK_SETTINGS.sellFeeRate,
        sellTaxRate: DEFAULT_RISK_SETTINGS.sellTaxRate,
        callMarginThreshold: DEFAULT_RISK_SETTINGS.callMarginThreshold,
        forceSellThreshold: DEFAULT_RISK_SETTINGS.forceSellThreshold,
        maxSingleStockPct: DEFAULT_RISK_SETTINGS.maxSingleStockPct,
        maxSectorPct: DEFAULT_RISK_SETTINGS.maxSectorPct,
        weightMacro: DEFAULT_RISK_SETTINGS.weightMacro,
        weightSector: DEFAULT_RISK_SETTINGS.weightSector,
        weightFundamental: DEFAULT_RISK_SETTINGS.weightFundamental,
        weightTechnical: DEFAULT_RISK_SETTINGS.weightTechnical,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      for (const pos of DEMO_POSITIONS.slice(0, 3)) {
        const ref = doc(db, 'users', uid, 'positions', pos.id);
        batch.set(ref, {
          ownerId: uid,
          ticker: pos.ticker,
          exchange: pos.exchange,
          sector: pos.sector,
          shares: pos.shares,
          avgPrice: pos.avgPrice,
          buyDate: pos.buyDate,
          stopLoss: pos.stopLoss,
          targetPrice: pos.targetPrice,
          marginRatio: pos.marginRatio,
          thesis: clampString(pos.thesis, 500),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const tr of DEMO_TRADES.slice(0, 3)) {
        const ref = doc(db, 'users', uid, 'trades', tr.id);
        batch.set(ref, {
          ownerId: uid,
          ticker: tr.ticker,
          exchange: tr.exchange,
          sector: tr.sector,
          side: tr.side,
          tradeDate: tr.tradeDate,
          price: tr.price,
          shares: tr.shares,
          feeVnd: tr.feeVnd,
          taxVnd: tr.taxVnd,
          marginInterestVnd: tr.marginInterestVnd,
          realizedPnlVnd: tr.realizedPnlVnd,
          rMultiple: tr.rMultiple,
          marketRegime: tr.marketRegime,
          reason: clampString(tr.reason, 600),
          lesson: clampString(tr.lesson, 600),
          createdAt: serverTimestamp(),
        });
      }

      for (const wl of DEMO_WATCHLIST.slice(0, 3)) {
        const ref = doc(db, 'users', uid, 'watchlist', wl.ticker);
        batch.set(ref, {
          ownerId: uid,
          ticker: wl.ticker,
          bucket: wl.bucket,
          pivotPrice: wl.pivotPrice,
          stopLossPrice: wl.stopLossPrice,
          note: clampString(wl.note, 500),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      for (const wa of DEMO_WEALTH_ASSETS) {
        const ref = doc(db, 'users', uid, 'assets', wa.id);
        batch.set(ref, {
          ownerId: uid,
          assetClass: wa.assetClass,
          platform: wa.platform,
          code: wa.code,
          name: clampString(wa.name, 120),
          unit: wa.unit,
          quantity: wa.quantity,
          avgBuyPrice: wa.avgBuyPrice,
          buyDate: wa.buyDate,
          manualPrice: wa.manualPrice,
          note: clampString(wa.note, 500),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      setSettings({ ...DEFAULT_RISK_SETTINGS, ownerId: uid });
      setSyncNotice('Đã nạp bộ dữ liệu mẫu (Cổ phiếu, Chứng chỉ quỹ, Vàng vật chất) vào đám mây.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}`);
    }
  }, [uid]);

  const saveSettings = useCallback(
    async (next: Omit<UserRiskSettings, 'ownerId'>) => {
      const sanitized: UserRiskSettings = {
        ...next,
        ownerId: uid ?? 'guest',
        cashNav: Math.max(0, Number(next.cashNav)),
        marginLimit: Math.max(0, Number(next.marginLimit)),
        marginInterestRate: Math.min(35, Math.max(0, Number(next.marginInterestRate))),
        buyFeeRate: Math.min(2, Math.max(0, Number(next.buyFeeRate))),
        sellFeeRate: Math.min(2, Math.max(0, Number(next.sellFeeRate))),
        sellTaxRate: Math.min(2, Math.max(0, Number(next.sellTaxRate))),
        callMarginThreshold: Math.min(80, Math.max(15, Number(next.callMarginThreshold))),
        forceSellThreshold: Math.min(
          Math.max(5, Number(next.callMarginThreshold) - 1),
          Math.max(5, Number(next.forceSellThreshold))
        ),
        maxSingleStockPct: Math.min(100, Math.max(5, Number(next.maxSingleStockPct))),
        maxSectorPct: Math.min(100, Math.max(10, Number(next.maxSectorPct))),
        weightMacro: Math.min(50, Math.max(0, Number(next.weightMacro))),
        weightSector: Math.min(50, Math.max(0, Number(next.weightSector))),
        weightFundamental: Math.min(60, Math.max(0, Number(next.weightFundamental))),
        weightTechnical: Math.min(60, Math.max(0, Number(next.weightTechnical))),
      };
      setSettings(sanitized);

      if (!uid) {
        setSyncNotice('Đã cập nhật cấu hình cục bộ (đăng nhập Google để lưu đồng bộ đám mây).');
        return;
      }

      const path = `users/${uid}/settings/profile`;
      try {
        const ref = doc(db, 'users', uid, 'settings', 'profile');
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            cashNav: sanitized.cashNav,
            marginLimit: sanitized.marginLimit,
            marginInterestRate: sanitized.marginInterestRate,
            buyFeeRate: sanitized.buyFeeRate,
            sellFeeRate: sanitized.sellFeeRate,
            sellTaxRate: sanitized.sellTaxRate,
            callMarginThreshold: sanitized.callMarginThreshold,
            forceSellThreshold: sanitized.forceSellThreshold,
            maxSingleStockPct: sanitized.maxSingleStockPct,
            maxSectorPct: sanitized.maxSectorPct,
            weightMacro: sanitized.weightMacro,
            weightSector: sanitized.weightSector,
            weightFundamental: sanitized.weightFundamental,
            weightTechnical: sanitized.weightTechnical,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ...sanitized,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setSyncNotice('Đã lưu cấu hình quản trị rủi ro & trọng số lên đám mây.');
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [uid]
  );

  const addPosition = useCallback(
    async (pos: Omit<PortfolioPosition, 'id' | 'ownerId'>) => {
      const id = makeDocId('pos');
      const cleanTicker = pos.ticker.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      if (cleanTicker.length < 2) return;

      const record: PortfolioPosition = {
        ...pos,
        id,
        ownerId: uid ?? 'guest',
        ticker: cleanTicker,
        sector: clampString(pos.sector, 60) || 'Khác',
        shares: Math.max(1, Math.round(pos.shares)),
        avgPrice: Math.max(100, Number(pos.avgPrice)),
        stopLoss: Math.max(0, Number(pos.stopLoss)),
        targetPrice: Math.max(0, Number(pos.targetPrice)),
        marginRatio: Math.min(50, Math.max(0, Number(pos.marginRatio))),
        thesis: clampString(pos.thesis, 500),
      };

      if (!uid) {
        setPositions((prev) => [record, ...prev]);
        setSyncNotice(`Đã thêm ${record.ticker} vào danh mục cục bộ.`);
        return;
      }

      const path = `users/${uid}/positions/${id}`;
      try {
        await setDoc(doc(db, 'users', uid, 'positions', id), {
          ownerId: uid,
          ticker: record.ticker,
          exchange: record.exchange,
          sector: record.sector,
          shares: record.shares,
          avgPrice: record.avgPrice,
          buyDate: record.buyDate,
          stopLoss: record.stopLoss,
          targetPrice: record.targetPrice,
          marginRatio: record.marginRatio,
          thesis: record.thesis,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSyncNotice(`Đã đồng bộ vị thế ${record.ticker} lên đám mây.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [uid]
  );

  const updatePosition = useCallback(
    async (id: string, patch: Partial<Omit<PortfolioPosition, 'id' | 'ownerId' | 'ticker'>>) => {
      if (!uid) {
        setPositions((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
        return;
      }

      const path = `users/${uid}/positions/${id}`;
      try {
        const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (patch.exchange !== undefined) updatePayload.exchange = patch.exchange;
        if (patch.sector !== undefined) updatePayload.sector = clampString(patch.sector, 60);
        if (patch.shares !== undefined) updatePayload.shares = Math.max(1, Math.round(patch.shares));
        if (patch.avgPrice !== undefined) updatePayload.avgPrice = Math.max(100, Number(patch.avgPrice));
        if (patch.buyDate !== undefined) updatePayload.buyDate = patch.buyDate;
        if (patch.stopLoss !== undefined) updatePayload.stopLoss = Math.max(0, Number(patch.stopLoss));
        if (patch.targetPrice !== undefined) updatePayload.targetPrice = Math.max(0, Number(patch.targetPrice));
        if (patch.marginRatio !== undefined)
          updatePayload.marginRatio = Math.min(50, Math.max(0, Number(patch.marginRatio)));
        if (patch.thesis !== undefined) updatePayload.thesis = clampString(patch.thesis, 500);

        await updateDoc(doc(db, 'users', uid, 'positions', id), updatePayload);
        setSyncNotice('Đã cập nhật vị thế trên đám mây.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [uid]
  );

  const deletePosition = useCallback(
    async (id: string) => {
      if (!uid) {
        setPositions((prev) => prev.filter((p) => p.id !== id));
        return;
      }
      const path = `users/${uid}/positions/${id}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'positions', id));
        setSyncNotice('Đã xóa vị thế khỏi danh mục đám mây.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [uid]
  );

  const addTrade = useCallback(
    async (trade: Omit<TradeJournalEntry, 'id' | 'ownerId'>) => {
      const id = makeDocId('tr');
      const cleanTicker = trade.ticker.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      if (cleanTicker.length < 2) return;

      const record: TradeJournalEntry = {
        ...trade,
        id,
        ownerId: uid ?? 'guest',
        ticker: cleanTicker,
        sector: clampString(trade.sector, 60) || 'Khác',
        shares: Math.max(1, Math.round(trade.shares)),
        price: Math.max(100, Number(trade.price)),
        feeVnd: Math.max(0, Number(trade.feeVnd)),
        taxVnd: Math.max(0, Number(trade.taxVnd)),
        marginInterestVnd: Math.max(0, Number(trade.marginInterestVnd)),
        realizedPnlVnd: Number(trade.realizedPnlVnd),
        rMultiple: Math.min(100, Math.max(-100, Number(trade.rMultiple))),
        reason: clampString(trade.reason, 600) || 'Theo kỷ luật hệ thống',
        lesson: clampString(trade.lesson, 600),
      };

      if (!uid) {
        setTrades((prev) => [record, ...prev]);
        setSyncNotice(`Đã ghi nhật ký lệnh ${record.side === 'BUY' ? 'MUA' : 'BÁN'} ${record.ticker}.`);
        return;
      }

      const path = `users/${uid}/trades/${id}`;
      try {
        await setDoc(doc(db, 'users', uid, 'trades', id), {
          ownerId: uid,
          ticker: record.ticker,
          exchange: record.exchange,
          sector: record.sector,
          side: record.side,
          tradeDate: record.tradeDate,
          price: record.price,
          shares: record.shares,
          feeVnd: record.feeVnd,
          taxVnd: record.taxVnd,
          marginInterestVnd: record.marginInterestVnd,
          realizedPnlVnd: record.realizedPnlVnd,
          rMultiple: record.rMultiple,
          marketRegime: record.marketRegime,
          reason: record.reason,
          lesson: record.lesson,
          createdAt: serverTimestamp(),
        });
        setSyncNotice(`Đã đồng bộ nhật ký lệnh ${record.ticker} lên đám mây.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [uid]
  );

  const deleteTrade = useCallback(
    async (id: string) => {
      if (!uid) {
        setTrades((prev) => prev.filter((t) => t.id !== id));
        return;
      }
      const path = `users/${uid}/trades/${id}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'trades', id));
        setSyncNotice('Đã xóa bản ghi nhật ký lệnh.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [uid]
  );

  const upsertWatchlist = useCallback(
    async (item: {
      ticker: string;
      bucket: WatchlistBucket;
      pivotPrice: number;
      stopLossPrice: number;
      note: string;
    }) => {
      const cleanTicker = item.ticker.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      if (cleanTicker.length < 2) return;

      const record: WatchlistItem = {
        id: cleanTicker,
        ownerId: uid ?? 'guest',
        ticker: cleanTicker,
        bucket: item.bucket,
        pivotPrice: Math.max(0, Number(item.pivotPrice)),
        stopLossPrice: Math.max(0, Number(item.stopLossPrice)),
        note: clampString(item.note, 500),
      };

      if (!uid) {
        setWatchlist((prev) => {
          const exists = prev.some((w) => w.ticker === cleanTicker);
          return exists
            ? prev.map((w) => (w.ticker === cleanTicker ? record : w))
            : [record, ...prev];
        });
        setSyncNotice(`Đã lưu ${cleanTicker} vào Watchlist cục bộ.`);
        return;
      }

      const path = `users/${uid}/watchlist/${cleanTicker}`;
      try {
        const ref = doc(db, 'users', uid, 'watchlist', cleanTicker);
        const snap = await getDoc(ref);
        if (snap.exists()) {
          await updateDoc(ref, {
            bucket: record.bucket,
            pivotPrice: record.pivotPrice,
            stopLossPrice: record.stopLossPrice,
            note: record.note,
            updatedAt: serverTimestamp(),
          });
        } else {
          await setDoc(ref, {
            ownerId: uid,
            ticker: record.ticker,
            bucket: record.bucket,
            pivotPrice: record.pivotPrice,
            stopLossPrice: record.stopLossPrice,
            note: record.note,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        setSyncNotice(`Đã đồng bộ ${cleanTicker} vào Watchlist đám mây.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, path);
      }
    },
    [uid]
  );

  const removeWatchlist = useCallback(
    async (ticker: string) => {
      const cleanTicker = ticker.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
      if (!uid) {
        setWatchlist((prev) => prev.filter((w) => w.ticker !== cleanTicker));
        return;
      }
      const path = `users/${uid}/watchlist/${cleanTicker}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'watchlist', cleanTicker));
        setSyncNotice(`Đã gỡ ${cleanTicker} khỏi Watchlist.`);
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [uid]
  );

  const addAsset = useCallback(
    async (asset: Omit<WealthAsset, 'id' | 'ownerId'>) => {
      const id = makeDocId('wa');
      const cleanCode = asset.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
      if (cleanCode.length < 2) return;
      const txType = asset.transactionType === 'SELL' ? 'SELL' : 'BUY';

      const record: WealthAsset = {
        ...asset,
        id,
        ownerId: uid ?? 'guest',
        transactionType: txType,
        code: cleanCode,
        name: clampString(asset.name, 120) || cleanCode,
        quantity: Math.max(0.0001, Number(asset.quantity)),
        avgBuyPrice: Math.max(1, Number(asset.avgBuyPrice)),
        manualPrice: Math.max(0, Number(asset.manualPrice || 0)),
        note: clampString(asset.note, 500),
      };

      if (!uid) {
        setAssets((prev) => [record, ...prev]);
        setSyncNotice(
          txType === 'SELL'
            ? `Đã ghi nhận bán ${record.code} và tự động trừ khỏi danh mục cục bộ.`
            : `Đã thêm tài sản ${record.code} vào danh mục cục bộ.`
        );
        return;
      }

      const path = `users/${uid}/assets/${id}`;
      try {
        await setDoc(doc(db, 'users', uid, 'assets', id), {
          ownerId: uid,
          transactionType: txType,
          assetClass: record.assetClass,
          platform: record.platform,
          code: record.code,
          name: record.name,
          unit: record.unit,
          quantity: record.quantity,
          avgBuyPrice: record.avgBuyPrice,
          buyDate: record.buyDate,
          manualPrice: record.manualPrice,
          note: record.note,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setSyncNotice(
          txType === 'SELL'
            ? `Đã đồng bộ giao dịch bán ${record.code} và trừ tồn kho trên đám mây.`
            : `Đã đồng bộ tài sản ${record.code} lên đám mây.`
        );
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    },
    [uid]
  );

  const updateAsset = useCallback(
    async (id: string, patch: Partial<Omit<WealthAsset, 'id' | 'ownerId'>>) => {
      if (!uid) {
        setAssets((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
        setSyncNotice('Đã cập nhật tài sản cục bộ.');
        return;
      }

      const path = `users/${uid}/assets/${id}`;
      try {
        const updatePayload: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (patch.transactionType !== undefined) {
          updatePayload.transactionType = patch.transactionType === 'SELL' ? 'SELL' : 'BUY';
        }
        if (patch.assetClass !== undefined) updatePayload.assetClass = patch.assetClass;
        if (patch.platform !== undefined) updatePayload.platform = patch.platform;
        if (patch.code !== undefined) {
          const cleanCode = patch.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
          if (cleanCode.length >= 2) updatePayload.code = cleanCode;
        }
        if (patch.name !== undefined) updatePayload.name = clampString(patch.name, 120);
        if (patch.unit !== undefined) updatePayload.unit = patch.unit;
        if (patch.quantity !== undefined) updatePayload.quantity = Math.max(0.0001, Number(patch.quantity));
        if (patch.avgBuyPrice !== undefined)
          updatePayload.avgBuyPrice = Math.max(1, Number(patch.avgBuyPrice));
        if (patch.buyDate !== undefined) updatePayload.buyDate = patch.buyDate;
        if (patch.manualPrice !== undefined)
          updatePayload.manualPrice = Math.max(0, Number(patch.manualPrice));
        if (patch.note !== undefined) updatePayload.note = clampString(patch.note, 500);

        await updateDoc(doc(db, 'users', uid, 'assets', id), updatePayload);
        setSyncNotice('Đã cập nhật thông tin tài sản lên đám mây.');
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [uid]
  );

  const deleteAsset = useCallback(
    async (id: string) => {
      if (!uid) {
        setAssets((prev) => prev.filter((a) => a.id !== id));
        return;
      }
      const path = `users/${uid}/assets/${id}`;
      try {
        await deleteDoc(doc(db, 'users', uid, 'assets', id));
        setSyncNotice('Đã xóa tài sản khỏi danh mục đám mây.');
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, path);
      }
    },
    [uid]
  );

  const importAssetsBatch = useCallback(
    async (
      rows: Omit<WealthAsset, 'id' | 'ownerId'>[],
      options?: { mergeExisting?: boolean }
    ): Promise<{ added: number; updated: number }> => {
      const mergeExisting = options?.mergeExisting ?? true;
      const sanitizedRows = rows
        .slice(0, 100)
        .map((r) => {
          const cleanCode = r.code.toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 20);
          return {
            assetClass: r.assetClass,
            platform: r.platform,
            code: cleanCode,
            name: clampString(r.name, 120) || cleanCode,
            unit: r.unit,
            quantity: Math.max(0.0001, Number(r.quantity)),
            avgBuyPrice: Math.max(1, Number(r.avgBuyPrice)),
            buyDate: r.buyDate,
            manualPrice: Math.max(0, Number(r.manualPrice || 0)),
            note: clampString(r.note, 500),
          };
        })
        .filter(
          (r) =>
            r.code.length >= 2 &&
            Number.isFinite(r.quantity) &&
            r.quantity > 0 &&
            Number.isFinite(r.avgBuyPrice) &&
            r.avgBuyPrice > 0
        );

      if (sanitizedRows.length === 0) return { added: 0, updated: 0 };

      const existingMap = new Map<string, WealthAsset>();
      for (const a of assets) {
        existingMap.set(`${a.code.toUpperCase()}::${a.platform}`, a);
      }

      let added = 0;
      let updated = 0;

      if (!uid) {
        setAssets((prev) => {
          const next = [...prev];
          for (const row of sanitizedRows) {
            const key = `${row.code}::${row.platform}`;
            const idx = mergeExisting
              ? next.findIndex((x) => `${x.code.toUpperCase()}::${x.platform}` === key)
              : -1;
            if (idx >= 0) {
              next[idx] = { ...next[idx], ...row };
              updated += 1;
            } else {
              next.unshift({ ...row, id: makeDocId('wa'), ownerId: 'guest' });
              added += 1;
            }
          }
          return next;
        });
        setSyncNotice(
          `Đã import từ Excel: ${sanitizedRows.length} tài sản (chế độ cục bộ — đăng nhập Google để đồng bộ đám mây).`
        );
        return { added: sanitizedRows.length - updated, updated };
      }

      const batch = writeBatch(db);
      for (let i = 0; i < sanitizedRows.length; i += 1) {
        const row = sanitizedRows[i];
        const key = `${row.code}::${row.platform}`;
        const existing = mergeExisting ? existingMap.get(key) : undefined;

        if (existing) {
          const ref = doc(db, 'users', uid, 'assets', existing.id);
          batch.update(ref, {
            assetClass: row.assetClass,
            platform: row.platform,
            code: row.code,
            name: row.name,
            unit: row.unit,
            quantity: row.quantity,
            avgBuyPrice: row.avgBuyPrice,
            buyDate: row.buyDate,
            manualPrice: row.manualPrice,
            note: row.note,
            updatedAt: serverTimestamp(),
          });
          updated += 1;
        } else {
          const id = `${makeDocId('wa')}-${i}`;
          const ref = doc(db, 'users', uid, 'assets', id);
          batch.set(ref, {
            ownerId: uid,
            assetClass: row.assetClass,
            platform: row.platform,
            code: row.code,
            name: row.name,
            unit: row.unit,
            quantity: row.quantity,
            avgBuyPrice: row.avgBuyPrice,
            buyDate: row.buyDate,
            manualPrice: row.manualPrice,
            note: row.note,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          added += 1;
        }
      }

      try {
        await batch.commit();
        setSyncNotice(
          `Đã import thành công từ Excel lên đám mây: thêm mới ${added}, cập nhật ${updated} tài sản.`
        );
        return { added, updated };
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `users/${uid}/assets`);
        return { added: 0, updated: 0 };
      }
    },
    [uid, assets]
  );

  const clearNotice = useCallback(() => setSyncNotice(null), []);

  return {
    user,
    authReady,
    loadingCloud,
    syncNotice,
    settings,
    positions,
    trades,
    watchlist,
    assets,
    login,
    logout,
    seedDemoToCloud,
    saveSettings,
    addPosition,
    updatePosition,
    deletePosition,
    addTrade,
    deleteTrade,
    upsertWatchlist,
    removeWatchlist,
    addAsset,
    updateAsset,
    deleteAsset,
    importAssetsBatch,
    clearNotice,
  };
}
