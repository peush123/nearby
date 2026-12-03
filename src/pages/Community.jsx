import { useEffect, useState } from 'react';
import { community } from '../api';
import { useApp } from '../appContext';
import { ago } from '../utils';

export default function Community() {
  const { user, openAuth, needLogin, toast } = useApp();
  const [posts, setPosts] = useState(null);   // null = loading
  const [error, setError] = useState('');
  const [more, setMore] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(null);     // post id whose comments are shown

  const load = async () => {
    setError('');
    try { const l = await community.posts(); setPosts(l); setMore(l.length === 20); } catch (e) { setError(e.message); }
  };
  useEffect(() => { load(); }, [user?.id]); // eslint-disable-line

  const loadMore = async () => {
    try { const l = await community.posts(posts[posts.length - 1].id); setPosts([...posts, ...l]); setMore(l.length === 20); } catch (e) { toast(e.message); }
  };
  const post = async () => {
    setBusy(true);
    try { await community.create(text.trim()); setText(''); load(); } catch (e) { toast(e.message); } finally { setBusy(false); }
  };
  const like = (id) => needLogin(async () => { try { await community.toggleLike(id); load(); } catch (e) { toast(e.message); } });
  const remove = async (id) => { if (confirm('Delete this post?')) { try { await community.remove(id); load(); } catch (e) { toast(e.message); } } };
  const report = (id) => needLogin(async () => { try { await community.report(id, 'Reported by user'); toast('Thanks. We will review this post.'); } catch (e) { toast(e.message); } });
  const block = (p) => needLogin(async () => {
    if (!confirm(`Hide all posts from ${p.user}?`)) return;
    try { await community.block(p.userId); toast(`${p.user} is blocked`); load(); } catch (e) { toast(e.message); }
  });

  return (
    <>
      <h2 style={{ marginBottom: 14 }}>Community</h2>
      {user ? (
        <div className="panel stack">
          <label htmlFor="np">Share with your neighbours</label>
          <textarea id="np" rows="3" maxLength="280" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask for a recommendation, share news or post an offer" />
          <div className="row sp"><span className="muted">{text.length} / 280</span><button className="btn" disabled={!text.trim() || busy} onClick={post}>Post</button></div>
        </div>
      ) : (
        <div className="panel row sp"><span>Sign in to post and comment.</span><button className="btn" onClick={() => openAuth('in')}>Sign in</button></div>
      )}
      {error && <div className="panel stack"><p className="err">{error}</p><button className="btn ghost" onClick={load}>Try again</button></div>}
      {!posts && !error && <p className="muted">Loading…</p>}
      {posts?.length === 0 && <div className="panel"><h3>No posts yet</h3><p className="muted">Be the first to post.</p></div>}
      {posts?.map((p) => (
        <article key={p.id} className="panel">
          <div className="row"><div className="av">{p.user[0]}</div><div><strong>{p.user}</strong><div className="muted">{ago(p.createdAt)}</div></div></div>
          <p>{p.text}</p> {/* React escapes this text, so user posts cannot inject HTML. Keep it that way: never use dangerouslySetInnerHTML. */}
          <div className="acts">
            <button className={p.liked ? 'on' : ''} aria-pressed={p.liked} onClick={() => like(p.id)}>{p.liked ? '♥' : '♡'} {p.likes}</button>
            <button onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}>💬 {p.comments}</button>
            {p.mine
              ? <button onClick={() => remove(p.id)}>Delete</button>
              : <><button onClick={() => report(p.id)}>Report</button><button onClick={() => block(p)}>Block</button></>}
          </div>
          {open === p.id && <Comments post={p} onAdded={load} />}
        </article>
      ))}
      {more && <p style={{ textAlign: 'center' }}><button className="btn ghost" onClick={loadMore}>Load more</button></p>}
    </>
  );
}

function Comments({ post, onAdded }) {
  const { user, openAuth, toast } = useApp();
  const [list, setList] = useState(null);
  const [text, setText] = useState('');
  const load = () => community.comments(post.id).then(setList).catch((e) => toast(e.message));
  useEffect(() => { load(); }, [post.id]); // eslint-disable-line
  const send = async (e) => {
    e.preventDefault();
    try { await community.addComment(post.id, text.trim()); setText(''); load(); onAdded(); } catch (x) { toast(x.message); }
  };
  return (
    <div className="stack" style={{ borderTop: '1px solid var(--line)', marginTop: 10, paddingTop: 10 }}>
      {!list && <span className="muted">Loading…</span>}
      {list?.length === 0 && <span className="muted">No comments yet.</span>}
      {list?.map((c) => <div key={c.id}><strong>{c.user}</strong> <span className="muted">{ago(c.createdAt)}</span><div>{c.text}</div></div>)}
      {user
        ? <form className="row" onSubmit={send}><input aria-label="Write a comment" maxLength="280" placeholder="Write a comment" value={text} onChange={(e) => setText(e.target.value)} /><button className="btn" disabled={!text.trim()}>Send</button></form>
        : <button className="btn ghost" onClick={() => openAuth('in')}>Sign in to comment</button>}
    </div>
  );
}
