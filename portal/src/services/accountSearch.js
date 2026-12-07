import { separateAccounts } from '../utils/internalStaff.js';

// Deliver each table as soon as its search finishes. One unavailable list
// must not hide a successfully loaded staff or app-user list.
export async function loadAccountGroups(search, onUpdate) {
  await Promise.all(['staff', 'app'].map(async kind => {
    try {
      const accounts = await search(kind);
      if (!Array.isArray(accounts)) throw new Error('The account list could not be read. Please retry.');
      onUpdate(kind, { accounts: separateAccounts(accounts)[kind], error: null });
    } catch (error) {
      onUpdate(kind, { accounts: [], error });
    }
  }));
}
