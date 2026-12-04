import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap-grid.min.css';
import './styles.css';

const apiBase = (import.meta.env.VITE_API_BASE_URL || 'https://nau-web-ii-production.up.railway.app').replace(/\/$/, '');
const sessionKey = 'nau-recipe-session';
const dietaryOptions = ['Vegetarian', 'Vegan', 'Gluten Free', 'High Protein', 'Dairy Free'];

async function api(path, { body, token, signal, method } = {}) {
  const response = await fetch(apiBase + '/api' + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: body && JSON.stringify(body),
    signal,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(response.status === 401 && token
      ? 'Your session expired. Sign in again to submit a recipe.'
      : data?.error || 'The recipe service could not complete your request.');
  }
  if (!data) throw new Error('The recipe service returned an empty response.');
  return data;
}

function useRecipeData(path, token) {
  const [result, setResult] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    api(path, { signal: controller.signal, token }).then(
      data => setResult({ data }),
      error => {
        if (!controller.signal.aborted) setResult({ error: error.message });
      },
    );
    return () => controller.abort();
  }, [path, token]);
  return result || {};
}

function Feedback({ error, children }) {
  return error ? <p role="alert" className="error">{error}</p> : <p role="status">{children}</p>;
}

function RecipePhoto({ recipe }) {
  const [failed, setFailed] = useState(false);
  const url = recipe.image_url;
  if (url && /^(https?:\/\/|data:image\/jpeg;base64,)/i.test(url) && !failed) {
    return <img className="recipe-photo" src={url} alt={recipe.title} onError={() => setFailed(true)} />;
  }
  return null;
}

function RecipeMeta({ recipe }) {
  const items = [
    recipe.cooking_time_minutes != null ? recipe.cooking_time_minutes + ' min' : null,
    recipe.difficulty, recipe.cuisine, recipe.meal_category,
    ...(recipe.dietary_tags || []),
  ].filter(Boolean);
  return <div className="tags">{items.map((item, index) => <span key={index}>{item}</span>)}</div>;
}

function RecipeGrid({ recipes, empty }) {
  if (!recipes.length) return <p>{empty}</p>;
  return <div className="row row-cols-1 row-cols-sm-2 row-cols-lg-3 g-3">{recipes.map(recipe => (
    <div className="col" key={recipe.id}><article className="recipe-card h-100">
      <a href={'#/recipes/' + recipe.id}>
        <RecipePhoto recipe={recipe} />
        <div className="card-copy">
          <h2>{recipe.title}</h2>
          {recipe.average_rating != null && <p className="rating-summary">★ {Number(recipe.average_rating).toFixed(1)} ({recipe.rating_count})</p>}
          <RecipeMeta recipe={recipe} />
        </div>
      </a>
    </article></div>
  ))}</div>;
}

function Feed({ browse }) {
  const [filters, setFilters] = useState({ search: '', ingredient: '', cuisine: '', diet: '', maxTime: '', difficulty: '' });
  const [applied, setApplied] = useState(filters);
  const query = new URLSearchParams(Object.entries(applied).filter(([, value]) => value)).toString();
  const { data, error } = useRecipeData('/recipes' + (query ? '?' + query : ''));
  return <>
    <div className="page-heading">
      <h1>{browse ? 'Recipes' : 'Recipe feed'}</h1>
      <a className="button" href="#/new-recipe">Create a recipe</a>
    </div>
    {browse && <form className="panel filters" onSubmit={event => { event.preventDefault(); setApplied(filters); }}>
      <div className="filter-grid row row-cols-1 row-cols-sm-2 row-cols-lg-3 gx-3">
        <label>Search recipes <input value={filters.search} onChange={e => setFilters({ ...filters, search: e.target.value })} placeholder="Title, description, or instructions" /></label>
        <label>Ingredient <input value={filters.ingredient} onChange={e => setFilters({ ...filters, ingredient: e.target.value })} placeholder="e.g. tomato" /></label>
        <label>Cuisine <input value={filters.cuisine} onChange={e => setFilters({ ...filters, cuisine: e.target.value })} /></label>
        <label>Diet <select value={filters.diet} onChange={e => setFilters({ ...filters, diet: e.target.value })}><option value="">Any diet</option>{dietaryOptions.map(value => <option key={value}>{value}</option>)}</select></label>
        <label>Maximum minutes <input type="number" min="1" value={filters.maxTime} onChange={e => setFilters({ ...filters, maxTime: e.target.value })} /></label>
        <label>Difficulty <select value={filters.difficulty} onChange={e => setFilters({ ...filters, difficulty: e.target.value })}><option value="">Any difficulty</option><option>Easy</option><option>Medium</option><option>Hard</option></select></label>
      </div>
      <div className="actions"><button>Apply filters</button><button type="button" className="secondary" onClick={() => { const reset = { search: '', ingredient: '', cuisine: '', diet: '', maxTime: '', difficulty: '' }; setFilters(reset); setApplied(reset); }}>Clear</button></div>
    </form>}
    {data ? <RecipeGrid recipes={data} empty={query ? "No recipes match these filters. Try clearing a filter." : "No recipes have been shared yet."} />
      : <Feedback error={error}>Loading recipes…</Feedback>}
  </>;
}

