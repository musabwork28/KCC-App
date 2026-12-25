import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

export default function TrackReport({ user }) {
  const [code, setCode] = useState('');
  const [result, setResult] = useState(null);
  const [lookupErr, setLookupErr] = useState('');
  const [myReports, setMyReports] = useState([]);

  useEffect(() => {
    if (user) {
      supabase
        .from('reports')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .then(({ data }) => setMyReports(data || []));
    }
  }, [user]);

  const handleLookup = async (e) => {
    e.preventDefault();
    setLookupErr('');
    const { data, error } = await supabase.rpc('track_report_by_code', { p_code: code });
    if (error || !data) {
      setResult(null);
      setLookupErr('No report found with that tracking code.');
    } else {
      setResult(data);
    }
  };

  return (
    <div className="container">
      <div className="card" style={{ marginBottom: '1.25rem' }}>
        <h2 style={{ marginBottom: '0.75rem' }}>Track a Report (Guest Lookup)</h2>
        <form onSubmit={handleLookup} style={{ display: 'flex', gap: '0.5rem', maxWidth: '460px' }}>
          <input placeholder="Enter code e.g. KCC-1042" value={code} onChange={(e) => setCode(e.target.value)} required />
          <button className="btn btn-primary">Track</button>
        </form>
        {lookupErr && <p style={{ color: 'var(--kcc-red)', marginTop: '0.5rem', fontSize: '0.9rem' }}>{lookupErr}</p>}

        {result && (
          <div style={{ marginTop: '1.25rem', borderTop: '1px solid var(--border)', paddingTop: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>{result.report.tracking_code} — {result.report.issue_type}</h3>
              <span className={`badge badge-${result.report.status}`}>{result.report.status}</span>
            </div>
            <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
              {result.report.area} • {result.report.landmark}
            </p>
            {result.report.crew_note && <p style={{ marginTop: '0.4rem' }}><strong>Crew:</strong> {result.report.crew_note}</p>}
            {result.report.admin_note && <p><strong>Note:</strong> {result.report.admin_note}</p>}

            <div style={{ display: 'flex', gap: '1rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
              {result.report.photo_url && (
                <div>
                  <small><strong>Before Photo</strong></small><br />
                  <img src={result.report.photo_url} alt="Before" style={{ width: 200, borderRadius: 8, marginTop: 4 }} />
                </div>
              )}
              {result.report.resolution_photo_url && (
                <div>
                  <small><strong>After Resolution Proof</strong></small><br />
                  <img src={result.report.resolution_photo_url} alt="After" style={{ width: 200, borderRadius: 8, marginTop: 4 }} />
                </div>
              )}
            </div>

            {result.updates?.length > 0 && (
              <div style={{ marginTop: '1rem' }}>
                <strong>Status History:</strong>
                <ul style={{ marginLeft: '1.25rem', marginTop: '0.3rem', fontSize: '0.88rem' }}>
                  {result.updates.map((u, idx) => (
                    <li key={idx}>
                      {new Date(u.created_at).toLocaleString()} — <strong>{u.new_status}</strong> {u.note ? `(${u.note})` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {user && (
        <div className="card">
          <h3 style={{ marginBottom: '0.75rem' }}>My Submitted Reports ({myReports.length})</h3>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Code</th><th>Issue</th><th>Area</th><th>Status</th><th>Crew Note</th><th>Date</th>
                </tr>
              </thead>
              <tbody>
                {myReports.map((r) => (
                  <tr key={r.id}>
                    <td><strong>{r.tracking_code}</strong></td>
                    <td>{r.issue_type}</td>
                    <td>{r.area}</td>
                    <td><span className={`badge badge-${r.status}`}>{r.status}</span></td>
                    <td>{r.crew_note || '—'}</td>
                    <td>{new Date(r.created_at).toLocaleDateString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}