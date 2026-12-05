import StartupLogo from "./startup-logo";
import styles from "./loading.module.css";

export default function Loading() {
  return (
    <div className={styles.screen} role="status" aria-label="Loading Handyman on the Go">
      <StartupLogo />
    </div>
  );
}