function Interactions({ id, session, recipe }) {
  const [rating, setRating] = useState(recipe.viewer_rating || 0);
  const [comment, setComment] = useState('');
  const { data: comments, error: commentsError } = useRecipeData('/recipes/' + id + '/comments');
  const [posted, setPosted] = useState([]);
  const reviews = [...posted, ...(comments || []).filter(item => !posted.some(review => review.id === item.id))];
  const [saved, setSaved] = useState(Boolean(recipe.saved));
  const [message, setMessage] = useState('');
  async function requireSession(action) {
    if (!session) { location.hash = '/login?next=/recipes/' + id; return; }
    try { await action(); } catch (failure) { setMessage(failure.message); }
  }
  return <section className="panel interactions">
    <h2>Rate and review this recipe</h2>
    <fieldset>
      <legend>Rate this recipe</legend>
      <div className="choices">{[1, 2, 3, 4, 5].map(value => (
        <label key={value}><input type="radio" name="rating" value={value} checked={rating === value} onChange={() => requireSession(async () => { await api('/recipes/' + id + '/ratings', { token: session.token, body: { rating: value } }); setRating(value); setMessage('Rating saved.'); })} /> {value} ★</label>
      ))}</div>
      <label>Write a review<textarea maxLength={2000} rows="3" value={comment} onChange={e => setComment(e.target.value)} /></label>
      <div className="actions">
        <button type="button" onClick={() => requireSession(async () => { if (!comment.trim()) throw new Error('Write a comment before posting.'); const created = await api('/recipes/' + id + '/comments', { token: session.token, body: { content: comment.trim() } }); setPosted(previous => [{ ...created.comment, author: session.user.username }, ...previous]); setComment(''); setMessage('Review posted.'); })}>Post review</button>
        <button type="button" className="secondary" onClick={() => requireSession(async () => { const result = await api('/recipes/' + id + '/save', { token: session.token, method: saved ? 'DELETE' : 'POST' }); setSaved(result.saved); setMessage(result.saved ? 'Recipe saved.' : 'Recipe removed from saved recipes.'); })}>{saved ? 'Remove saved recipe' : 'Save recipe'}</button>
      </div>
    </fieldset>
    {message && <Feedback>{message}</Feedback>}
    <h2>Reviews</h2>
    {commentsError && <Feedback error={commentsError} />}
    {!comments && !commentsError && <Feedback>Loading reviews…</Feedback>}
    {comments && !reviews.length && <p>No reviews yet.</p>}
    <div className="comment-list">{reviews.map(item => <article className="comment" key={item.id}><strong>{item.author}</strong><p>{item.content}</p></article>)}</div>
  </section>;
}

function RecipeDetail({ id, session, editing }) {
  const { data: recipe, error } = useRecipeData('/recipes/' + id);
  if (!recipe) return <Feedback error={error}>Loading recipe…</Feedback>;
  const owner = session && String(session.user.id) === String(recipe.user_id);
  if (editing) return owner
    ? <RecipeForm recipe={recipe} session={session} />
    : <p role="alert">Sign in as the recipe author to open the edit form.</p>;
  return <>
    <article className="panel detail">
      <div className="detail-heading">
        <h1>{recipe.title}</h1>
        {(recipe.username || recipe.author) && <p>By {recipe.username || recipe.author}</p>}
        <RecipeMeta recipe={recipe} />
        {recipe.description && <p>{recipe.description}</p>}
      </div>
      <div className="row gx-4">
      <div className="col-12 col-md-5">
        <RecipePhoto recipe={recipe} />
        <h2>Ingredients</h2>
        <ul>{recipe.ingredients.map((item, index) => <li key={index}>{item}</li>)}</ul>
      </div>
      <div className="col-12 col-md-7">
        <h2>Instructions</h2>
        <ol>{lines(recipe.instructions).map((step, index) => <li key={index}>{step.replace(/^\d+[.)]\s+/, '')}</li>)}</ol>
        {owner && <div className="actions"><a className="button secondary" href={'#/recipes/' + id + '/edit'}>Edit recipe</a><button className="danger" onClick={async () => { if (!confirm('Delete this recipe? This cannot be undone.')) return; try { await api('/recipes/' + id, { token: session.token, method: 'DELETE' }); location.hash = '/profile'; } catch (failure) { alert(failure.message); } }}>Delete recipe</button></div>}
      </div>
      </div>
    </article>
    <Interactions id={id} session={session} recipe={recipe} />
  </>;
}

