// One deadline covers sign-in token retrieval, the request and response body.
// Sharing only in-flight token reads avoids duplicate refresh work without
// keeping a second token cache outside the authentication provider.
export function createPortalRequester(apiUrl, fetcher = (...args) => fetch(...args)) {
  const pendingTokens = new WeakMap();

  function tokenRead(user) {
    if (!user || typeof user.getIdToken !== 'function') {
      const error = new Error('Please log out and sign in again to continue.');
      error.code = 'AUTHENTICATION_REQUIRED';
      throw error;
    }
    let entry = pendingTokens.get(user);
    if (!entry) {
      entry = { promise: Promise.resolve().then(() => user.getIdToken()) };
      pendingTokens.set(user, entry);
      const clear = () => { if (pendingTokens.get(user) === entry) pendingTokens.delete(user); };
      entry.promise.then(clear, clear);
    }
    return entry;
  }

  return async function request(path, user, options = {}) {
    const { timeout = 30000, responseType, ...fetchOptions } = options;
    const controller = new AbortController();
    let phase = 'authentication';
    let entry;
    let timer;
    const expired = () => {
      const error = new Error(phase === 'authentication'
        ? 'Your sign-in is taking too long. Please log out and sign in again, then retry.'
        : 'The request timed out. Please retry.');
      error.code = phase === 'authentication' ? 'AUTHENTICATION_TIMEOUT' : 'REQUEST_TIMEOUT';
      return error;
    };
    const deadline = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        if (entry && pendingTokens.get(user) === entry) pendingTokens.delete(user);
        reject(expired());
        controller.abort();
      }, timeout);
    });

    async function perform() {
      let token;
      try {
        entry = tokenRead(user);
        token = await entry.promise;
      } catch (cause) {
        if (cause?.code === 'AUTHENTICATION_REQUIRED') throw cause;
        const error = new Error('Your sign-in could not be refreshed. Please log out and sign in again.');
        error.code = 'AUTHENTICATION_REQUIRED';
        throw error;
      }
      // Token retrieval cannot be cancelled. A late token must never start a
      // request after its caller has already timed out or signed out.
      if (controller.signal.aborted) throw expired();
      if (typeof token !== 'string' || !token.trim()) {
        const error = new Error('Please log out and sign in again to continue.');
        error.code = 'AUTHENTICATION_REQUIRED';
        throw error;
      }
      phase = 'request';
      let response;
      try {
        response = await fetcher(`${apiUrl}${path}`, {
          ...fetchOptions, signal: controller.signal,
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...fetchOptions.headers },
        });
      } catch (cause) {
        if (controller.signal.aborted || cause.name === 'AbortError') throw expired();
        throw new Error('Cannot reach the UIABO service. Check your connection and try again.');
      }
      phase = 'response';
      if (response.ok && responseType === 'blob') return await response.blob();
      const data = await response.json().catch(() => null);
      if (controller.signal.aborted) throw expired();
      if (!response.ok) {
        const detail = data?.detail;
        const error = new Error((typeof detail === 'object' && detail?.message)
          || (typeof detail === 'string' && detail) || 'The UIABO backend could not complete this request.');
        error.status = response.status;
        error.code = detail?.error_code;
        throw error;
      }
      return data;
    }

    try { return await Promise.race([perform(), deadline]); }
    finally { clearTimeout(timer); }
  };
}
