import { useEffect, useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Navigation, AlertCircle } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { getDistanceKm, KARACHI_AREAS } from '../lib/utils';
import KarachiMap from '../components/KarachiMap';

export default function Home({ t }) {
  const [bins, setBins] = useState([]);
  const [areaFilter, setAreaFilter] = useState('All Areas');
  const [statusFilter, setStatusFilter] = useState('all');
  const [userCoords, setUserCoords] = useState(null);

  useEffect(() => {
    fetchBins();
    const channel = supabase
      .channel(`public-bins-changes-${Math.random()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bins' }, () => fetchBins())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  async function fetchBins() {
    const { data } = await supabase.from('bins').select('*').neq('status', 'removed');
    if (data) setBins(data);
  }

  const locateMe = () => {
    if (!navigator.geolocation) return alert('Geolocation not supported.');
    navigator.geolocation.getCurrentPosition(
      (pos) => setUserCoords({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => alert('Could not get your location.')
    );
  };

  const filteredBins = useMemo(() => {
    let list = bins.filter((b) => {
      const matchArea = areaFilter === 'All Areas' || b.area === areaFilter;
      const matchStatus = statusFilter === 'all' || b.status === statusFilter;
      return matchArea && matchStatus;
    });
    if (userCoords) {
      list = list
        .map((b) => ({ ...b, distance: getDistanceKm(userCoords.lat, userCoords.lng, b.lat, b.lng) }))
        .sort((a, b) => a.distance - b.distance);
    }
    return list;
  }, [bins, areaFilter, statusFilter, userCoords]);

  return (
    <div className="container">
      <div className="card" style={{ marginBottom: '1rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h1 style={{ fontSize: '1.5rem', color: 'var(--kcc-green)' }}>{t.heroTitle}</h1>
          <p style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>{t.heroSub}</p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button className="btn btn-outline" onClick={locateMe}>
            <Navigation size={16} /> {t.useGps}
          </button>
          <Link to="/report" className="btn btn-primary">
            <AlertCircle size={16} /> {t.reportIssue}
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        <select style={{ maxWidth: '220px' }} value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)}>
          {KARACHI_AREAS.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <select style={{ maxWidth: '180px' }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">All Statuses</option>
          <option value="active">{t.statusActive}</option>
          <option value="near_full">{t.statusNearFull}</option>
          <option value="maintenance">{t.statusMaintenance}</option>
        </select>
      </div>

      <div className="grid-2">
        <KarachiMap
          bins={filteredBins}
          center={userCoords ? [userCoords.lat, userCoords.lng] : [24.88, 67.05]}
          zoom={userCoords ? 13 : 11}
        />

        <div className="card">
          <h3 style={{ marginBottom: '0.75rem' }}>{t.nearestTitle} ({filteredBins.length})</h3>
          <div className="bin-list">
            {filteredBins.map((bin) => (
              <div key={bin.id} className="bin-item">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong>{bin.bin_code}</strong>
                  <span className={`badge badge-${bin.status}`}>{bin.status.replace('_', ' ')}</span>
                </div>
                <div style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>
                  {bin.area} • {bin.bin_type}
                </div>
                {bin.distance !== undefined && (
                  <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--kcc-green)', marginTop: '0.2rem' }}>
                    {bin.distance.toFixed(2)} km away
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}