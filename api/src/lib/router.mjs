// Minimal router: patterns like '/trips/:id/members/:sub'.
export function createRouter() {
  const routes = [];
  const add = (method, pattern, handler, opts = {}) => {
    const names = [];
    const re = new RegExp('^' + pattern.replace(/\/:([A-Za-z]+)/g, (_, n) => { names.push(n); return '/([^/]+)'; }) + '/?$');
    routes.push({ method, pattern, re, names, handler, public: !!opts.public });
  };
  const match = (method, path) => {
    let pathMatched = false;
    for (const r of routes) {
      const m = r.re.exec(path);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params = {};
      try {
        r.names.forEach((n, i) => { params[n] = decodeURIComponent(m[i + 1]); });
      } catch { return { route: null, pathMatched: true }; }
      return { route: r, params };
    }
    return { route: null, pathMatched };
  };
  return { add, match, routes,
    get: (p, h, o) => add('GET', p, h, o), post: (p, h, o) => add('POST', p, h, o),
    put: (p, h, o) => add('PUT', p, h, o), delete: (p, h, o) => add('DELETE', p, h, o) };
}
