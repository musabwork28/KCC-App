import { useEffect, useState, useMemo } from 'react';
import { Download, Plus } from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { supabase } from '../lib/supabase';
import { exportToCSV, KARACHI_AREAS } from '../lib/utils';

const reportPin = (status) => {
  const color =
    status === 'resolved' ? '#16a34a' : status === 'open' ? '#dc2626' : '#d97706';
  return L.divIcon({
    className: 'admin-report-pin',
    html: `<div style="width:16px;height:16px;border-radius:4px;background:${color};border:2px solid white;box-shadow:0 2px 4px rgba(0,0,0,0.35);"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
};

export default function AdminDashboard({ user }) {
  const [tab, setTab] = useState('reports');
  const [reports, setReports] = useState([]);
  const [bins, setBins] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState([]);

  // Add bin form state
  const [newBin, setNewBin] = useState({
    bin_code: '',
    area: 'Saddar',
    bin_type: 'Standard Green (240L)',
    lat: 24.86,
    lng: 67.02,
    status: 'active',
  });

  useEffect(() => {
    fetchAll();
    const channel = supabase
      .channel(`admin-realtime-${Math.random()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, () => fetchAll())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'bins' }, () => fetchAll())
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  async function fetchAll() {
    const [{ data: r, error: rErr }, { data: b, error: bErr }] = await Promise.all([
      supabase.from('reports').select('*').order('created_at', { ascending: false }),
      supabase.from('bins').select('*').order('created_at', { ascending: false }),
    ]);
    if (rErr) console.error('Reports fetch error:', rErr.message);
    if (bErr) console.error('Bins fetch error:', bErr.message);
    setReports(r || []);
    setBins(b || []);
  }

  // KPIs
  const kpis = useMemo(() => {
    const today = new Date().toDateString();
    const open = reports.filter((r) => r.status === 'open').length;
    const active = reports.filter((r) => ['assigned', 'in_progress'].includes(r.status)).length;
    const resolvedToday = reports.filter(
      (r) => r.status === 'resolved' && r.resolved_at && new Date(r.resolved_at).toDateString() === today
    ).length;

    const areaCounts = {};
    reports.forEach((r) => {
      const areaName = r.area || 'Unknown';
      areaCounts[areaName] = (areaCounts[areaName] || 0) + 1;
    });
    const topAreas = Object.entries(areaCounts).sort((a, b) => b[1] - a[1]);

    const resolvedWithTime = reports.filter((r) => r.status === 'resolved' && r.resolved_at);
    const avgResolutionHrs = resolvedWithTime.length
      ? (
          resolvedWithTime.reduce((sum, r) => {
            const diffMs = new Date(r.resolved_at) - new Date(r.created_at);
            return sum + Math.max(0, diffMs / (1000 * 60 * 60));
          }, 0) / resolvedWithTime.length
        ).toFixed(1)
      : '—';

    return {
      totalBins: bins.filter((b) => b.status !== 'removed').length,
      open,
      active,
      resolvedToday,
      avgResolutionHrs,
      topAreas,
    };
  }, [reports, bins]);

  const filteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reports.filter((r) => {
      const code = (r.tracking_code || '').toLowerCase();
      const area = (r.area || '').toLowerCase();
      const issue = (r.issue_type || '').toLowerCase();
      const matchSearch = !q || code.includes(q) || area.includes(q) || issue.includes(q);
      const matchStatus = statusFilter === 'all' || r.status === statusFilter;
      return matchSearch && matchStatus;
    });
  }, [reports, search, statusFilter]);

  // Jin reports mein location nahi, unhein map par na dikhayen (warna Leaflet crash karta hai)
  const mappedReports = filteredReports.filter((r) => r.lat != null && r.lng != null);

  async function updateReport(report, updates, note = '') {
    const payload = { ...updates };
    if (updates.status === 'resolved') {
      payload.resolved_at = new Date().toISOString();
    }

    const { error } = await supabase.from('reports').update(payload).eq('id', report.id);
    if (error) return alert(error.message);

    if (updates.status && updates.status !== report.status) {
      const { error: logErr } = await supabase.from('report_updates').insert([
        {
          report_id: report.id,
          actor_id: user?.id || null,
          old_status: report.status,
          new_status: updates.status,
          note: note || updates.crew_note || updates.admin_note || '',
        },
      ]);
      if (logErr) console.error('Audit log error:', logErr.message);
    }

    fetchAll();
  }

  async function uploadResolutionProof(report, file) {
    if (!file) return;
    const ext = file.name.split('.').pop() || 'jpg';
    const path = `resolutions/${report.tracking_code}-${Date.now()}.${ext}`;

    const { error } = await supabase.storage.from('report-photos').upload(path, file);
    if (error) return alert(error.message);

    const { data: pub } = supabase.storage.from('report-photos').getPublicUrl(path);
    await updateReport(
      report,
      { status: 'resolved', resolution_photo_url: pub.publicUrl },
      'Resolution proof uploaded'
    );
  }

  async function handleBulkResolve() {
    if (!selectedIds.length) return;
    const now = new Date().toISOString();

    const { error } = await supabase
      .from('reports')
      .update({ status: 'resolved', resolved_at: now, admin_note: 'Bulk resolved/merged' })
      .in('id', selectedIds);

    if (error) return alert(error.message);

    const affected = reports.filter((r) => selectedIds.includes(r.id));
    if (affected.length) {
      const { error: logErr } = await supabase.from('report_updates').insert(
        affected.map((r) => ({
          report_id: r.id,
          actor_id: user?.id || null,
          old_status: r.status,
          new_status: 'resolved',
          note: 'Bulk resolved/merged',
        }))
      );
      if (logErr) console.error('Bulk audit log error:', logErr.message);
    }

    setSelectedIds([]);
    fetchAll();
  }

  async function handleAddBin(e) {
    e.preventDefault();
    const lat = Number(newBin.lat);
    const lng = Number(newBin.lng);
    if (Number.isNaN(lat) || Number.isNaN(lng)) {
      return alert('Please enter valid latitude and longitude.');
    }

    const { error } = await supabase.from('bins').insert([
      {
        ...newBin,
        bin_code: newBin.bin_code.trim(),
        lat,
        lng,
      },
    ]);
    if (error) return alert(error.message);

    setNewBin({
      bin_code: '',
      area: 'Saddar',
      bin_type: 'Standard Green (240L)',
      lat: 24.86,
      lng: 67.02,
      status: 'active',
    });
    fetchAll();
  }

  async function handleBinStatusChange(binId, status) {
    const { error } = await supabase.from('bins').update({ status }).eq('id', binId);
    if (error) return alert(error.message);
    fetchAll();
  }

  return (
    <div className="container">
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: '1rem',
          flexWrap: 'wrap',
          gap: '0.5rem',
        }}
      >
        <h2>KCC Operations Admin</h2>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => exportToCSV('kcc-reports.csv', reports)}
          >
            <Download size={14} /> Export Reports CSV
          </button>
          <button
            className="btn btn-outline btn-sm"
            onClick={() => exportToCSV('kcc-bins.csv', bins)}
          >
            <Download size={14} /> Export Bins CSV
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="kpi-grid">
        <div className="card kpi-card">
          <h4>Total Active Bins</h4>
          <div className="val">{kpis.totalBins}</div>
        </div>
        <div className="card kpi-card">
          <h4>Open Reports</h4>
          <div className="val" style={{ color: 'var(--kcc-red)' }}>{kpis.open}</div>
        </div>
        <div className="card kpi-card">
          <h4>Assigned / In Progress</h4>
          <div className="val" style={{ color: 'var(--kcc-amber)' }}>{kpis.active}</div>
        </div>
        <div className="card kpi-card">
          <h4>Resolved Today</h4>
          <div className="val" style={{ color: 'var(--kcc-green)' }}>{kpis.resolvedToday}</div>
        </div>
        <div className="card kpi-card">
          <h4>Avg. Resolution Time</h4>
          <div className="val">
            {kpis.avgResolutionHrs}
            {kpis.avgResolutionHrs !== '—' ? ' hrs' : ''}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
        <button
          className={`btn ${tab === 'reports' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setTab('reports')}
        >
          Reports Queue
        </button>
        <button
          className={`btn ${tab === 'map' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setTab('map')}
        >
          Live Reports Map
        </button>
        <button
          className={`btn ${tab === 'bins' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setTab('bins')}
        >
          Dustbin Inventory
        </button>
        <button
          className={`btn ${tab === 'analytics' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setTab('analytics')}
        >
          Area Analytics
        </button>
      </div>

      {tab === 'reports' && (
        <div className="card">
          <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
            <input
              style={{ maxWidth: '240px' }}
              placeholder="Search KCC-XXXX, area, issue..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              style={{ maxWidth: '170px' }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="open">Open</option>
              <option value="assigned">Assigned</option>
              <option value="in_progress">In Progress</option>
              <option value="resolved">Resolved</option>
              <option value="rejected">Rejected</option>
            </select>
            {selectedIds.length > 0 && (
              <button className="btn btn-primary btn-sm" onClick={handleBulkResolve}>
                Mark {selectedIds.length} Resolved
              </button>
            )}
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th></th>
                  <th>Code</th>
                  <th>Issue & Area</th>
                  <th>Status</th>
                  <th>Crew / Shift</th>
                  <th>Proof Photo</th>
                </tr>
              </thead>
              <tbody>
                {filteredReports.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <input
                        type="checkbox"
                        style={{ width: 'auto' }}
                        checked={selectedIds.includes(r.id)}
                        onChange={(e) =>
                          setSelectedIds((prev) =>
                            e.target.checked ? [...prev, r.id] : prev.filter((id) => id !== r.id)
                          )
                        }
                      />
                    </td>
                    <td>
                      <strong>{r.tracking_code}</strong>
                      <br />
                      <small>{r.upvotes ?? 1} votes</small>
                    </td>
                    <td>
                      {r.issue_type}
                      <br />
                      <small style={{ color: 'var(--muted)' }}>
                        {r.area} {r.landmark ? `— ${r.landmark}` : ''}
                      </small>
                    </td>
                    <td>
                      <select
                        value={r.status}
                        onChange={(e) => updateReport(r, { status: e.target.value })}
                        style={{ width: '135px', padding: '0.3rem' }}
                      >
                        <option value="open">open</option>
                        <option value="assigned">assigned</option>
                        <option value="in_progress">in_progress</option>
                        <option value="resolved">resolved</option>
                        <option value="rejected">rejected</option>
                      </select>
                    </td>
                    <td>
                      <input
                        key={`${r.id}-${r.crew_note || ''}`}
                        defaultValue={r.crew_note || ''}
                        placeholder="Truck #3 - Morning"
                        onBlur={(e) => {
                          const nextNote = e.target.value.trim();
                          if (nextNote !== (r.crew_note || '')) {
                            updateReport(r, { crew_note: nextNote });
                          }
                        }}
                        style={{ width: '155px', padding: '0.3rem' }}
                      />
                    </td>
                    <td>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = '';
                          await uploadResolutionProof(r, file);
                        }}
                        style={{ width: '165px', fontSize: '0.75rem' }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'map' && (
        <div className="card">
          <h3 style={{ marginBottom: '0.75rem' }}>All Reports Map ({mappedReports.length})</h3>
          <div className="map-box" style={{ height: '500px' }}>
            <MapContainer center={[24.88, 67.05]} zoom={11} style={{ height: '100%', width: '100%' }}>
              <TileLayer
                attribution="&copy; OpenStreetMap contributors"
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {mappedReports.map((r) => (
                <Marker key={r.id} position={[r.lat, r.lng]} icon={reportPin(r.status)}>
                  <Popup>
                    <strong>{r.tracking_code}</strong> — {r.issue_type}
                    <br />
                    {r.area} {r.landmark ? `(${r.landmark})` : ''}
                    <br />
                    Status: <span className={`badge badge-${r.status}`}>{r.status}</span>
                    <br />
                    <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.4rem' }}>
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() =>
                          updateReport(r, { status: 'assigned', crew_note: 'Dispatched via map' })
                        }
                      >
                        Assign
                      </button>
                      <button
                        className="btn btn-primary btn-sm"
                        onClick={() => updateReport(r, { status: 'resolved' }, 'Resolved via map')}
                      >
                        Resolve
                      </button>
                    </div>
                  </Popup>
                </Marker>
              ))}
            </MapContainer>
          </div>
        </div>
      )}

      {tab === 'bins' && (
        <div className="grid-2">
          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Area</th>
                  <th>Type</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {bins.map((b) => (
                  <tr key={b.id}>
                    <td><strong>{b.bin_code}</strong></td>
                    <td>{b.area}</td>
                    <td>{b.bin_type}</td>
                    <td>
                      <select
                        value={b.status}
                        onChange={(e) => handleBinStatusChange(b.id, e.target.value)}
                        style={{ width: '130px', padding: '0.3rem' }}
                      >
                        <option value="active">active</option>
                        <option value="near_full">near_full</option>
                        <option value="maintenance">maintenance</option>
                        <option value="removed">removed</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form
            className="card"
            onSubmit={handleAddBin}
            style={{ display: 'flex', flexDirection: 'column', gap: '0.7rem' }}
          >
            <h3><Plus size={16} /> Add New Dustbin</h3>
            <input
              placeholder="Bin Code (e.g. KCC-BIN-011)"
              value={newBin.bin_code}
              onChange={(e) => setNewBin({ ...newBin, bin_code: e.target.value })}
              required
            />
            <select
              value={newBin.area}
              onChange={(e) => setNewBin({ ...newBin, area: e.target.value })}
            >
              {KARACHI_AREAS.filter((a) => a !== 'All Areas').map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
            <input
              placeholder="Type/Capacity"
              value={newBin.bin_type}
              onChange={(e) => setNewBin({ ...newBin, bin_type: e.target.value })}
              required
            />
            <input
              type="number"
              step="any"
              placeholder="Latitude"
              value={newBin.lat}
              onChange={(e) => setNewBin({ ...newBin, lat: e.target.value })}
              required
            />
            <input
              type="number"
              step="any"
              placeholder="Longitude"
              value={newBin.lng}
              onChange={(e) => setNewBin({ ...newBin, lng: e.target.value })}
              required
            />
            <button className="btn btn-primary">Add Bin</button>
          </form>
        </div>
      )}

      {tab === 'analytics' && (
        <div className="card">
          <h3 style={{ marginBottom: '1rem' }}>Reports Breakdown by Area</h3>
          {kpis.topAreas.map(([area, count]) => (
            <div key={area} style={{ marginBottom: '0.75rem' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.9rem',
                  marginBottom: '0.2rem',
                }}
              >
                <span>{area}</span>
                <strong>{count}</strong>
              </div>
              <div style={{ background: '#e2e8f0', borderRadius: 6, height: 10, overflow: 'hidden' }}>
                <div
                  style={{
                    background: 'var(--kcc-green)',
                    height: '100%',
                    width: `${Math.min(100, (count / (reports.length || 1)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}