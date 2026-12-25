import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, ThumbsUp } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { KARACHI_AREAS } from '../lib/utils';
import KarachiMap from '../components/KarachiMap';

const ISSUE_TYPES = [
  'Missing Dustbin',
  'Full Dustbin',
  'Damaged Dustbin',
  'Overflowing / Garbage Pile',
  'Request New Bin Spot',
];

export default function ReportForm({ user }) {
  const [issueType, setIssueType] = useState(ISSUE_TYPES[1]);
  const [area, setArea] = useState('Saddar');
  const [landmark, setLandmark] = useState('');
  const [description, setDescription] = useState('');
  const [coords, setCoords] = useState({ lat: 24.8607, lng: 67.0291 });
  const [photo, setPhoto] = useState(null);
  const [duplicates, setDuplicates] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [createdCode, setCreatedCode] = useState(null);
  const [error, setError] = useState('');

  // Check duplicates whenever location changes
  useEffect(() => {
    const check = async () => {
      const { data } = await supabase.rpc('check_nearby_reports', {
        p_lat: coords.lat,
        p_lng: coords.lng,
      });
      setDuplicates(data || []);
    };
    check();
  }, [coords]);

  const handleUseGPS = () => {
    navigator.geolocation?.getCurrentPosition(
      (pos) => setCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => alert('Unable to retrieve location.')
    );
  };

  const handleUpvote = async (reportId, code) => {
    if (!user) return setError('Please log in to confirm a report.');
    const { data: counted, error: voteErr } = await supabase.rpc('upvote_report', { p_report_id: reportId });
    if (voteErr) return setError(voteErr.message);
    if (counted === false) return alert(`You have already confirmed report ${code}.`);
    alert(`Thanks! You upvoted existing report ${code}.`);
    setDuplicates((prev) =>
      prev.map((d) => (d.id === reportId ? { ...d, upvotes: d.upvotes + 1 } : d))
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user) return setError('Please log in to submit a new report.');
    setSubmitting(true);
    setError('');

    try {
      let photoUrl = null;
      if (photo) {
        const ext = photo.name.split('.').pop();
        const path = `issues/${user.id}-${Date.now()}.${ext}`;
        const { error: uploadErr } = await supabase.storage
          .from('report-photos')
          .upload(path, photo);
        if (uploadErr) throw uploadErr;
        const { data: pub } = supabase.storage.from('report-photos').getPublicUrl(path);
        photoUrl = pub.publicUrl;
      }

      const { data, error: insertErr } = await supabase
        .from('reports')
        .insert([
          {
            user_id: user.id,
            issue_type: issueType,
            area,
            landmark,
            description,
            photo_url: photoUrl,
            lat: coords.lat,
            lng: coords.lng,
          },
        ])
        .select('tracking_code')
        .single();

      if (insertErr) throw insertErr;
      setCreatedCode(data.tracking_code);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (createdCode) {
    return (
      <div className="container" style={{ maxWidth: '600px' }}>
        <div className="card" style={{ textAlign: 'center', padding: '2.5rem 1.5rem' }}>
          <h2 style={{ color: 'var(--kcc-green)' }}>Report Submitted!</h2>
          <p style={{ margin: '0.75rem 0' }}>Your tracking code is:</p>
          <div style={{ fontSize: '2rem', fontWeight: 800, letterSpacing: '2px', marginBottom: '1.5rem' }}>
            {createdCode}
          </div>
          <Link to="/track" className="btn btn-primary">Track Status</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <h2 style={{ marginBottom: '1rem' }}>Submit a Cleanliness Report</h2>
      {!user && (
        <div className="alert alert-warn">
          Please <Link to="/login" style={{ textDecoration: 'underline', fontWeight: 700 }}>log in</Link> to submit a report and receive tracking updates.
        </div>
      )}
      {error && <div className="alert alert-error">{error}</div>}

      <div className="grid-2">
        <form className="card" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          {duplicates.length > 0 && (
            <div className="alert alert-warn">
              <strong>Nearby open report(s) found (~100m):</strong>
              {duplicates.map((d) => (
                <div key={d.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.5rem' }}>
                  <span>{d.tracking_code} — {d.issue_type} ({Math.round(d.distance_m)}m)</span>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => handleUpvote(d.id, d.tracking_code)}>
                    <ThumbsUp size={13} /> Confirm ({d.upvotes})
                  </button>
                </div>
              ))}
            </div>
          )}

          <div>
            <label>Issue Type</label>
            <select value={issueType} onChange={(e) => setIssueType(e.target.value)}>
              {ISSUE_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label>Area / Town</label>
            <select value={area} onChange={(e) => setArea(e.target.value)}>
              {KARACHI_AREAS.filter((a) => a !== 'All Areas').map((a) => <option key={a}>{a}</option>)}
            </select>
          </div>
          <div>
            <label>Landmark</label>
            <input placeholder="e.g., Near Empress Market Gate 2" value={landmark} onChange={(e) => setLandmark(e.target.value)} required />
          </div>
          <div>
            <label>Description</label>
            <textarea rows={3} placeholder="Briefly describe the issue..." value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div>
            <label>Photo (Optional)</label>
            <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files[0])} />
          </div>
          <button className="btn btn-primary" disabled={submitting || !user}>
            {submitting ? 'Submitting...' : 'Submit Report'}
          </button>
        </form>

        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
            <label style={{ margin: 0 }}>Click Map to Pin Exact Spot</label>
            <button type="button" className="btn btn-outline btn-sm" onClick={handleUseGPS}>
              <MapPin size={14} /> Use My GPS
            </button>
          </div>
          <KarachiMap
            center={[coords.lat, coords.lng]}
            zoom={14}
            pickedLocation={coords}
            onPickLocation={(lat, lng) => setCoords({ lat, lng })}
          />
          <p style={{ fontSize: '0.8rem', color: 'var(--muted)', marginTop: '0.5rem' }}>
            Selected: {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
          </p>
        </div>
      </div>
    </div>
  );
}