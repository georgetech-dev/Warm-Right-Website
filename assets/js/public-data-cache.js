(function () {
  const PREFIX = 'warmright-public-cache:';
  const pending = new Map();

  function read(key) {
    try {
      const raw = sessionStorage.getItem(PREFIX + key);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      return parsed;
    } catch (_) {
      return null;
    }
  }

  function write(key, value) {
    try {
      sessionStorage.setItem(PREFIX + key, JSON.stringify({
        savedAt: Date.now(),
        value
      }));
    } catch (_) {
      // Ignore storage issues and continue without cache.
    }
  }

  async function fetch(key, ttlMs, loader) {
    const cached = read(key);
    if (cached && (Date.now() - Number(cached.savedAt || 0)) < ttlMs) {
      return cached.value;
    }

    if (pending.has(key)) return pending.get(key);

    const request = Promise.resolve()
      .then(loader)
      .then(value => {
        write(key, value);
        pending.delete(key);
        return value;
      })
      .catch(error => {
        pending.delete(key);
        throw error;
      });

    pending.set(key, request);
    return request;
  }

  function clear(key) {
    sessionStorage.removeItem(PREFIX + key);
  }

  function clearPrefix(prefix) {
    try {
      Object.keys(sessionStorage)
        .filter(key => key.startsWith(PREFIX + prefix))
        .forEach(key => sessionStorage.removeItem(key));
    } catch (_) {
      // Ignore storage issues.
    }
  }

  window.WarmRightPublicCache = { fetch, clear, clearPrefix };
}());
