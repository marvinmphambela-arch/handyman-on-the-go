import PoliciesPage, { metadata as policiesMetadata } from "../policies/page";

export const dynamic = "force-dynamic";

export const metadata = {
  ...policiesMetadata,
  alternates: { canonical: "https://handymanonthego.co.za/policies" },
};

export default PoliciesPage;
