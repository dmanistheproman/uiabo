import { File } from 'expo-file-system';

const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://10.0.2.2:8000').replace(/\/$/, '');

async function accountRequest(path, user, options = {}) {
  const { timeout: timeoutMs = 20000, timeoutMessage, responseType = 'json', ...fetchOptions } = options;
  const token = await user.getIdToken(true);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const isFormData = options.body instanceof FormData;

  let response;
  let data;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...fetchOptions,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${token}`,

        // Do not set Content-Type for FormData
        // fetch will set the multipart boundary automatically
        ...(isFormData ? {} : {'Content-Type': 'application/json'}),
        ...options.headers,
      },
    });
    // Removing a saved image intentionally returns no content.
    if (response.ok && response.status === 204) return null;
    // Use the same authenticated transport for private image bytes. Keep the
    // timeout active until the body arrives, and parse API errors below.
    if (response.ok && responseType === 'blob') return await response.blob();
    // fetch resolves when headers arrive. JSON can still stall or be
    // interrupted, so its body must share the same deadline as the request.
    try {
      data = await response.json();
    } catch (error) {
      if (controller.signal.aborted || error.name === 'AbortError') throw error;
      if (error.name !== 'SyntaxError') throw error;
      data = null;
    }
  } catch (error) {
    if (controller.signal.aborted || error.name === 'AbortError') {
      const failure = new Error(timeoutMessage || (path === '/analysis/ocr' ? 'Reading the image took too long. No check was used. Try a clearer crop or retry shortly.' : 'The request is taking longer than expected. Open Results before retrying; your check may have finished.'));
      failure.retryable = true;
      throw failure;
    }
    const failure = new Error(
      'Cannot reach UIABO. Check your connection and try again.',
    );
    failure.retryable = true;
    throw failure;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    const detail = data?.detail;
    const message =
      (typeof detail === 'object' && detail?.message) ||
      (typeof detail === 'string' && detail) ||
      'The UIABO server could not complete this request.';
    const error = new Error(message);
    error.status = response.status;
    error.code = detail?.error_code;
    throw error;
  }
  if (data === null || data === undefined) {
    throw new Error('UIABO returned an incomplete response. Open Results before retrying; your check may have finished.');
  }
  return data;
}

export function ensureProfile(user, name) {
  return accountRequest('/account/me', user, {
    body: JSON.stringify({ name }),
    method: 'PUT',
    timeout: 45000,
    timeoutMessage: 'Connecting to your account is taking longer than expected. Please try again.',
  });
}

export async function getProfile(user, { shouldContinue = () => true } = {}) {
  // Retry only this read. Never automatically replay analyses, payments,
  // deletion or profile writes after a response might have been lost.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      return await accountRequest('/account/me', user, {
        timeout: 45000,
        timeoutMessage: 'Connecting to your account is taking longer than expected. Please try again.',
      });
    } catch (error) {
      const transient = error.retryable || error.code === 'auth/network-request-failed'
        || [408, 429, 500, 502, 503, 504].includes(error.status);
      if (attempt !== 0 || !transient || !shouldContinue()) throw error;
      await new Promise(resolve => setTimeout(resolve, 1000));
      if (!shouldContinue()) throw error;
    }
  }
}

export function getDemoPaymentOffer(user) {
  return accountRequest('/account/demo-payment', user);
}

export function completeDemoPayment(user) {
  return accountRequest('/account/demo-payment', user, {
    method: 'POST', body: JSON.stringify({ confirm_demo: true }),
  });
}

export function checkText(user, text, requestKey, inputSource = 'text') {
  return accountRequest('/analysis/text', user, {
    // Claim (90s), retrieval (65s), assessment (65s), plus transport/storage.
    method: 'POST', body: JSON.stringify({ text, input_source: inputSource }), timeout: 240000,
    headers: { 'Idempotency-Key': requestKey },
  });
}

export function getResults(user, cursor) {
  return accountRequest(`/analysis/results${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`, user);
}

export function readImageText(user, imageBase64) {
  return accountRequest('/analysis/ocr', user, {
    method: 'POST', body: JSON.stringify({ image_base64: imageBase64 }), timeout: 150000,
  });
}

export function checkLink(user, url, requestKey) {
  return accountRequest('/analysis/link-safety', user, {
    method: 'POST', body: JSON.stringify({ url }), timeout: 45000,
    headers: { 'Idempotency-Key': requestKey },
  });
}

export function getResult(user, resultId) {
  return accountRequest(`/analysis/results/${encodeURIComponent(resultId)}`, user);
}

export function reportResult(user, resultId, reason, detail) {
  return accountRequest(`/analysis/results/${encodeURIComponent(resultId)}/report`, user, {
    method: 'POST', body: JSON.stringify({ reason, detail }),
  });
}

export function submitFeedback(user, category, rating, comments) {
  return accountRequest('/account/feedback', user, {
    method: 'POST', body: JSON.stringify({ category, rating, comments }),
  });
}

export function checkDeepfakeAI_Image(user, image, requestKey) {
  const file = new File(image.uri);

  const formData = new FormData();
  formData.append('image', file);
  formData.append(
    'filename',
    image.fileName || file.name || 'image',
  );

  return accountRequest('/analysis/deepfakeAI', user, {
    method: 'POST',
    body: formData,
    timeout: 240000,
    headers: { 'Idempotency-Key': requestKey },
  });
}

export function checkImageContext(user, image, requestKey, caption = '') {
  const file = new File(image.uri);

  const formData = new FormData();

  formData.append('image', file);
  if (caption.trim()) formData.append('caption', caption.trim());
  formData.append(
    'filename',
    image.fileName || file.name || 'image',
  );

  return accountRequest('/analysis/image-context', user, {
    method: 'POST',
    body: formData,
    timeout: 240000,
    headers: {
      'Idempotency-Key': requestKey,
    },
  });
}

export { API_URL };


export function deleteSavedImage(user, resultId) {
  return accountRequest(`/analysis/results/${encodeURIComponent(resultId)}/image`, user, {
    method: 'DELETE', timeout: 45000,
  });
}

export async function savedImageSource(user, resultId) {
  // Expo Go's native image loader can omit Authorization even with an array
  // source. Fetch privately through our normal API connection, then display
  // the bytes in memory. Never put tokens in URLs or create public image links.
  const blob = await accountRequest(`/analysis/results/${encodeURIComponent(resultId)}/image`, user, {
    responseType: 'blob', timeout: 45000,
    timeoutMessage: 'Loading the saved image took too long. Please reload it.',
    headers: { Accept: 'image/jpeg, image/png' },
  });
  try {
    if (!['image/jpeg', 'image/png'].includes(blob.type) || !blob.size || blob.size > 10 * 1024 * 1024) {
      throw new Error('The server did not return a supported saved image. Please reload it.');
    }
    const uri = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      const failed = () => reject(new Error('The saved image could not be read. Please reload it.'));
      reader.onerror = failed;
      reader.onabort = failed;
      reader.onload = () => typeof reader.result === 'string' && reader.result.startsWith(`data:${blob.type};base64,`)
        ? resolve(reader.result) : failed();
      reader.readAsDataURL(blob);
    });
    return { uri };
  } finally {
    // React Native blobs own native memory; browsers have no close method.
    blob.close?.();
  }
}


export function requestAccountDeletion(user) {
  return accountRequest('/account/me', user, {
    method: 'DELETE', timeout: 30000,
    timeoutMessage: 'We could not confirm whether deletion was requested. Retry to confirm; your account may already be unavailable.',
  });
}