function lines(value) {
  return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
}

function readPhoto(file) {
  if (!file?.size) return Promise.resolve(null);
  if (file.type !== 'image/jpeg' || file.size > 60_000) {
    throw new Error('Choose a JPEG photo no larger than 60 KB.');
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('The photo could not be opened.'));
    reader.readAsDataURL(file);
  });
}

function RecipeForm({ recipe, session }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (!session) return <section className="panel narrow">
    <h1>Create a new recipe</h1>
    <p>Sign in to share a recipe.</p>
    <a className="button" href="#/login?next=/new-recipe">Sign in</a>
  </section>;
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const ingredients = lines(form.get('ingredients'));
    const title = form.get('title').trim();
    const instructions = form.get('instructions').trim();
    if (!title || !instructions || !ingredients.length) {
      setError('Enter a title, at least one ingredient, and cooking instructions.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const payload = {
        title, instructions, ingredients,
        dietary_tags: form.getAll('dietary_tags'),
        meal_category: form.get('meal_category').trim() || null,
        cuisine: form.get('cuisine').trim() || null,
        cooking_time_minutes: form.get('cooking_time_minutes') ? Number(form.get('cooking_time_minutes')) : null,
        difficulty: form.get('difficulty') || null,
        image_url: await readPhoto(form.get('photo')),
      };
      const result = await api(recipe ? '/recipes/' + recipe.id : '/recipes', {
        token: session.token,
        body: payload,
        method: recipe ? 'PUT' : 'POST',
      });
      location.hash = '/recipes/' + (result.recipe?.id || recipe.id);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  const tags = [...new Set([...dietaryOptions, ...(recipe?.dietary_tags || [])])];
  return <section className="panel">
    <h1>{recipe ? 'Edit recipe' : 'Create a new recipe'}</h1>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <label>Recipe title <input name="title" required maxLength="200" defaultValue={recipe?.title} /></label>
        <div className="row row-cols-1 row-cols-md-2 gx-4">
          <div>
            <fieldset>
              <legend>Dietary tags</legend>
              <div className="choices">{tags.map(tag => (
                <label key={tag}><input type="checkbox" name="dietary_tags" value={tag}
                  defaultChecked={recipe?.dietary_tags?.includes(tag)} /> {tag}</label>
              ))}</div>
            </fieldset>
            <label>Meal category <input name="meal_category" defaultValue={recipe?.meal_category ?? ''} /></label>
            <label>Cuisine <input name="cuisine" defaultValue={recipe?.cuisine ?? ''} /></label>
            <label>Recipe photo (JPEG, up to 60 KB) <input type="file" name="photo" accept="image/jpeg" /></label>
            <label>Cooking time in minutes <input name="cooking_time_minutes" type="number" min="1" max="2147483647"
              defaultValue={recipe?.cooking_time_minutes ?? ''} /></label>
            <label>Difficulty <select name="difficulty" defaultValue={recipe?.difficulty ?? ''}>
              <option value="">Select difficulty</option>
              {Array.from(new Set(['Easy', 'Medium', 'Hard', recipe?.difficulty].filter(Boolean)))
                .map(value => <option key={value}>{value}</option>)}
            </select></label>
          </div>
          <div>
            <label>Ingredients (one per line) <textarea name="ingredients" rows="7" required
              defaultValue={recipe?.ingredients?.join('\n')} /></label>
            <label>Instructions (one step per line) <textarea name="instructions" rows="7" required
              defaultValue={recipe?.instructions} /></label>
          </div>
        </div>
        <div className="actions">
          <button type="submit">
            {busy ? 'Saving…' : recipe ? 'Save changes' : 'Create recipe'}
          </button>
          <a href={recipe ? '#/recipes/' + recipe.id : '#/'}>Cancel</a>
        </div>
      </fieldset>
      {error && <Feedback error={error} />}
    </form>
  </section>;
}

function AccountForm({ register, next, onLogin }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    if (register) body.username = body.username.trim();
    body.email = body.email.trim();
    if (register && !body.username) {
      setError('Enter a username.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      if (register) {
        await api('/register', { body });
        location.hash = '/login?' + new URLSearchParams({ created: '1', ...(next && { next }) });
      } else {
        onLogin(await api('/login', { body }));
        location.hash = next || '/profile';
      }
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }
  const suffix = next ? '?' + new URLSearchParams({ next }) : '';
  return <section className="panel narrow">
    <h1>{register ? 'Create an account' : 'Sign in'}</h1>
    {!register && location.hash.includes('created=1') && <p role="status">Account created. Sign in to continue.</p>}
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        {register && <label>Username <input name="username" autoComplete="username" maxLength="50" required /></label>}
        <label>Email <input name="email" type="email" autoComplete={register ? 'email' : 'username'} required /></label>
        <label>Password <input name="password" type="password" minLength={register ? 8 : undefined}
          autoComplete={register ? 'new-password' : 'current-password'} required /></label>
        <button>{busy ? 'Please wait…' : register ? 'Create account' : 'Sign in'}</button>
      </fieldset>
    </form>
    {error && <Feedback error={error} />}
    <p><a href={(register ? '#/login' : '#/new-user') + suffix}>
      {register ? 'Already have an account? Sign in' : 'New user? Create an account'}
    </a></p>
  </section>;
}

function Profile({ session }) {
  const [saved, setSaved] = useState(false);
  // The shared API returns all recipes from this endpoint. Filtering here keeps
  // the profile compatible with the deployed Phase 2 backend.
  const { data, error } = useRecipeData('/recipes');
  const savedData = useRecipeData('/profile/saved', session.token);
  const owned = (data || []).filter((recipe) => Number(recipe.user_id) === Number(session.user.id));
  return <>
    <section className="panel profile">
      <div className="avatar" aria-hidden="true">{session.user.username.slice(0, 1).toUpperCase()}</div>
      <div>
        <h1>{session.user.username}</h1>
        {owned && <p>{owned.length} {owned.length === 1 ? 'recipe' : 'recipes'}</p>}
        {session.user.bio && <p>{session.user.bio}</p>}
      </div>
    </section>
    <div className="actions profile-actions" aria-label="Recipe collection">
      <button aria-pressed={!saved} className={saved ? 'secondary' : ''} onClick={() => setSaved(false)}>My recipes</button>
      <button aria-pressed={saved} className={saved ? '' : 'secondary'} onClick={() => setSaved(true)}>Saved recipes</button>
      <a href="#/new-recipe">Create a recipe</a>
    </div>
    {saved ? (savedData.data ? <RecipeGrid recipes={savedData.data} empty="You have not saved any recipes yet." /> : <Feedback error={savedData.error}>Loading saved recipes…</Feedback>)
      : data ? <RecipeGrid recipes={owned} empty="You have not shared any recipes yet." />
      : <Feedback error={error}>Loading your recipes…</Feedback>}
  </>;
}

function readSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem(sessionKey));
    return session?.token && session?.user?.username && session.expires > Date.now() ? session : null;
  } catch {
    return null;
  }
}

