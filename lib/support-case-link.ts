export function supportCaseLink(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object" || !("support_case_id" in metadata)) {
    return null;
  }
  const caseId = metadata.support_case_id;
  return typeof caseId === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(caseId)
    ? `/support?case=${caseId}`
    : null;
}
