import { useEffect, useRef, useState } from 'react';
import { BRAND } from '../config';

let mapsLoading;
function loadMaps() {
  if (window.google?.maps?.importLibrary) return Promise.resolve();
  mapsLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(BRAND.mapsKey)}&loading=async&v=weekly`;
    s.async = true; s.onload = resolve;
    s.onerror = () => { mapsLoading = null; reject(new Error('Maps failed to load')); };
    document.head.appendChild(s);
  });
  return mapsLoading;
}

// Address input. With VITE_GOOGLE_MAPS_KEY: Google Places autocomplete (saves coordinates).
// Without a key: a plain text box plus "Use my current location". onChange({ address, lat, lng }).
export default function AddressField({ onChange }) {
  const box = useRef(null);
  const [mapsOk, setMapsOk] = useState(!!BRAND.mapsKey);
  const [picked, setPicked] = useState(null);   // { formatted, lat, lng }
  const [details, setDetails] = useState('');   // flat / house number / landmark
  const [text, setText] = useState('');         // used when maps is off
  const [pos, setPos] = useState(null);         // GPS position
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!BRAND.mapsKey || picked) return;
    let dead = false; let el;
    loadMaps().then(() => window.google.maps.importLibrary('places')).then(({ PlaceAutocompleteElement }) => {
      if (dead || !box.current) return;
      el = new PlaceAutocompleteElement({ componentRestrictions: { country: ['in'] } });
      const pick = async (ev) => {
        // Google changed this event over time: 'gmp-select' gives placePrediction, older 'gmp-placeselect' gives place.
        const place = ev.placePrediction ? ev.placePrediction.toPlace() : ev.place;
        await place.fetchFields({ fields: ['formattedAddress', 'location'] });
        setPicked({ formatted: place.formattedAddress, lat: place.location.lat(), lng: place.location.lng() });
      };
      el.addEventListener('gmp-select', pick);
      el.addEventListener('gmp-placeselect', pick);
      box.current.replaceChildren(el);
    }).catch(() => { if (!dead) setMapsOk(false); }); // fall back to the plain box
    return () => { dead = true; el?.remove(); };
  }, [picked]);

  useEffect(() => {
    const base = mapsOk ? picked?.formatted : text.trim();
    const address = [details.trim(), base].filter(Boolean).join(', ');
    const c = mapsOk ? picked : pos;
    onChange({ address: base ? address : '', lat: c?.lat ?? null, lng: c?.lng ?? null });
  }, [picked, details, text, pos, mapsOk]); // eslint-disable-line

  const locate = () => {
    setNote('');
    if (!navigator.geolocation) return setNote('Your browser cannot share its location.');
    navigator.geolocation.getCurrentPosition(
      (p) => { setPos({ lat: p.coords.latitude, lng: p.coords.longitude }); setNote('Location saved. Please also type your address.'); },
      () => setNote('Could not get your location. Please allow location access or type your address.'),
      { enableHighAccuracy: true, timeout: 10000 });
  };

  return (
    <div className="stack">
      <div><label htmlFor="det">Flat / house no., landmark</label><input id="det" autoComplete="address-line1" value={details} onChange={(e) => setDetails(e.target.value)} /></div>
      {mapsOk ? (
        picked
          ? <div><label>Delivery address</label><div className="panel row sp" style={{ margin: 0 }}><span>{picked.formatted}</span><button type="button" className="btn ghost" onClick={() => setPicked(null)}>Change</button></div></div>
          : <div><label>Search your address</label><div ref={box} className="gmap-box" /></div>
      ) : (
        <>
          <div><label htmlFor="addr">Address</label><input id="addr" autoComplete="street-address" value={text} onChange={(e) => setText(e.target.value)} /></div>
          <button type="button" className="btn ghost" onClick={locate}>📍 Use my current location{pos ? ' ✓' : ''}</button>
          {note && <div className="muted" role="status">{note}</div>}
        </>
      )}
    </div>
  );
}
