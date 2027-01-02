export const dynamic = "force-dynamic";

export function GET() {
  const certificates = (process.env.HGO_ANDROID_APP_LINK_SHA256 ?? "")
    .split(",")
    .map(value => value.trim().toUpperCase())
    .filter(value => /^(?:[A-F0-9]{2}:){31}[A-F0-9]{2}$/.test(value));

  const statements = certificates.length ? [{
    relation: ["delegate_permission/common.handle_all_urls"],
    target: {
      namespace: "android_app",
      package_name: "za.co.handymanonthego.app",
      sha256_cert_fingerprints: [...new Set(certificates)],
    },
  }] : [];

  return Response.json(statements, { headers: { "Cache-Control": "no-store" } });
}
