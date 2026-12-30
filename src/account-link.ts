// Where the menus' Account link goes. Discord can't send a login back into the
// Android app, so there is no link there.

const inApp = typeof window !== 'undefined' && ('Capacitor' in window || (location.protocol === 'https:' && location.hostname === 'localhost'));

export const ACCOUNT_LINK: string | null = import.meta.env.VITE_APP_MODE === 'kpop' || inApp ? null : 'account.html';
