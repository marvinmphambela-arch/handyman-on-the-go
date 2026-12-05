import { MapPin } from "lucide-react";
import styles from "./customer-search-map.module.css";

export default function CustomerSearchMap({ latitude, longitude, searching }: {
  latitude: number | null;
  longitude: number | null;
  searching: boolean;
}) {
  const mapUrl = latitude !== null && longitude !== null
    && Number.isFinite(latitude) && Number.isFinite(longitude)
    && Math.abs(latitude) < 85 && Math.abs(longitude) <= 180
    ? `https://www.openstreetmap.org/export/embed.html?${new URLSearchParams({
        bbox: [longitude - 0.014, latitude - 0.009, longitude + 0.014, latitude + 0.009].join(","),
        layer: "mapnik"
      })}`
    : null;

  return <figure className={styles.figure}>
    <div className={styles.map}>
      {mapUrl && <iframe src={mapUrl} title="Map centred on the job location" tabIndex={-1} aria-hidden="true" referrerPolicy="no-referrer" />}
      <div className={styles.marker} aria-hidden="true">
        {searching && <><span className={styles.ring} /><span className={styles.ring} /><span className={styles.ring} /></>}
        <span className={styles.pin}><MapPin size={22} /></span>
      </div>
      {mapUrl && <a className={styles.credit} href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a>}
    </div>
    <figcaption>{mapUrl ? "Job location" : "Search centred on your job location"}</figcaption>
  </figure>;
}
