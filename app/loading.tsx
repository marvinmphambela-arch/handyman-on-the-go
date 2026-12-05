import styles from "./loading.module.css";

export default function Loading() {
  return (
    <div className={styles.screen} role="status" aria-label="Loading Handyman on the Go">
      <span className={`brand-mark ${styles.logo}`} aria-hidden="true">
        <span className="brand-monogram">HGO</span>
        <span className="brand-underline" />
      </span>
    </div>
  );
}
