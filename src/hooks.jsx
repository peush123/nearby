import { useEffect, useState } from 'react';

// Loads data from an api.js function. Usage: const posts = useLoad(community.posts, [user?.email])
export function useLoad(fn, deps = []) {
  const [s, set] = useState({ data: null, error: '' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let ok = true;
    fn().then((d) => ok && set({ data: d, error: '' })).catch((e) => ok && set({ data: null, error: e.message }));
    return () => { ok = false; };
    // eslint-disable-next-line
  }, [...deps, tick]);
  return { ...s, reload: () => setTick((t) => t + 1) };
}

// Shows loading / error / content for a useLoad() result
export function Async({ state, children }) {
  if (state.error) return <div className="panel stack"><p className="err">{state.error}</p><button className="btn ghost" onClick={state.reload}>Try again</button></div>;
  if (!state.data) return <p className="muted">Loading…</p>;
  return children(state.data);
}
