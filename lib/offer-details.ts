const extrasHeading = "Extra charges or exclusions:\n";
const extrasSeparator = "\n\n" + extrasHeading;
export const offerDetailsLimit = 500;

export function formatOfferDetails(included: string, extras: string) {
  const details = included.trim();
  const exclusions = extras.trim();
  if (!exclusions) return details;
  return details ? details + extrasSeparator + exclusions : extrasHeading + exclusions;
}

export function splitOfferDetails(message: string | null) {
  const details = message?.trim() ?? "";
  const i = details.lastIndexOf(extrasSeparator);
  if (i >= 0) {
    return { included: details.slice(0, i), extras: details.slice(i + extrasSeparator.length) };
  }
  return details.startsWith(extrasHeading)
    ? { included: "", extras: details.slice(extrasHeading.length) }
    : { included: details, extras: "" };
}
