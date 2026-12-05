import styles from "./loading.module.css";

export default function StartupLogo() {
  return (
    <span className={`brand-mark ${styles.logo}`} aria-hidden="true">
      <span className="brand-monogram">HGO</span>
      <span className="brand-underline" />
    </span>
  );
}
