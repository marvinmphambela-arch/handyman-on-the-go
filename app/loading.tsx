import StartupLogo from "./startup-logo";
import styles from "./loading.module.css";

export default function Loading() {
  return (
    <div className={styles.screen} role="status">
      <div className={styles.brand}>
        <StartupLogo />
        <p className={styles.message}>Opening HGO…</p>
      </div>
    </div>
  );
}
