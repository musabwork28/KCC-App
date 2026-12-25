import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap, useMapEvents } from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'react-leaflet-cluster/dist/assets/MarkerCluster.css';
import 'react-leaflet-cluster/dist/assets/MarkerCluster.Default.css';

const statusColors = {
  active: '#16a34a',
  near_full: '#d97706',
  maintenance: '#dc2626',
  removed: '#64748b',
};

const createBinIcon = (status) =>
  L.divIcon({
    className: 'custom-bin-marker',
    html: `<div style="
      width:18px;height:18px;border-radius:50%;
      background:${statusColors[status] || '#0f766e'};
      border:3px solid white;box-shadow:0 2px 5px rgba(0,0,0,0.35);
    "></div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });

function ClickPicker({ onPick }) {
  useMapEvents({
    click(e) {
      if (onPick) onPick(e.latlng.lat, e.latlng.lng);
    },
  });
  return null;
}

// MapContainer sirf pehli dafa center leta hai, is liye baad mein yahan se move karte hain
function Recenter({ lat, lng, zoom }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], zoom);
  }, [map, lat, lng, zoom]);
  return null;
}

export default function KarachiMap({
  bins = [],
  center = [24.8607, 67.0011],
  zoom = 11,
  pickedLocation = null,
  onPickLocation = null,
}) {
  return (
    <div className="map-box">
      <MapContainer center={center} zoom={zoom} style={{ height: '100%', width: '100%' }}>
        <TileLayer
          attribution="&copy; OpenStreetMap contributors"
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <Recenter lat={center[0]} lng={center[1]} zoom={zoom} />

        {onPickLocation && <ClickPicker onPick={onPickLocation} />}

        <MarkerClusterGroup chunkedLoading>
          {bins
            .filter((b) => b.status !== 'removed')
            .map((bin) => (
              <Marker key={bin.id} position={[bin.lat, bin.lng]} icon={createBinIcon(bin.status)}>
                <Popup>
                  <strong>{bin.bin_code}</strong>
                  <br />
                  Area: {bin.area}
                  <br />
                  Type: {bin.bin_type}
                  <br />
                  Status: <span className={`badge badge-${bin.status}`}>{bin.status.replace('_', ' ')}</span>
                </Popup>
              </Marker>
            ))}
        </MarkerClusterGroup>

        {pickedLocation && (
          <Marker position={[pickedLocation.lat, pickedLocation.lng]} icon={createBinIcon('maintenance')}>
            <Popup>Selected Location</Popup>
          </Marker>
        )}
      </MapContainer>
    </div>
  );
}