function App() {
  const [route, setRoute] = useState(location.hash.slice(1) || '/');
  const [session, setSession] = useState(readSession);
  useEffect(() => {
    const navigate = () => {
      setRoute(location.hash.slice(1) || '/');
      window.scrollTo(0, 0);
    };
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  function updateSession(data) {
    const value = data && { token: data.token, user: data.user, expires: Date.now() + 86400000 };
    try {
      if (value) sessionStorage.setItem(sessionKey, JSON.stringify(value));
      else sessionStorage.removeItem(sessionKey);
    } catch {}
    setSession(value);
  }
  const [path, search] = route.split('?');
  const requestedNext = new URLSearchParams(search).get('next');
  const next = requestedNext === '/new-recipe' ? requestedNext : null;
  const match = /^\/recipes\/(\d+)(\/edit)?$/.exec(path);
  let page;
  if (path === '/' || path === '/recipes') page = <Feed browse={path === '/recipes'} />;
  else if (match) page = <RecipeDetail id={match[1]} editing={Boolean(match[2])} session={session} />;
  else if (path === '/new-recipe') page = <RecipeForm session={session} />;
  else if (path === '/login' || path === '/new-user') {
    page = <AccountForm register={path === '/new-user'} next={next} onLogin={updateSession} />;
  } else if (path === '/profile') {
    page = session ? <Profile session={session} /> : <AccountForm onLogin={updateSession} />;
  } else page = <section><h1>Page not found</h1><a href="#/">Back to home</a></section>;

  return <>
    <header>
      <a className="brand" href="#/">Recipe Sharing Platform</a>
      <nav aria-label="Main navigation">
        <a href="#/" aria-current={path === '/' ? 'page' : undefined}>Home</a>
        <a href="#/recipes" aria-current={path.startsWith('/recipes') ? 'page' : undefined}>Recipes</a>
        <a href="#/profile" aria-current={path === '/profile' ? 'page' : undefined}>My recipes</a>
        {session ? <button className="secondary" onClick={() => { updateSession(null); location.hash = '/'; }}>Sign out</button>
          : <a href="#/login" aria-current={path === '/login' ? 'page' : undefined}>Sign in</a>}
      </nav>
    </header>
    <main className="container" key={route}>{page}</main>
  </>;
}

createRoot(document.getElementById('root')).render(<App />);
