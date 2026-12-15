export const verificationDocumentTypes = {
  "smart-id": {
    label: "South African smart ID card",
    instructions: "Capture the side of your card showing your photo and details.",
  },
  "id-book": {
    label: "South African green barcoded ID book",
    instructions: "Capture the page showing your photo and details.",
  },
  passport: {
    label: "Valid passport",
    instructions: "Capture only the page showing your photo and personal details. Use a passport that has not expired.",
  },
} as const;

export type VerificationDocumentType = keyof typeof verificationDocumentTypes;

export function verificationDocumentLabel(path: string) {
  const filename = path.split("/").at(-1);
  return Object.entries(verificationDocumentTypes).find(([type]) =>
    filename?.startsWith(`identity-${type}-`)
  )?.[1].label;
}
