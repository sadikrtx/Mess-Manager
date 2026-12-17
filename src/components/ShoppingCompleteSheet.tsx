import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  PackageCheck,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useOfflineSync } from '../contexts/OfflineSyncContext';
import { usePreferences } from '../contexts/PreferencesContext';
import { useToast } from '../contexts/ToastContext';
import {
  addDaysYMD,
  getTodayDhakaYMD,
} from '../lib/dateUtils';
import {
  BAZAR_CONSTRAINTS,
  parseTakaInput,
  sanitizeTakaTyping,
  type BazarEntry,
  type BazarSource,
  type BazarStockLink,
  type ShoppingListItem,
} from '../lib/bazarEngine';
import { completeShoppingToBazar } from '../lib/bazarService';
import {
  buildBazarItemsSummaryFromShopping,
  getUnitLabel,
  roundQty,
  type InventoryItem,
} from '../lib/inventoryEngine';
import type { MessMember } from '../lib/messService';

interface ShoppingCompleteSheetProps {
  open: boolean;
  messId: string;
  messName: string;
  actorUid: string;
  actorName: string;
  canManageStock: boolean;
  approvalRequired: boolean;
  members: MessMember[];
  selectedShoppingItems: ShoppingListItem[];
  inventoryItems: InventoryItem[];
  onClose: () => void;
  onSaved: (entry: BazarEntry) => void;
}

interface StockDraftRow {
  item: InventoryItem;
  enabled: boolean;
  qtyRaw: string;
}

