// Protect against a stalled request, not the total transfer duration.
export async function fetchAsset(fetcher, url, options = {}, idleMs = 90000) {
  const controller = new AbortController();
  let timer;
  function progress() {
    clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), idleMs);
  }
  progress();
  try {
    const response = await fetcher(url, { ...options, signal: controller.signal });
    if (!response.ok || !response.body) {
      clearTimeout(timer);
      return response;
    }
    progress();
    const reader = response.body.getReader();
    // Only used by consumers that immediately read the JSON or binary body.
    // Forward chunks once instead of buffering a duplicate response.
    return new Response(new ReadableStream({
      async pull(stream) {
        try {
          const { done, value } = await reader.read();
          if (done) { clearTimeout(timer); stream.close(); return; }
          progress();
          stream.enqueue(value);
        } catch (error) { clearTimeout(timer); stream.error(error); }
      },
      cancel(reason) { clearTimeout(timer); return reader.cancel(reason); },
    }), { status: response.status, headers: response.headers });
  } catch (error) {
    clearTimeout(timer);
    throw error;
  }
}
