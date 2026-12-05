export default function JobRadarVisual({ showDots = false }: { showDots?: boolean }) {
  return <div className="job-radar-visual" aria-hidden="true">
      <div className="radar-display">
        <div className="radar-ring radar-ring-outer"></div>
        <div className="radar-ring radar-ring-middle"></div>
        <div className="radar-sweep"></div>
        {showDots && <>
          <span className="radar-dot radar-dot-one" />
          <span className="radar-dot radar-dot-two" />
          <span className="radar-dot radar-dot-three" />
        </>}
        <div className="radar-center"><span>HGO</span></div>
      </div>
    </div>;
}
