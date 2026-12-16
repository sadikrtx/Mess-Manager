/**
 * Prompt 24 — persistence for low-fund / budget-cap settings and the
 * once-per-crossing alert state. Both live on the mess doc; Firestore rules
 * allow only the manager to update these two keys.
 */
import { doc, updateDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import type {
  FinanceAlertSettings,
  FinanceAlertState,
} from './depositProEngine';

export async function saveFinanceAlertSettings(
  messId: string,
  settings: FinanceAlertSettings
): Promise<void> {
  try {
    await updateDoc(doc(db, 'messes', messId), {
      financeAlertSettings: {
        lowFundEnabled: settings.lowFundEnabled,
        lowFundThreshold: Math.max(0, Math.round(settings.lowFundThreshold)),
        budgetCapEnabled: settings.budgetCapEnabled,
        budgetCap: settings.budgetCap
          ? Math.max(1, Math.round(settings.budgetCap))
          : null,
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${messId}`);
  }
}

export async function saveFinanceAlertState(
  messId: string,
  state: FinanceAlertState
): Promise<void> {
  try {
    await updateDoc(doc(db, 'messes', messId), {
      financeAlertState: {
        lowFundActive: state.lowFundActive,
        cap80MonthKey: state.cap80MonthKey,
        cap100MonthKey: state.cap100MonthKey,
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `messes/${messId}`);
  }
}