export const ShoppingCompleteSheet: React.FC<ShoppingCompleteSheetProps> = ({
  open,
  messId,
  messName,
  actorUid,
  actorName,
  canManageStock,
  approvalRequired,
  members,
  selectedShoppingItems,
  inventoryItems,
  onClose,
  onSaved,
}) => {
  const { isOnline } = useOfflineSync();
  const { lang, t, bi } = usePreferences();
  const { showToast } = useToast();

  const todayYMD = getTodayDhakaYMD();
  const yesterdayYMD = addDaysYMD(todayYMD, -1);

  const activeMembers = useMemo(
    () => members.filter((m) => m.status === 'active'),
    [members]
  );
  const invById = useMemo(
    () => new Map(inventoryItems.map((item) => [item.id, item])),
    [inventoryItems]
  );

  const [itemsSummary, setItemsSummary] = useState('');
  const [amountRaw, setAmountRaw] = useState('');
  const [source, setSource] = useState<BazarSource>('fund');
  const [date, setDate] = useState(todayYMD);
  const [memberId, setMemberId] = useState(actorUid);
  const [note, setNote] = useState('');
  const [clearDone, setClearDone] = useState(true);
  const [stockRows, setStockRows] = useState<StockDraftRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setItemsSummary(buildBazarItemsSummaryFromShopping(selectedShoppingItems));
    setAmountRaw('');
    setSource('fund');
    setDate(todayYMD);
    setMemberId(actorUid);
    setNote('');
    setClearDone(true);
    setErrorMsg(null);

    if (canManageStock) {
      const seenInv = new Set<string>();
      const rows: StockDraftRow[] = [];
      for (const sItem of selectedShoppingItems) {
        if (!sItem.sourceItemId || seenInv.has(sItem.sourceItemId)) continue;
        const inv = invById.get(sItem.sourceItemId);
        if (!inv) continue;
        seenInv.add(inv.id);
        const defaultQty =
          sItem.suggestedQty && sItem.suggestedQty > 0 ? sItem.suggestedQty : 1;
        rows.push({
          item: inv,
          enabled: true,
          qtyRaw: String(defaultQty),
        });
      }
      setStockRows(rows);
    } else {
      setStockRows([]);
    }
  }, [open, selectedShoppingItems, invById, actorUid, todayYMD, canManageStock]);

  if (!open) return null;

  const hasDeletableItems = selectedShoppingItems.some(
    (i) => canManageStock || i.addedBy === actorUid
  );
  const hasOthersItems =
    !canManageStock && selectedShoppingItems.some((i) => i.addedBy !== actorUid);

  const handleToggleStockRow = (itemId: string) => {
    setStockRows((prev) =>
      prev.map((row) =>
        row.item.id === itemId ? { ...row, enabled: !row.enabled } : row
      )
    );
  };

  const handleQtyChange = (itemId: string, val: string) => {
    const cleaned = val.replace(/[^\d.]/g, '');
    const dot = cleaned.indexOf('.');
    const safe =
      dot === -1
        ? cleaned
        : `${cleaned.slice(0, dot)}.${cleaned.slice(dot + 1).replace(/\./g, '').slice(0, 2)}`;
    setStockRows((prev) =>
      prev.map((row) => (row.item.id === itemId ? { ...row, qtyRaw: safe } : row))
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!isOnline) {
      setErrorMsg(t('common.offlineDisabled'));
      return;
    }

    const parsedAmt = parseTakaInput(amountRaw);
    if (parsedAmt.value === null) {
      setErrorMsg(
        bi('মোট টাকার সঠিক পরিমাণ দিন।', 'Please enter a valid total amount.')
      );
      return;
    }

    const cleanSummary = itemsSummary.trim();
    if (!cleanSummary) {
      setErrorMsg(bi('কী কী কেনা হয়েছে লিখুন।', 'Please enter what was bought.'));
      return;
    }

    if (!date || date > todayYMD) {
      setErrorMsg(bi('ভবিষ্যতের তারিখ দেওয়া যাবে না।', 'Future dates are not allowed.'));
      return;
    }
    if (!canManageStock && date !== todayYMD && date !== yesterdayYMD) {
      setErrorMsg(
        bi(
          'সদস্যরা শুধু আজ বা গতকালের বাজার যোগ করতে পারবেন।',
          'Members can only add bazar entries for today or yesterday.'
        )
      );
      return;
    }

    const stockLinks: BazarStockLink[] = [];
    if (canManageStock) {
      for (const row of stockRows) {
        if (!row.enabled) continue;
        const parsedQty = Number(row.qtyRaw);
        if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
          setErrorMsg(
            bi(
              `${row.item.name} এর সঠিক পরিমাণ দিন।`,
              `Enter a valid quantity for ${row.item.name}.`
            )
          );
          return;
        }
        stockLinks.push({
          itemId: row.item.id,
          itemName: row.item.name,
          qty: roundQty(parsedQty),
          unit: row.item.unit,
        });
      }
    }

    setSaving(true);
    setErrorMsg(null);
    try {
      const entry = await completeShoppingToBazar({
        messId,
        actorUid,
        actorName,
        messName,
        members,
        isManager: canManageStock,
        approvalRequired,
        date,
        memberId: canManageStock ? memberId : actorUid,
        amount: parsedAmt.value,
        itemsSummary: cleanSummary,
        source,
        note,
        stockLinks,
        clearShoppingItems: selectedShoppingItems,
        clearDone: clearDone && hasDeletableItems,
      });

      showToast(
        stockLinks.length > 0
          ? bi('বাজার এন্ট্রি সেভ হয়েছে ও মজুদ আপডেট হয়েছে।', 'Bazar saved and stock updated.')
          : entry.status === 'pending'
            ? bi('বাজার এন্ট্রি অনুমোদনের জন্য পাঠানো হয়েছে।', 'Bazar sent for manager approval.')
            : bi('বাজার এন্ট্রি সেভ হয়েছে।', 'Bazar entry saved.'),
        'success'
      );
      onSaved(entry);
      onClose();
    } catch (err) {
      console.error('Shopping-to-bazar save failed:', err);
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : bi('সেভ করা যায়নি। আবার চেষ্টা করুন।', 'Could not save. Please try again.')
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={bi('কেনা শেষ — বাজার খসড়া', 'Shopping complete — draft bazar')}
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white border border-[#E3E9E4] shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E9E4] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#EAF4EE] text-[#0B5D3B] flex items-center justify-center shrink-0">
              <ShoppingBag className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-extrabold text-[#14201A] truncate">
                {bi('কেনা শেষ — বাজার সেভ করুন', 'Shopping Done — Confirm Bazar')}
              </h2>
              <p className="text-xs text-[#5B6B62] truncate">
                {bi(
                  `${selectedShoppingItems.length} টি আইটেম নির্বাচিত`,
                  `${selectedShoppingItems.length} items selected`
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label={t('common.close')}
            className="w-11 h-11 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#5B6B62] flex items-center justify-center shrink-0 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="rounded-xl bg-[#EAF4EE] border border-[#0B5D3B]/15 p-3 text-xs sm:text-sm font-medium text-[#063D27]">
            {bi(
              'টাকার পরিমাণ ও উৎস নিশ্চিত করে সেভ করুন। বাতিল করলে কোনো টাকা বা মজুদ বদলাবে না।',
              'Enter the amount and payment source to confirm. Cancelling leaves all accounts and stock untouched.'
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl bg-[#FEF2F2] border border-[#DC2626]/20 p-3 text-sm text-[#DC2626] flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="shop-done-amount"
              className="block text-sm font-bold text-[#14201A] mb-1.5"
            >
              {bi('মোট খরচ (৳)', 'Total amount (৳)')} <span className="text-[#DC2626]">*</span>
            </label>
            <input
              id="shop-done-amount"
              type="text"
              inputMode="decimal"
              required
              placeholder={bi('যেমন: 450', 'e.g. 450')}
              value={amountRaw}
              onChange={(e) => setAmountRaw(sanitizeTakaTyping(e.target.value))}
              disabled={saving}
              className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-lg font-extrabold tabular-nums text-[#14201A] focus:outline-none focus:border-[#0B5D3B] focus:ring-2 focus:ring-[#0B5D3B]/15"
            />
          </div>

          <div>
            <span className="block text-sm font-bold text-[#14201A] mb-1.5">
              {bi('টাকার উৎস', 'Paid from')}
            </span>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setSource('fund')}
                disabled={saving}
                className={`min-h-[48px] px-3 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                  source === 'fund'
                    ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                    : 'bg-white border-[#E3E9E4] text-[#14201A] hover:bg-[#F7F8F5]'
                }`}
              >
                {bi('মেস ফান্ড', 'Mess Fund')}
              </button>
              <button
                type="button"
                onClick={() => setSource('own')}
                disabled={saving}
                className={`min-h-[48px] px-3 rounded-xl border text-sm font-bold transition-colors cursor-pointer ${
                  source === 'own'
                    ? 'bg-[#F97316] border-[#F97316] text-white'
                    : 'bg-white border-[#E3E9E4] text-[#14201A] hover:bg-[#F7F8F5]'
                }`}
              >
                {bi('নিজের পকেট', 'Own pocket')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="shop-done-date"
                className="block text-sm font-bold text-[#14201A] mb-1.5"
              >
                {bi('তারিখ', 'Date')}
              </label>
              <input
                id="shop-done-date"
                type="date"
                value={date}
                max={todayYMD}
                min={canManageStock ? undefined : yesterdayYMD}
                onChange={(e) => setDate(e.target.value)}
                disabled={saving}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold tabular-nums text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
              />
            </div>

            <div>
              <label
                htmlFor="shop-done-member"
                className="block text-sm font-bold text-[#14201A] mb-1.5"
              >
                {bi('কে বাজার করেছেন', 'Shopper')}
              </label>
              <select
                id="shop-done-member"
                value={memberId}
                onChange={(e) => setMemberId(e.target.value)}
                disabled={saving || !canManageStock}
                className="w-full min-h-[48px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-semibold text-[#14201A] focus:outline-none focus:border-[#0B5D3B] disabled:opacity-70"
              >
                {activeMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="shop-done-items"
              className="block text-sm font-bold text-[#14201A] mb-1.5"
            >
              {bi('কী কী কেনা হয়েছে', 'Items bought')}
            </label>
            <textarea
              id="shop-done-items"
              rows={2}
              maxLength={BAZAR_CONSTRAINTS.ITEMS_MAX}
              value={itemsSummary}
              onChange={(e) => setItemsSummary(e.target.value)}
              disabled={saving}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E3E9E4] text-sm font-medium text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
            />
          </div>

          {canManageStock && stockRows.length > 0 && (
            <div className="rounded-xl border border-[#E3E9E4] bg-[#F7F8F5] p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-bold text-[#0B5D3B]">
                <PackageCheck className="w-4 h-4 shrink-0" />
                <span>{bi('রান্নাঘরের মজুদে যোগ হবে', 'Add to kitchen stock')}</span>
              </div>
              <div className="space-y-2">
                {stockRows.map((row) => (
                  <div
                    key={row.item.id}
                    className="flex items-center justify-between gap-2 bg-white rounded-xl border border-[#E3E9E4] px-3 py-2"
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleStockRow(row.item.id)}
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer min-h-[36px]"
                    >
                      <span
                        className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                          row.enabled
                            ? 'bg-[#0B5D3B] border-[#0B5D3B] text-white'
                            : 'bg-white border-[#CBD5E1]'
                        }`}
                      >
                        {row.enabled && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
                      </span>
                      <span className="text-sm font-bold text-[#14201A] truncate">
                        {row.item.name}
                      </span>
                    </button>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={row.qtyRaw}
                        disabled={!row.enabled || saving}
                        onChange={(e) => handleQtyChange(row.item.id, e.target.value)}
                        aria-label={`${row.item.name} qty`}
                        className="w-20 min-h-[40px] px-2.5 rounded-lg border border-[#E3E9E4] text-right text-sm font-bold tabular-nums text-[#14201A] disabled:opacity-50"
                      />
                      <span className="text-xs font-semibold text-[#5B6B62] min-w-[38px]">
                        {getUnitLabel(row.item.unit, lang)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="shop-done-note"
              className="block text-sm font-bold text-[#14201A] mb-1.5"
            >
              {bi('নোট (ঐচ্ছিক)', 'Note (optional)')}
            </label>
            <input
              id="shop-done-note"
              type="text"
              maxLength={BAZAR_CONSTRAINTS.NOTE_MAX}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              disabled={saving}
              placeholder={bi('দোকান বা বাড়তি তথ্য...', 'Store or extra info...')}
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-white border border-[#E3E9E4] text-sm text-[#14201A] focus:outline-none focus:border-[#0B5D3B]"
            />
          </div>

          {hasDeletableItems && (
            <label className="flex items-start gap-2.5 cursor-pointer select-none py-1">
              <input
                type="checkbox"
                checked={clearDone}
                onChange={(e) => setClearDone(e.target.checked)}
                disabled={saving}
                className="mt-1 w-4 h-4 accent-[#0B5D3B]"
              />
              <span className="text-xs sm:text-sm font-medium text-[#14201A]">
                {hasOthersItems
                  ? bi(
                      'তালিকা থেকে আপনার যোগ করা কেনা আইটেমগুলো সরান',
                      'Remove your bought items from the shopping list'
                    )
                  : bi(
                      'সেভ করার পর কেনা আইটেমগুলো তালিকা থেকে সরিয়ে ফেলুন',
                      'Remove bought items from the shopping list after saving'
                    )}
              </span>
            </label>
          )}

          <div className="pt-2 flex flex-col-reverse sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="flex-1 min-h-[48px] px-5 rounded-xl border border-[#E3E9E4] hover:bg-[#F7F8F5] text-[#14201A] font-bold text-sm transition-colors cursor-pointer"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving || !isOnline}
              className="flex-1 min-h-[48px] px-5 rounded-xl bg-[#0B5D3B] hover:bg-[#063D27] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{bi('বাজার সেভ করুন', 'Save bazar entry')}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
