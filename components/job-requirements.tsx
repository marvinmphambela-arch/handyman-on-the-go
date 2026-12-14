export type JobRequirements = {
  site_type: "home" | "business" | null;
  crew_size: number;
  additional_skills: string[];
};

export default function JobRequirements({ job }: { job: JobRequirements }) {
  const details = [
    job.site_type === "home" ? "Home" : job.site_type === "business" ? "Business" : null,
    job.crew_size > 1 ? `Crew of ${job.crew_size} requested` : job.site_type ? "One handyman requested" : null
  ].filter(Boolean);

  return <>
    {details.length > 0 && <p className="form-hint">{details.join(" · ")}</p>}
    {job.additional_skills?.length > 0 && <p className="form-hint">
      <strong>Additional skills:</strong> {job.additional_skills.join(", ")}
    </p>}
  </>;
}
