import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Clock,
  Eye,
  EyeOff,
  Flag,
  Loader2,
  Plus,
  Search,
  ShoppingBasket,
  X,
} from 'lucide-react';
import { useOptionalAdminAuth } from '../contexts/AdminAuthContext';
import { useMess } from '../contexts/MessContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import { formatTaka } from '../lib/bazarEngine';
import { fetchBazarForRange } from '../lib/bazarService';
import {
  formatDisplayDate,
  getMessMonthRange,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import {
  aggregateAreaPrices,
  extractBazarItemSuggestions,
  getFriendlyPriceError,
  MARKET_PRICE_UNITS,
  validateMarketPriceInput,
  type MarketPriceEntry,
  type MarketPriceUnit,
} from '../lib/priceCompareEngine';
import {
  reportMarketPrice,
  setMarketPriceHidden,
  subscribeMarketPrices,
  submitMarketPrice,
} from '../lib/priceCompareService';

export const PriceComparePage: React.FC = () => {
  const navigate = useNavigate();
  const { selectedMess } = useMess();
  const adminAuth = useOptionalAdminAuth();
  const isAdmin = Boolean(adminAuth?.adminUser);
  const { lang, bi } = usePreferences();
  const { showToast } = useToast();

  const messId = selectedMess?.id ?? '';
  const isActiveMember = Boolean(
    selectedMess && selectedMess.myStatus === 'active' && !selectedMess.deactivated
  );
  const isActiveManager = Boolean(isActiveMember && selectedMess?.myRole === 'manager');
  const canModerate = Boolean(isActiveManager || isAdmin);
  const messQuery = '';
  const todayYMD = getTodayDhakaYMD();

  const [entries, setEntries] = useState<MarketPriceEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [search, setSearch] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);

  useEffect(() => {
    setLoading(true);
    setLoadError(false);
    const unsub = subscribeMarketPrices({
      includeHidden: isAdmin,
      onData: (list) => {
        setEntries(list);
        setLoadError(false);
        setLoading(false);
      },
      onError: () => {
        setLoadError(true);
        setLoading(false);
      },
    });
    return () => unsub();
  }, [isAdmin]);

  // Auto-suggest item names from user's own mess bazar entries (read-only)
  useEffect(() => {
    if (!messId || !isActiveMember) {
      setSuggestions([]);
      return;
    }
    const range = getMessMonthRange(todayYMD, selectedMess?.monthStartDay ?? 1);
    let cancelled = false;
    void fetchBazarForRange(messId, range.startDate, range.endDate)
      .then((list) => {
        if (!cancelled) setSuggestions(extractBazarItemSuggestions(list));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [messId, isActiveMember, todayYMD, selectedMess?.monthStartDay]);

  const areas = useMemo(() => {
    const set = new Set<string>();
    for (const e of entries) {
      if (!e.hidden && e.area) set.add(e.area);
    }
    return Array.from(set).sort();
  }, [entries]);

  const summaries = useMemo(
    () =>
      aggregateAreaPrices({
        entries,
        todayYMD,
        areaFilter,
        search,
      }),
    [entries, todayYMD, areaFilter, search]
  );

  // Submit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [fArea, setFArea] = useState(selectedMess?.area ?? '');
  const [fItem, setFItem] = useState('');
  const [fUnit, setFUnit] = useState<MarketPriceUnit>('kg');
  const [fPrice, setFPrice] = useState('');
  const [fMarket, setFMarket] = useState('');
  const [fDate, setFDate] = useState(todayYMD);
  const [fError, setFError] = useState<string | null>(null);
  const [fSaving, setFSaving] = useState(false);

  const openSubmitModal = () => {
    setFArea(areaFilter || selectedMess?.area || '');
    setFItem('');
    setFUnit('kg');
    setFPrice('');
    setFMarket('');
    setFDate(todayYMD);
    setFError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateMarketPriceInput({
      area: fArea,
      itemName: fItem,
      price: Number(fPrice),
      marketName: fMarket,
      date: fDate,
      todayYMD,
      lang,
    });
    if (err) {
      setFError(err);
      return;
    }
    setFSaving(true);
    setFError(null);
    try {
      await submitMarketPrice({
        area: fArea,
        itemName: fItem,
        unit: fUnit,
        price: Number(fPrice),
        marketName: fMarket,
        date: fDate,
      });
      setModalOpen(false);
      showToast(bi('বাজারদর জমা হয়েছে (আপনার পরিচয় গোপন রাখা হয়েছে)।', 'Price submitted anonymously.'), 'success');
    } catch (error) {
      setFError(getFriendlyPriceError(error, lang));
    } finally {
      setFSaving(false);
    }
  };

  const handleReport = async (entryId: string) => {
    try {
      await reportMarketPrice(entryId);
      showToast(bi('ভুল দামের রিপোর্ট জমা হয়েছে।', 'Wrong price reported.'), 'success');
    } catch (error) {
      showToast(getFriendlyPriceError(error, lang), 'error');
    }
  };

  const handleToggleHide = async (entryId: string, hide: boolean) => {
    try {
      await setMarketPriceHidden(entryId, hide);
      showToast(
        hide ? bi('দামটি লুকানো হয়েছে।', 'Entry hidden.') : bi('দামটি আবার দেখানো হচ্ছে।', 'Entry restored.'),
        'success'
      );
    } catch (error) {
      showToast(getFriendlyPriceError(error, lang), 'error');
    }
  };

  return (
    <div className="min-h-[calc(100dvh-var(--env-bar-height))] bg-[#F7F8F5] dark:bg-[#0D1611] pb-24">
      <header className="sticky top-[var(--env-bar-height)] lg:static z-20 bg-[#0B5D3B] lg:bg-transparent dark:bg-[#063D27] lg:dark:bg-transparent text-white shadow-sm lg:shadow-none">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-3.5 lg:pt-4 lg:pb-0 flex items-center justify-between lg:justify-end gap-3">
          <div className="flex lg:hidden items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(`/app${messQuery}`)}
              className="w-9 h-9 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 cursor-pointer"
              aria-label={bi('ফিরে যান', 'Back')}
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-[17px] font-bold truncate leading-tight">
                {bi('এলাকার বাজারদর তুলনা', 'Bazar Price Comparison')}
              </h1>
              <p className="text-[11px] text-white/80 truncate">
                {bi('পরিচয় গোপন · হিসাবে কোনো প্রভাব ফেলে না', 'Anonymous · never changes Hisab')}
              </p>
            </div>
          </div>
          {isActiveMember && (
            <button
              type="button"
              onClick={openSubmitModal}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F97316] hover:bg-[#EA650C] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {bi('দাম দিন', 'Add Price')}
            </button>
          )}
        </div>
      </header>

      <main className="max-w-[1280px] mx-auto px-4 sm:px-6 xl:px-8 py-4 space-y-4">
        {/* Search & Area Filter */}
        <div className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#5B6B62] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={bi('পণ্য বা বাজার খুঁজুন...', 'Search item or market...')}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-xs"
            />
          </div>
          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-xs"
          >
            <option value="">{bi('সব এলাকা', 'All Areas')}</option>
            {areas.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>

        {loading ? (
          <div className="rounded-2xl bg-white dark:bg-[#132019] p-10 text-center space-y-2">
            <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#0B5D3B]" />
            <p className="text-xs font-medium text-[#5B6B62] dark:text-[#9BB0A3]">
              {bi('বাজারদর লোড হচ্ছে...', 'Loading market prices...')}
            </p>
          </div>
        ) : loadError ? (
          <div className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-8 text-center space-y-2">
            <ShoppingBasket className="w-9 h-9 mx-auto text-[#DC2626]/70" />
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#EAF4EE]">
              {bi('বাজারদর লোড করা যায়নি', 'Could not load market prices')}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
              {bi('ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।', 'Check your connection and try again.')}
            </p>
          </div>
        ) : summaries.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-8 text-center space-y-2">
            <ShoppingBasket className="w-9 h-9 mx-auto text-[#5B6B62]/60" />
            <h2 className="text-base font-bold text-[#14201A] dark:text-[#EAF4EE]">
              {bi('কোনো বাজারদর পাওয়া যায়নি', 'No prices yet')}
            </h2>
            <p className="text-xs text-[#5B6B62] dark:text-[#9BB0A3]">
              {isActiveMember
                ? bi('আজকের বাজার থেকে প্রথম দাম যোগ করুন — সবার উপকার হবে।', 'Submit the first item price from your bazar trip.')
                : bi('বাজারদর জমা দিতে সক্রিয় মেস সদস্যপদ প্রয়োজন।', 'Active mess membership is required to submit prices.')}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {summaries.map((s) => {
              const latest = s.entries[0];
              if (!latest) return null;
              const unitLabel = MARKET_PRICE_UNITS[s.unit]?.[lang] ?? s.unit;
              const displayDate = formatDisplayDate(s.latestDate, lang) || s.latestDate;
              return (
                <section
                  key={s.key}
                  className="rounded-2xl bg-white dark:bg-[#132019] border border-[#E3E9E4] dark:border-[#24382D] p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-[#14201A] dark:text-[#EAF4EE]">
                          {s.itemName}
                        </h3>
                        <span className="text-[11px] font-semibold text-[#5B6B62] dark:text-[#9BB0A3]">
                          / {unitLabel}
                        </span>
                        {s.isStale && (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#FFF7ED] text-[#C2410C] text-[10px] font-bold">
                            <Clock className="w-3 h-3" />
                            {bi('পুরনো', 'Stale')}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#5B6B62] dark:text-[#9BB0A3] mt-0.5">
                        {s.area} · {s.latestMarket} · {displayDate}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-base font-extrabold text-[#0B5D3B] dark:text-[#6EE7B7] tabular-nums">
                        {formatTaka(s.latestPrice)}
                      </div>
                      <div className="text-[10px] font-semibold text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums">
                        {bi('গড়', 'Avg')}: {formatTaka(s.avgPrice)} ({s.count})
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E3E9E4] dark:border-[#24382D] text-[11px]">
                    <span className="text-[#5B6B62] dark:text-[#9BB0A3] tabular-nums">
                      {bi('রেঞ্জ', 'Range')}: {formatTaka(s.minPrice)}–{formatTaka(s.maxPrice)}
                      {latest.reportCount > 0 ? ` · ${bi('রিপোর্ট', 'Reports')}: ${latest.reportCount}` : ''}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {isActiveMember && (
                        <button
                          type="button"
                          onClick={() => handleReport(latest.id)}
                          className="px-2 py-1 rounded-lg bg-[#FEF2F2] text-[#DC2626] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Flag className="w-3 h-3" />
                          {bi('ভুল দাম', 'Report')}
                        </button>
                      )}
                      {canModerate && (
                        <button
                          type="button"
                          onClick={() => handleToggleHide(latest.id, !latest.hidden)}
                          className="px-2 py-1 rounded-lg bg-[#F3F4F6] dark:bg-[#24382D] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {latest.hidden ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                          {latest.hidden ? bi('দেখান', 'Restore') : bi('লুকান', 'Hide')}
                        </button>
                      )}
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </main>

      {/* Submit Price Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-4">
          <form onSubmit={handleSubmit} className="w-full max-w-md rounded-2xl bg-white dark:bg-[#132019] p-5 space-y-3 shadow-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">{bi('নতুন বাজারদর যোগ করুন', 'Submit Market Price')}</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <p className="text-[11px] text-[#0B5D3B] dark:text-[#6EE7B7]">
              {bi('আপনার নাম, ফোন বা মেসের নাম কোথাও প্রকাশ করা হবে না।', 'No member name, phone, or mess identity is stored publicly.')}
            </p>
            {fError && <div className="text-xs text-[#DC2626] bg-[#FEE2E2] rounded-xl px-3 py-2">{fError}</div>}

            {suggestions.length > 0 && (
              <div className="space-y-1">
                <span className="text-[11px] font-bold text-[#5B6B62]">{bi('আপনার বাজার এন্ট্রি থেকে:', 'From your bazar entries:')}</span>
                <div className="flex flex-wrap gap-1.5">
                  {suggestions.slice(0, 10).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setFItem(s)}
                      className="px-2 py-0.5 rounded-lg bg-[#EAF4EE] text-[#0B5D3B] text-[11px] font-bold cursor-pointer"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <input required value={fItem} onChange={(e) => setFItem(e.target.value)} maxLength={60} placeholder={bi('পণ্যের নাম (যেমন: মিনিকেট চাল)', 'Item name')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            <div className="grid grid-cols-2 gap-2">
              <input required type="number" min={1} max={100000} value={fPrice} onChange={(e) => setFPrice(e.target.value)} placeholder={bi('দাম (৳)', 'Price (৳)')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm tabular-nums" />
              <select value={fUnit} onChange={(e) => setFUnit(e.target.value as MarketPriceUnit)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm">
                {(Object.keys(MARKET_PRICE_UNITS) as MarketPriceUnit[]).map((u) => (
                  <option key={u} value={u}>{MARKET_PRICE_UNITS[u][lang]}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input required value={fArea} onChange={(e) => setFArea(e.target.value)} maxLength={60} placeholder={bi('এলাকা (যেমন: মিরপুর ১০)', 'Area')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
              <input required value={fMarket} onChange={(e) => setFMarket(e.target.value)} maxLength={80} placeholder={bi('বাজারের নাম', 'Market name')} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            </div>
            <input required type="date" max={todayYMD} value={fDate} onChange={(e) => setFDate(e.target.value)} className="w-full px-3 py-2 rounded-xl border border-[#D8E2DC] dark:border-[#2D4538] bg-[#F7F8F5] dark:bg-[#0D1611] text-sm" />
            <button type="submit" disabled={fSaving} className="w-full py-2.5 rounded-xl bg-[#0B5D3B] text-white text-sm font-bold cursor-pointer disabled:opacity-50">
              {fSaving ? bi('জমা হচ্ছে...', 'Submitting...') : bi('দাম জমা দিন', 'Submit Price')}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
